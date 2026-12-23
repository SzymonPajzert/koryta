import argparse
import collections
import itertools
import json
import sys
import time
import typing
from dataclasses import dataclass, field

import numpy as np
import requests
from tqdm import tqdm

from analysis.interesting import Companies
from analysis.payloads.company import add_seat_pay, split_owners
from conductor import setup_context
from entities.company import display_name, on_the_treasury_list
from entities.company_bodies import supervisory_body
from entities.company_categories import categories_for
from entities.composite import PersonScore
from entities.person import is_pipeline_uid
from scrapers.koryta.download import KorytaPeople, scores_on_pages
from scrapers.map.jst import SKARB_PANSTWA
from scrapers.stores import ProcessPolicy, iterate_pipeline_dict
from stores.job_runs import ERRORS_KEPT, FinalState, JobRun
from stores.koryta_login import TokenSource, token_source

#: How many kinds of unplaced candidacy to name in the closing report. Enough
#: to act on, short enough to read - the same trade `UNMAPPED_COMMITTEES_REPORTED`
#: makes in `analysis/payloads/person.py`.
UNPLACED_REPORTED = 20

#: The job a `--submit` run of each type is reported under on
#: koryta.pl/admin/procesy, and the unit its progress counts. `computeNodes`
#: uploads nothing - it asks the site to recount - and `region` is the whole
#: urzędy table in one request, so neither is reported; the night's
#: `koryta_region_import` reports its own.
REPORTED_AS: dict[str, tuple[str, str]] = {
    "person": ("people_import", "osób"),
    "company": ("company_import", "firm"),
    "score": ("score_import", "ocen"),
    "extraction": ("extraction_import", "artykułów"),
}

#: What the site did with one person: the response's `person`, or nothing.
PersonOutcome = typing.Literal["created", "updated", "unchanged", "failed"]
#: The ones a response can report; "failed" is ours.
ANSWERED: tuple[PersonOutcome, ...] = ("created", "updated", "unchanged")

#: What a run of `--type person` counts, each shown on the page even at zero.
PERSON_COUNTERS = (
    "created",
    "updated",
    "unchanged",
    "employments_created",
    "employments_published",
    "candidacies_created",
    "companies_created",
    "employments_unplaced",
    "unplaced",
    "dropped_changes",
    "failed",
    "skipped",
)

#: An answer's outcomes, least to most: what two answers about one person
#: came to is the larger of the two. See `PersonResult.then`.
OUTCOME_RANK: dict[str, int] = {"unchanged": 0, "updated": 1, "created": 2}

#: Seconds one person or company request may take. Unbounded, a request the
#: site never answers holds an unattended upload of thousands until somebody
#: notices; bounded, it is one person's failure and the run goes on.
REQUEST_TIMEOUT = 120

#: Seconds the region upload may take: every region and urząd in one request,
#: so as long as the site gives any.
REGION_TIMEOUT = 300

#: How much of a refused request's answer an error keeps: enough for the
#: site's message, not its whole error page.
ERROR_TEXT_CHARS = 300

#: Pages one request to `/api/ingest/scores` names; `MAX_SCORES` there.
SCORES_A_REQUEST = 500


class IngestRefused(Exception):
    """The site answered with something other than success.

    The message is the one `submit_payload` has always raised, payload and all;
    `status` and `text` are what a run's errors keep of it.
    """

    def __init__(self, status: int, text: str, payload: object):
        super().__init__(f"API error: {status} - {text} for: {payload}")
        self.status = status
        self.text = text


@dataclass
class PersonResult:
    """What one person's upload came to, as a run counts it."""

    outcome: PersonOutcome
    #: Of the last answer; None when the request got none at all.
    status: int | None = None
    #: Employments the site did not have before this upload.
    employments_created: int = 0
    #: Employments this upload put on the site without a reviewer: a new job
    #: of a person the ingest verified, or a stored one waiting for its first
    #: review that it approved. The ones a night publishes by itself.
    employments_published: int = 0
    #: Candidacies the site did not have before this upload.
    candidacies_created: int = 0
    #: Changes to stored candidacies this upload left for a reviewer: filed,
    #: or a waiting one made to say what the payload says now
    #: (`proposals_filed`).
    proposals_filed: int = 0
    #: Companies created first, because the payload named them and the site
    #: had no page for them to hang the employment on.
    companies_created: int = 0
    #: Candidacies the site took the person without.
    unplaced: int = 0
    #: What the site kept its own value over, as the ingest reports it in
    #: `droppedChanges`: a job end it holds otherwise, or one on a removed job.
    dropped: list[dict] = field(default_factory=list)
    #: For a failed one: "<status> <answer>", or the exception.
    error: str = ""
    #: The node the site filed the person under.
    person_id: str | None = None
    #: Jobs the site took the person without, for want of a page for their
    #: company, as the ingest reports them in `unplacedEmployments`: what is
    #: left of them once the uploader has created the companies it could and
    #: sent the person again.
    unplaced_jobs: list[dict] = field(default_factory=list)
    #: What went wrong on the way that did not fail the person, as the run's
    #: errors keep it: a company that could not be created, or the second
    #: request after creating some, refused.
    problems: list[str] = field(default_factory=list)

    def then(self, later: "PersonResult") -> "PersonResult":
        """This answer about a person followed by `later`, a second request
        for the same person: what the two did together.

        The edges each created or put live add up - the second writes only
        the jobs the first could not place. What is left unplaced or unwritten
        is the second's to say, since it restates everything the first did
        not change. The outcome is the larger: a page the first request
        created is a created page, whatever the second found on it.
        """
        return PersonResult(
            max(self.outcome, later.outcome, key=lambda o: OUTCOME_RANK.get(o, -1)),
            status=later.status,
            employments_created=self.employments_created + later.employments_created,
            employments_published=(
                self.employments_published + later.employments_published
            ),
            candidacies_created=self.candidacies_created + later.candidacies_created,
            proposals_filed=self.proposals_filed + later.proposals_filed,
            companies_created=self.companies_created + later.companies_created,
            unplaced=later.unplaced,
            dropped=later.dropped,
            person_id=later.person_id or self.person_id,
            unplaced_jobs=later.unplaced_jobs,
            problems=self.problems + later.problems,
        )

    def unplaced_companies(self) -> list[str]:
        """The KRS numbers of the companies the site took the person without."""
        return sorted({str(job.get("krs")) for job in self.unplaced_jobs})


#: What the company ingest says it did with a company (its answer's
#: `company`). Taken without one, a company was taken: "created".
COMPANY_OUTCOMES = ("created", "updated", "unchanged")


@dataclass
class CompanyResult:
    """What came of creating one company the site had no page for."""

    krs: str
    #: What the site did with it: "created" - "updated" or "unchanged" for one
    #: it had a page for after all - or "failed".
    outcome: str
    #: The name it was sent under, once it was taken.
    name: str | None = None
    #: Of the answer; None when there was none, or nothing to send.
    status: int | None = None
    #: For a failed one: "firma <krs>: <what>".
    error: str = ""


def refusal(status: int, text: str) -> str:
    """A refused request as a run's errors keep it, on one line."""
    return f"{status} {' '.join(text.split())[:ERROR_TEXT_CHARS]}"


def company_answer(krs: str, resp: requests.Response, unsaid: str) -> CompanyResult:
    """What one answer of the company ingest says the site did with a company:
    its `company`, or "failed" for a refusal. `unsaid` is the outcome of an
    answer that took the company without saying what it did, as a site
    deployed before the field answered."""
    if resp.status_code not in [200, 201]:
        return CompanyResult(
            krs,
            "failed",
            status=resp.status_code,
            error=f"firma {krs}: {refusal(resp.status_code, resp.text)}",
        )
    outcome = json_object(resp).get("company")
    return CompanyResult(
        krs,
        outcome if outcome in COMPANY_OUTCOMES else unsaid,
        status=resp.status_code,
    )


def one_line(error: BaseException) -> str:
    if isinstance(error, IngestRefused):
        return refusal(error.status, error.text)
    message = " ".join(str(error).split())[:ERROR_TEXT_CHARS]
    return f"{type(error).__name__}: {message}" if message else type(error).__name__


def run_state(attempted: int, failed: int) -> FinalState:
    """How /admin/procesy should read a run of uploads that ended by itself.

    Every request refused is the site refusing the run - a token it will not
    take, an endpoint that is down - and somebody should look. Some of them
    refused is a few payloads the site did not like, which the next run sends
    again, so the run is partial rather than broken.
    """
    if not failed:
        return "succeeded"
    return "failed" if failed >= attempted else "partial"


def failure_reason(attempted: int, failed: int) -> str | None:
    """What a run whose uploads failed says it stopped on, for the page."""
    if not failed:
        return None
    if failed >= attempted:
        return f"strona odrzuciła wszystkie wysyłki ({attempted})"
    return f"nieudane: {failed} z {attempted}"


def json_object(resp: requests.Response) -> dict:
    """The answer's JSON object, or an empty one for anything else."""
    try:
        body = resp.json()
    except ValueError:
        return {}
    return body if isinstance(body, dict) else {}


def dropped_changes(body: dict) -> list[dict]:
    """What the answer says the site did not write (`droppedChanges`).

    Read defensively, like `count_unplaced`: a site deployed before the field
    existed answers without it, and that is nothing to report.
    """
    found = body.get("droppedChanges")
    if not isinstance(found, list):
        return []
    return [change for change in found if isinstance(change, dict)]


def flagged(body: dict, rows: str, flag: str) -> int:
    """How many of the answer's `rows` (`companies`, `elections`) say `flag`.

    Only `True` counts. Until 2026-10-10 the ingest answered `created: false`
    for every job and candidacy, whatever it wrote, and no `published` at all,
    so a site deployed before then reads as 0 of each - which is what it has
    always reported - rather than as an error mid-upload.
    """
    found = body.get(rows)
    if not isinstance(found, list):
        return 0
    return sum(1 for row in found if isinstance(row, dict) and row.get(flag) is True)


#: What the person ingest did with a proposal that wrote one: filed it, or
#: made one still waiting say what the payload says now. The other two,
#: `unchanged` and `decided`, wrote nothing (`proposeRevisionTransaction` in
#: `frontend/server/utils/revisions.ts`).
FILED = ("created", "refreshed")


def proposals_filed(body: dict) -> int:
    """How many changes to stored candidacies the answer says the site left for
    a reviewer (`proposals`, by what became of each: `FILED`).

    Read defensively, like `flagged`: the field is there only when the request
    proposed anything, and a site deployed before it answered without it.
    """
    found = body.get("proposals")
    if not isinstance(found, dict):
        return 0
    return sum(
        n for outcome, n in found.items() if outcome in FILED and isinstance(n, int)
    )


def dropped_line(change: dict) -> str:
    """One change the site did not write, as the run's log prints it."""
    why = (
        "the job is removed"
        if change.get("reason") == "removed"
        else "the site's is kept"
    )
    return (
        f"{change.get('krs') or '?'} {change.get('field')}: site "
        f"{change.get('stored') or '-'}, payload {change.get('sent') or '-'} "
        f"({why}; edge {change.get('edgeId')})"
    )


def unplaced_employments(body: dict) -> list[dict]:
    """The jobs the answer says the site took the person without, because it
    has no page for their company (`unplacedEmployments`).

    Read defensively, like `dropped_changes`: a site deployed before the
    field existed answers without it - it refused the whole person instead -
    and a row without a company is nothing the uploader could act on.
    """
    found = body.get("unplacedEmployments")
    if not isinstance(found, list):
        return []
    return [job for job in found if isinstance(job, dict) and job.get("krs")]


def unplaced_line(job: dict) -> str:
    """One job the site took a person without, as the run's log prints it.

    In the past tense: where the request sent after creating the company was
    refused, the page is there by now and the job is still not on it.
    """
    return (
        f"{job.get('krs')} {job.get('role') or '?'} from {job.get('start') or '?'}: "
        "not placed, the company had no page"
    )


def missing_companies(resp: requests.Response) -> list[str]:
    """The companies the person ingest says it has no page for.

    Said one of two ways, by the two ingests a run may meet. Since 2026-10-14
    the site takes the person and lists the jobs it could not place in
    `unplacedEmployments`; before, it refused the whole person with a 404
    listing the companies in `data`, and wrote nothing.

    Deduplicated, e.g if a person was employed there twice. Empty for any
    other answer - a 404 that does not list them is a refusal like any other,
    not something creating a company could fix.
    """
    if resp.status_code == 200:
        return sorted(
            {str(job["krs"]) for job in unplaced_employments(json_object(resp))}
        )
    if resp.status_code != 404:
        return []
    data = json_object(resp).get("data")
    if not isinstance(data, list):
        return []
    return sorted({str(krs) for krs in data})


def person_answer(resp: requests.Response) -> PersonResult:
    """What one answer of the person ingest says the site did with a person.

    Only the answer: the companies created on the way and the candidacies the
    site left out are the uploader's to count (`PersonUploader.upload_person`).
    """
    if resp.status_code != 200:
        return PersonResult(
            "failed",
            status=resp.status_code,
            error=refusal(resp.status_code, resp.text),
        )
    body = json_object(resp)
    outcome = body.get("person")
    person_id = body.get("personId")
    return PersonResult(
        # A site from before the field was added said only that it took the
        # person, and taking is a write as far as anyone can tell.
        outcome if outcome in ANSWERED else "updated",
        status=resp.status_code,
        employments_created=flagged(body, "companies", "created"),
        employments_published=flagged(body, "companies", "published"),
        candidacies_created=flagged(body, "elections", "created"),
        proposals_filed=proposals_filed(body),
        dropped=dropped_changes(body),
        person_id=str(person_id) if person_id else None,
        unplaced_jobs=unplaced_employments(body),
    )


class NumpyEncoder(json.JSONEncoder):
    def default(self, o):
        if isinstance(o, np.ndarray):
            return o.tolist()
        return super().default(o)


class Args:
    endpoint: str
    submit: bool
    type: typing.Literal[
        "person", "company", "region", "score", "extraction", "computeNodes"
    ]
    database: str
    limit: int | None
    offset: int | None
    model: str | None
    max_new: int | None


def parse_args() -> Args:
    parser = argparse.ArgumentParser(
        description="Upload koryta data to Firestore from stdin."
    )
    parser.add_argument(
        "--endpoint", default="http://localhost:3000", help="API endpoint URL"
    )
    parser.add_argument("--submit", action="store_true", help="Submit data to the API")
    parser.add_argument(
        "--type",
        choices=["person", "company", "region", "score", "extraction", "computeNodes"],
        help="Entity type to query",
    )
    parser.add_argument(
        "--database", type=str, default="koryta-pl", help="Firebase Database ID"
    )
    parser.add_argument(
        "--limit", type=int, help="Maximum number of entities to upload."
    )
    parser.add_argument(
        "--offset", type=int, default=0, help="Skip the first N entities."
    )
    parser.add_argument(
        "--prod", action="store_true", help="Production mode (requires token auth)"
    )
    parser.add_argument(
        "--max-new",
        type=int,
        help="For --type region: create at most N of the regions the site "
        "lacks; the rest wait for the next run, as the night's region step "
        "sends them.",
    )
    parser.add_argument(
        "--model",
        type=str,
        help="For --type score: store the scores under this uid instead of the "
        "one the rows carry. The name must contain 'pipeline', which is what "
        "marks a uid as not a person's.",
    )
    args = parser.parse_known_args()[0]
    return args  # type: ignore


def clean_payload(payload):
    if isinstance(payload, dict):
        return {k: clean_payload(v) for k, v in payload.items() if v is not None}
    elif isinstance(payload, list):
        return [clean_payload(v) for v in payload if v is not None]
    else:
        return payload


#: The earliest election whose candidacies are sent to the site.
#:
#: 1998, not 2000. The cut-off went in at 2000 on 2026-08-24, when a candidacy
#: the ingest could not place failed the whole person with a 500; the 1990s were
#: where those came from. Since 2026-08-31 the ingest drops such a candidacy and
#: says so in `unplacedElections` instead, so the cut-off no longer protects
#: anything - and what it went on doing was keeping 1998 off the site.
#:
#: 1998's local elections were fought in the powiaty and województwa of the
#: reform that took effect on 1 January 1999, so their codes are today's: 15,468
#: of the 15,961 1998 candidacies in the 2026-09-29 `people_enriched` name a
#: region the site has a node for. The site held 180 candidacies from 1998 that
#: day, against 1,744 from 2002, and 34 pages with a party and no candidacy at
#: all had a placeable one from 1998 and nothing placeable after it.
#:
#: Earlier years stay out, because nothing in them can be placed. 1994 was
#: fought in the 49 old voivodeships and none of its 9,045 codes names a region
#: node; the parliamentary lists of 1991, 1993 and 1997 carry no region at all.
#: Sending them would only fill the run's report of unplaced candidacies.
FIRST_SENT_ELECTION_YEAR = 1998


def sendable_elections(elections: list[dict]) -> list[dict]:
    """The candidacies of a payload worth sending. See `FIRST_SENT_ELECTION_YEAR`.

    A candidacy with no year is left out, as it always has been: the ingest
    dates an edge by it, and an undated candidacy is indistinguishable from
    every other one in the same region.
    """
    return [
        election
        for election in elections
        if int(election.get("election_year") or 0) >= FIRST_SENT_ELECTION_YEAR
    ]


class Uploader:
    # Per-type ingest URLs handled by the generic submit_entity path. Extraction
    # is handled by ExtractionUploader (batched), so it is intentionally absent.
    TYPE_URLS: dict[str, str] = {}
    #: What a run of this type counts, each shown on the page even at zero.
    COUNTERS: tuple[str, ...] = ("uploaded", "failed", "skipped")

    def __init__(
        self,
        args: Args,
        tokens: TokenSource | None = None,
        session: requests.Session | None = None,
    ):
        self.args = args
        # How the run signs in - `stores.koryta_login`. Nothing is asked of it
        # until a request needs a token, so building an uploader signs in to
        # nothing.
        self.tokens = tokens if tokens is not None else token_source(args.endpoint)
        self.session = session if session is not None else requests.Session()
        #: Off once a renewed token was refused as well, or could not be had:
        #: from then on a 401 is the site refusing this account, and renewing
        #: for every person would mint - or ask for - one per request.
        self.can_refresh = True
        #: Where the run is reported, when it is.
        self.status: JobRun | None = None
        self.counts: collections.Counter[str] = collections.Counter(
            dict.fromkeys(self.COUNTERS, 0)
        )
        #: The first `ERRORS_KEPT` failures, as "<name or krs>: <what>".
        self.errors: list[str] = []
        #: Rows the run has got through, the skipped ones included.
        self.done = 0

    @staticmethod
    def create(
        args: Args,
        tokens: TokenSource | None = None,
        session: requests.Session | None = None,
    ) -> "Uploader":
        if args.type == "person":
            return PersonUploader(args, tokens, session)
        if args.type == "company":
            return CompanyUploader(args, tokens, session)
        if args.type == "extraction":
            return ExtractionUploader(args, tokens, session)
        if args.type == "score":
            return ScoreUploader(args, tokens, session)
        if args.type == "computeNodes":
            return ComputeNodesUploader(args, tokens, session)
        if args.type == "region":
            return RegionUploader(args, tokens, session)
        return Uploader(args, tokens, session)

    def auth_headers(self) -> dict[str, str]:
        """Headers for one request, with whichever token is good now."""
        return {
            "Content-Type": "application/json",
            "Authorization": f"Bearer {self.tokens.token()}",
        }

    def post(
        self,
        url: str,
        data: str | None = None,
        timeout: float | None = REQUEST_TIMEOUT,
    ) -> requests.Response:
        """POST as the run's account; a 401 renews the token once and asks again.

        An id token lasts an hour and an upload of a few thousand people does
        not - the browser login's least of all, since nothing renews it before
        the site refuses it. A renewal that cannot be had raises, and the
        payload in hand is counted as failed.
        """
        resp = self.session.post(
            url, data=data, headers=self.auth_headers(), timeout=timeout
        )
        if resp.status_code != 401 or not self.can_refresh:
            return resp
        try:
            self.tokens.refresh()
        except Exception:
            self.can_refresh = False
            raise
        resp = self.session.post(
            url, data=data, headers=self.auth_headers(), timeout=timeout
        )
        if resp.status_code == 401:
            self.can_refresh = False
        return resp

    def submit_entity(self, payload) -> requests.Response:
        url = self.TYPE_URLS.get(self.args.type, None)

        if url is None:
            raise NotImplementedError(
                f"This function is not implemented for ${self.args.type}"
            )

        return self.submit_payload(url, payload)

    def submit_payload(self, url, payload, fail=True, verbose=False):
        print(
            f"Uploading {payload['name']}... to {url}",
            end=" ",
            file=sys.stderr,
        )
        cleaned_payload = clean_payload(payload)

        if "elections" in cleaned_payload:
            cleaned_payload["elections"] = sendable_elections(
                cleaned_payload["elections"]
            )

        request = json.dumps(cleaned_payload, cls=NumpyEncoder)
        if verbose:
            print(request, file=sys.stderr)
            print(payload, file=sys.stderr)
            print(cleaned_payload, file=sys.stderr)
        resp = self.post(url, request)
        if resp.status_code in [200, 201]:
            print("  OK", file=sys.stderr)
        else:
            print(f"FAILED ({resp.status_code}): {resp.text}", file=sys.stderr)
            if resp.status_code == 500:
                print(f"Payload: {payload}", file=sys.stderr)
            if fail:
                raise IngestRefused(resp.status_code, resp.text, payload)

        return resp

    def submit_results(self, entities):
        self.success_count = 0
        self.total = 0
        self.note_progress(0, total=len(entities))
        for idx, payload in tqdm(enumerate(entities), total=len(entities)):
            if self.args.limit is not None and idx >= self.args.limit:
                print(f"Reached limit {self.args.limit}")
                break
            time.sleep(0.3)
            name = payload.get("name", None) if payload is not None else None
            if payload is None or name is None:
                print(
                    f"[{idx + 1}/{self.total}] Skipping invalid payload ...",
                    file=sys.stderr,
                )
                self.counts["skipped"] += 1
            else:
                self.submit_one(idx, payload, name)
            self.note_progress(idx + 1)

        failures = self.total - self.success_count
        print(
            f"\nUpload complete. Success: {self.success_count}, Failed: {failures}",
            file=sys.stderr,
        )
        self.report()

    def submit_one(self, idx: int, payload: dict, name: str) -> None:
        """Send one payload, and count what came of it."""
        label = str(payload.get("krs") or name)
        try:
            resp = self.check_success(self.submit_entity(payload))
        except Exception as error:
            # One bad row must not take the other 3,927 with it. The
            # `Failed:` count the run ends on says this was always the intent,
            # but `submit_payload` raises by default, so a single 404 - a
            # payload naming an owner the site does not have, say - ended the
            # run a few dozen companies in.
            self.total += 1
            print(
                f"[{idx + 1}] {payload.get('krs')} {name}: {error}",
                file=sys.stderr,
            )
            self.fail(label, one_line(error))
            return
        if resp.status_code in [200, 201]:
            self.counts["uploaded"] += 1
        else:
            self.fail(label, refusal(resp.status_code, resp.text))

    def fail(self, label: str, error: str) -> None:
        self.counts["failed"] += 1
        if len(self.errors) < ERRORS_KEPT:
            self.errors.append(f"{label}: {error}")

    def note_progress(self, done: int, total: int | None = None) -> None:
        self.done = done
        if self.status is not None:
            self.status.progress(done, total=total, counters=self.counts)

    def finish(self, status: JobRun) -> None:
        """Tell the page how the run ended, which only the uploader knows.

        Exit code 0 whatever happened, because that is what the command exits
        with: a failed payload is counted, never raised.
        """
        attempted = self.done - self.counts["skipped"]
        failed = self.counts["failed"]
        status.finish(
            run_state(attempted, failed),
            stop_reason=failure_reason(attempted, failed),
            errors=self.errors,
            exit_code=0,
            counters=self.counts,
            done=self.done,
        )

    def report(self) -> None:
        """Anything the run should say beyond how many requests succeeded."""

    def check_success(self, resp):
        self.total += 1
        if resp.status_code in [200, 201]:
            self.success_count += 1
        return resp


class CompanyUploader(Uploader):
    def __init__(
        self,
        args: Args,
        tokens: TokenSource | None = None,
        session: requests.Session | None = None,
        companies_policy: ProcessPolicy | None = None,
    ):
        super().__init__(args, tokens, session)
        self._company_payloads: dict | None = None
        #: What the `Companies` pipeline runs under when a company has to be
        #: looked up. None is `setup_context`'s default, which reuses an output
        #: on disk or in the shared cache - right on a laptop that keeps it
        #: current, and a stale copy on a fresh container.
        self.companies_policy = companies_policy

    @typing.override
    def submit_entity(self, payload):
        mapped_payload = dict(payload)
        return self.submit_company(mapped_payload["krs"], mapped_payload)

    @property
    def company_payloads(self) -> dict:
        """Company payloads keyed by KRS, loaded lazily from the Companies
        pipeline.

        Only needed as a fallback when a caller asks to submit a company by KRS
        without providing a payload (e.g. PersonUploader creating a missing
        company). Uploading companies with explicit payloads from stdin never
        triggers this, so `--type company` avoids re-running the whole
        (expensive) Companies pipeline.
        """
        if self._company_payloads is None:
            print("Loading company payloads from Companies pipeline")
            ctx = setup_context(policy=self.companies_policy)[0]
            df = Companies().read_or_process(ctx)
            self._company_payloads = {c["krs"]: c for c in iterate_pipeline_dict(df)}
        return self._company_payloads

    def submit_company(self, krs: str, payload: dict | None, fail: bool = True):
        current_target_url = f"{self.args.endpoint}/api/ingest/company"
        if payload is None:
            payload = self.company_payloads.get(krs, None)
            if payload is None:
                raise ValueError(f"Couldn't look up {krs} in Companies pipeline")

        assert payload is not None

        # TODO move it somewhere else - Companies pipeline?
        #
        # Two kinds of owner, because the register names two. A company owner
        # has a KRS number and becomes a place-to-place edge; a gmina, powiat or
        # wojewodztwo has none and is carried as the TERYT code
        # `entities.company_categories`' sibling `scrapers.map.jst` resolved its
        # name to. Only the first used to be kept - `if parent.get("krs")` - so
        # all 1,675 government owners in the register died here.
        # Derived here only when the payload has not worked them out already.
        # `CompaniesPayloads` has, and it carries no `parents` at all - so
        # deriving unconditionally overwrote 946 company owners and 1,390 JST
        # owners with two empty lists, and the ingest reported every one of the
        # 3,928 uploads as OK while writing no ownership edge whatsoever. Same
        # guard `categories` has above, and for the same reason: a company that
        # arrives straight from the `Companies` pipeline because somebody works
        # there has `parents` and nothing else, and one that comes through
        # `CompaniesPayloads` is the other way round.
        if "owners" not in payload and "owner_teryts" not in payload:
            owners, owner_teryts = [], []
            skarb_panstwa = False
            for parent in payload.get("parents", []):
                if not isinstance(parent, dict):
                    continue
                if parent.get("krs"):
                    owners.append(parent["krs"])
                elif parent.get("teryt") == SKARB_PANSTWA:
                    # Not a territory, and the ingest must not look it up as
                    # one. Same split `CompaniesPayloads` does.
                    skarb_panstwa = True
                elif parent.get("teryt"):
                    owner_teryts.append(parent["teryt"])
            payload["owners"] = owners
            payload["owner_teryts"] = owner_teryts
            payload["owner_skarb_panstwa"] = skarb_panstwa
        # Who set it up, where a public body did, on the same terms: a company
        # straight from `Companies` carries `founded_by` and no `founders`.
        if "founders" not in payload:
            (
                payload["founders"],
                payload["founder_teryts"],
                payload["founder_skarb_panstwa"],
            ) = split_owners(payload.get("founded_by"))
        if "teryt_code" in payload and payload["teryt_code"]:
            payload["teryt"] = payload["teryt_code"]
        # `CompaniesPayloads` already worked these out, but a company created
        # because somebody works there arrives straight from the `Companies`
        # pipeline and has none. Filled in rather than recomputed, so the two
        # paths cannot disagree about what a company is - and so an empty list
        # from the payload producer stays empty rather than being taken for a
        # missing value.
        form = payload.get("form")
        form = form if isinstance(form, str) and form.strip() else None
        if "categories" not in payload:
            activity = payload.get("activity")
            wiki_categories = payload.get("wiki_categories")
            payload["categories"] = categories_for(
                payload.get("krs"),
                list(activity) if isinstance(activity, (list, np.ndarray)) else [],
                form,
                list(wiki_categories)
                if isinstance(wiki_categories, (list, np.ndarray))
                else [],
                treasury=on_the_treasury_list(payload.get("treasury_share")),
                name=payload.get("name"),
            )
        if "supervisory_body" not in payload:
            payload["supervisory_body"] = supervisory_body(form)
        if "paid_seats" not in payload:
            add_seat_pay(payload, payload.get("krs"))
        # The register's own `formaPrawna`, for display beside a hospital's
        # board. Not filled in when absent, unlike the two above: those follow
        # from the form by a rule this side can apply, and this is the form.
        if "legal_form" not in payload and form:
            payload["legal_form"] = form
        # A company created because a person works there comes straight from
        # the Companies pipeline, town and all, rather than through
        # CompaniesPayloads, so it needs the same naming. A name with no town
        # beside it goes as it is: the night's import sends the site's own.
        if "city" in payload:
            payload["name"] = display_name(
                payload.get("name"), payload["city"], payload.get("krs")
            )
        return self.submit_payload(current_target_url, payload, fail=fail)


class PersonUploader(CompanyUploader):
    """PersonUploader submits results for a given person.

    It inherits CompanyUplader, since it needs to upload companies
    if they are missing."""

    COUNTERS = PERSON_COUNTERS

    def __init__(
        self,
        args: Args,
        tokens: TokenSource | None = None,
        session: requests.Session | None = None,
        companies_policy: ProcessPolicy | None = None,
    ):
        super().__init__(args, tokens, session, companies_policy)
        #: Candidacies the site accepted the person without. Counted because
        #: the ingest no longer fails a person over one: a candidacy PKW filed
        #: without a constituency, or one in a region with no node yet, used to
        #: 500 the whole request and take the person's employments with it. The
        #: run has to say what it left behind, or the fix is just silence.
        self.unplaced: collections.Counter[str] = collections.Counter()

    @typing.override
    def submit_one(self, idx: int, payload: dict, name: str) -> None:
        result = self.upload_person(payload)
        self.total += 1
        if result.outcome != "failed":
            self.success_count += 1
        elif result.status is None:
            # No answer at all, so nothing has printed why; an answer that
            # refused the person was printed as it came.
            print(
                f"[{idx + 1}] {payload.get('krs')} {name}: {result.error}",
                file=sys.stderr,
            )
        self.count_person(name, result)

    def upload_person(self, payload: dict) -> PersonResult:
        """Send one person and say what the site made of them - creating any
        company the site has no page for, and sending the person again so that
        their jobs there are placed.

        The site takes the person without those jobs and lists them
        (`unplacedEmployments`), so a company that cannot be created costs the
        person its jobs and nothing else: they are counted, printed, and kept
        among the run's errors. A site deployed before 2026-10-14 refuses the
        whole person with a 404 instead and writes nothing, so there a company
        that cannot be created still fails the person.

        Nothing that goes wrong with one person raises: a refusal, no answer at
        all, a company that could not be created. An upload of thousands goes
        on past each, so the result says what happened instead, and the daily
        import (`jobs.people_import`) counts it exactly as a run of this
        command does.
        """
        url = f"{self.args.endpoint}/api/ingest/person"
        # Says this reads `unplacedEmployments`: without it the site answers
        # the 404 an uploader from before 2026-10-14 expects. Added here rather
        # than to the payload, so what a run writes down as sent, and hashes,
        # is the payload alone. A site from before then drops the field.
        sent = {**payload, "reportUnplacedEmployments": True}
        try:
            resp = self.submit_payload(url, sent, fail=False)
        except Exception as error:
            return PersonResult("failed", error=one_line(error))
        missing = missing_companies(resp)
        if not missing:
            return self.answered(resp, person_answer(resp))
        created, refused = self.create_companies(missing)
        if resp.status_code == 404:
            return self.send_once_created(url, sent, created, refused)
        return self.send_again(url, sent, resp, created, refused)

    def send_once_created(
        self,
        url: str,
        payload: dict,
        created: int,
        refused: list[tuple[int | None, str]],
    ) -> PersonResult:
        """A person a site deployed before 2026-10-14 refused whole for want
        of a page for some company: sent again once every one is created, and
        failed with the first that could not be - nothing of them is written
        until then."""
        if refused:
            status, why = refused[0]
            return PersonResult(
                "failed", status=status, companies_created=created, error=why
            )
        try:
            resp = self.submit_payload(url, payload, fail=False)
        except Exception as error:
            return PersonResult(
                "failed", companies_created=created, error=one_line(error)
            )
        result = person_answer(resp)
        result.companies_created = created
        return self.answered(resp, result)

    def send_again(
        self,
        url: str,
        payload: dict,
        resp: requests.Response,
        created: int,
        refused: list[tuple[int | None, str]],
    ) -> PersonResult:
        """A person the site took without the jobs at companies it has no page
        for (`resp`): sent again, once any of them is created, so that the jobs
        there are placed. The companies that could not be created are the
        person's `problems`, and their jobs stay `unplaced_jobs`."""
        first = person_answer(resp)
        first.companies_created = created
        first.problems = [why for _, why in refused]
        if not created:
            return self.answered(resp, first)
        # Onto the page the first request filed the person under, by its id,
        # however it found it: the payload's own lookup would find the same
        # page, but this is the one identifier that cannot find another.
        again = {**payload, "korytaId": first.person_id} if first.person_id else payload
        try:
            second = self.submit_payload(url, again, fail=False)
        except Exception as error:
            first.problems.append(f"ponowna wysyłka: {one_line(error)}")
            return self.answered(resp, first)
        if second.status_code != 200:
            # The person is in all the same, and the jobs at the companies
            # just created are left as unplaced, which keeps the person out
            # of what the next night leaves alone as sent
            # (`jobs.people_import.remembered`): it sends them again.
            first.problems.append(
                f"ponowna wysyłka: {refusal(second.status_code, second.text)}"
            )
            return self.answered(resp, first)
        return self.answered(second, first.then(person_answer(second)))

    def create_companies(
        self, missing: list[str]
    ) -> tuple[int, list[tuple[int | None, str]]]:
        """Create each company the site has no page for, from `Companies`.

        How many it created, and each it could not: the status of the answer
        - None where there was none - and "firma <krs>: <what>". Every one is
        tried, so a company that cannot be created keeps no other off the site.
        """
        created = 0
        refused: list[tuple[int | None, str]] = []
        for krs in missing:
            result = self.create_company(krs)
            if result.outcome == "failed":
                refused.append((result.status, result.error))
            else:
                created += 1
        return created, refused

    def create_company(self, krs: str) -> CompanyResult:
        """Create one company the site has no page for, from `Companies`, and
        say what the site did with it: also what the night does with each
        company its people name before it sends them
        (`koryta_people_import --companies-only`)."""
        print(f"No page for company {krs}: creating it", file=sys.stderr)
        try:
            resp = self.submit_company(krs, None, fail=False)
        except Exception as error:
            return CompanyResult(krs, "failed", error=f"firma {krs}: {one_line(error)}")
        result = company_answer(krs, resp, "created")
        if result.outcome != "failed":
            # Looked up, and named for display, on the way: `submit_company`.
            result.name = self.company_payloads.get(krs, {}).get("name")
        return result

    def answered(self, resp: requests.Response, result: PersonResult) -> PersonResult:
        """`result`, with the candidacies `resp` - the last answer about the
        person - says the site left out, tallied for the closing report."""
        result.unplaced = self.count_unplaced(resp)
        return result

    def count_person(self, name: str, result: PersonResult) -> None:
        """Add one person's upload to what the run has counted."""
        self.counts[result.outcome] += 1
        self.counts["employments_created"] += result.employments_created
        self.counts["employments_published"] += result.employments_published
        self.counts["candidacies_created"] += result.candidacies_created
        self.counts["companies_created"] += result.companies_created
        self.counts["unplaced"] += result.unplaced
        # Each one printed as it comes: few, and every one is a disagreement
        # between the register and the site that somebody should read.
        self.counts["dropped_changes"] += len(result.dropped)
        for change in result.dropped:
            print(f"{name}: {dropped_line(change)}", file=sys.stderr)
        # The same for a job the site took the person without: its company is
        # one the uploader could not create, which the run's errors name, and
        # the daily import sends the person again the next night.
        self.counts["employments_unplaced"] += len(result.unplaced_jobs)
        for job in result.unplaced_jobs:
            print(f"{name}: {unplaced_line(job)}", file=sys.stderr)
        if result.outcome == "failed":
            self.keep_error(f"{name}: {result.error}")
        for problem in result.problems:
            print(f"{name}: {problem}", file=sys.stderr)
            self.keep_error(f"{name}: {problem}")

    def keep_error(self, error: str) -> None:
        """Keep `error` among the run's, up to `ERRORS_KEPT`."""
        if len(self.errors) < ERRORS_KEPT:
            self.errors.append(error)

    def count_unplaced(self, resp: requests.Response) -> int:
        """Tally what the response says it could not place, and say how many.

        Read defensively: a non-200, a body that is not JSON, or a site
        deployed before the field existed all mean "nothing to report" rather
        than an error in the middle of an upload of several thousand people.
        """
        if resp.status_code != 200:
            return 0
        try:
            body = resp.json()
        except ValueError:
            return 0
        if not isinstance(body, dict):
            return 0
        counted = 0
        for entry in body.get("unplacedElections") or []:
            if not isinstance(entry, dict):
                continue
            kind = "expected" if entry.get("expected") else str(entry.get("reason"))
            year = entry.get("election_year") or "?"
            self.unplaced[f"{entry.get('election_type')} {year} ({kind})"] += 1
            counted += 1
        return counted

    @typing.override
    def report(self) -> None:
        if not self.unplaced:
            return
        total = sum(self.unplaced.values())
        print(
            f"\n{total} candidacies were not placed. `expected` is an election "
            "PKW published no constituency mapping for; the rest are worth a "
            "look - `no-region` names a code no region node has, a fault since "
            "every gmina is one (2026-11-22).",
            file=sys.stderr,
        )
        for label, count in self.unplaced.most_common(UNPLACED_REPORTED):
            print(f"  {count:6d}  {label}", file=sys.stderr)
        if len(self.unplaced) > UNPLACED_REPORTED:
            print(
                f"  ... and {len(self.unplaced) - UNPLACED_REPORTED} more kinds",
                file=sys.stderr,
            )


def score_changes(
    scores: typing.Iterable[PersonScore],
    on_pages: typing.Mapping[str, int],
    retract: bool = True,
) -> dict[str, int | None]:
    """What has to change for the pages to say what a model says now: node id
    -> its new score, or None for a person it no longer rates.

    `on_pages` is what they held in the export the run read. Sent whole, a
    night would ask the site about 140,000 scores to change some 2,000.

    `retract` is off when the caller has only part of the run: a partial
    upload cannot tell a dropped score from one that was never sent.
    """
    wanted = {score.node_id: int(score.score) for score in scores}
    changes: dict[str, int | None] = {
        node: score for node, score in wanted.items() if on_pages.get(node) != score
    }
    if retract:
        changes.update((node, None) for node in on_pages if node not in wanted)
    return changes


class ScoreUploader(Uploader):
    """Uploads one scoring model's shortlist of people worth a look.

    `/api/ingest/scores` keeps each score on the person's page, under the
    model's uid, and counts the page's total again. Nothing else holds it
    (decision on 2026-12-23). A model's scores are its own, so uploading one
    never touches another's.

    Unlike the per-entity uploaders this takes the whole run at once, because
    what to write can only be decided against what the pages held before it.
    """

    COUNTERS = ("written", "retracted", "unchanged")

    @typing.override
    def submit_results(self, entities):
        self.note_progress(0, total=len(entities))
        rows = [PersonScore(**e) for e in entities if e is not None]
        if not rows:
            print("No scores to upload.", file=sys.stderr)
            self.note_progress(len(entities))
            return

        model = self.model_of(rows)
        # Only part of the run reached us, so a person missing from it may
        # simply have been cut off rather than dropped by the model.
        partial = bool(self.args.limit or self.args.offset)
        people = KorytaPeople().read_or_process(setup_context()[0])
        written, retracted, unchanged = self.replace_scores(
            model, rows, scores_on_pages(people, model), retract=not partial
        )

        self.total = len(rows)
        self.success_count = len(rows)
        self.counts["written"] = written
        self.counts["retracted"] = retracted
        self.counts["unchanged"] = unchanged
        self.note_progress(len(entities))
        print(
            f"\nUpload complete. Model: {model}, written: {written}, "
            f"retracted: {retracted}, unchanged: {unchanged}",
            file=sys.stderr,
        )

    def replace_scores(
        self,
        model: str,
        rows: list[PersonScore],
        on_pages: typing.Mapping[str, int],
        retract: bool = True,
    ) -> tuple[int, int, int]:
        """Make the pages say what this run of the model says: how many scores
        that wrote, how many it took off, and how many rated people's pages
        said so already.

        By the site's count, which compares each score with the page as it is:
        one that a run since the export has written is not written again.
        """
        changes = score_changes(rows, on_pages, retract)
        print(
            f"{model}: {len(rows)} scores, {len(on_pages)} on the pages -> "
            f"{len(changes)} to send"
            + ("" if retract else " (nothing taken off for a partial upload)"),
            file=sys.stderr,
        )
        written = retracted = 0
        missing: list[str] = []
        for chunk in itertools.batched(changes.items(), SCORES_A_REQUEST):
            answer = self.send_scores(model, chunk)
            written += answer["written"]
            retracted += answer["retracted"]
            missing += answer["missing"]
        if missing:
            print(f"{model}: no page for {', '.join(missing)}", file=sys.stderr)
        rated = {row.node_id for row in rows}
        return written, retracted, len(rated) - written - len(rated & set(missing))

    def send_scores(
        self, model: str, changes: typing.Iterable[tuple[str, int | None]]
    ) -> dict:
        """One request's worth of `score_changes`, and what the site did."""
        scores = [{"nodeId": node, "score": score} for node, score in changes]
        resp = self.post(
            f"{self.args.endpoint}/api/ingest/scores",
            json.dumps({"model": model, "scores": scores}),
        )
        if resp.status_code != 200:
            raise IngestRefused(
                resp.status_code, resp.text, f"{len(scores)} scores of {model}"
            )
        return json_object(resp)

    def model_of(self, rows: list[PersonScore]) -> str:
        """The uid to store this run under, and a check that it is a robot's.

        The site refuses any other: a score under a person's uid would mark
        thousands of people as looked at when nobody has looked at them.
        """
        if self.args.model:
            model = self.args.model
        else:
            models = {row.model for row in rows}
            if len(models) != 1:
                raise ValueError(
                    f"Expected one model per upload, got {sorted(models)}. "
                    "Upload each model's scores separately, or pass --model."
                )
            model = models.pop()

        if not is_pipeline_uid(model):
            raise ValueError(
                f"Model uid {model!r} does not contain 'pipeline', so the site "
                "would count its scores as human review."
            )
        return model


class ExtractionUploader(Uploader):
    """Uploads facts extracted from newspaper articles.

    Each stdin line is a full article carrying an ``extracted_facts`` list. The
    ``/api/ingest/extraction`` endpoint accepts a batch of articles in a single
    request, so unlike the per-entity uploaders we post everything at once. The
    articles have no ``name`` field, so the generic ``submit_results`` (which
    skips nameless payloads and prints ``payload['name']``) doesn't apply.
    """

    COUNTERS = ("articles", "facts")

    @typing.override
    def submit_results(self, entities):
        url = f"{self.args.endpoint}/api/ingest/extraction"
        articles = [e for e in entities if e is not None]
        fact_count = sum(len(a.get("extracted_facts") or []) for a in articles)
        self.total = fact_count
        self.success_count = 0
        self.note_progress(0, total=len(entities))

        print(
            f"Uploading {len(articles)} articles ({fact_count} facts) to {url}...",
            end=" ",
            file=sys.stderr,
        )
        # Note: do not run clean_payload here — the endpoint schema keeps
        # `title`/`publication_date` as nullable-but-required, so stripping
        # their `null` values would fail validation. No timeout either: the
        # whole run is this one request, and it is as long as the run is big.
        resp = self.post(
            url,
            json.dumps({"articles": articles}, cls=NumpyEncoder),
            timeout=None,
        )
        if resp.status_code in [200, 201]:
            print("  OK", file=sys.stderr)
            self.success_count = fact_count
        else:
            print(f"FAILED ({resp.status_code}): {resp.text}", file=sys.stderr)
            raise Exception(f"API error: {resp.status_code} - {resp.text}")

        self.counts["articles"] = len(articles)
        self.counts["facts"] = fact_count
        self.note_progress(len(entities))
        print(
            f"\nUpload complete. Articles: {len(articles)}, Facts: {fact_count}",
            file=sys.stderr,
        )


class ComputeNodesUploader(Uploader):
    """Uploads compute nodes POST request to the API."""

    @typing.override
    def submit_results(self, _entities):
        url = f"{self.args.endpoint}/api/stats/computeNodes"

        print(
            f"Calling compute nodes to {url}...",
            end=" ",
            file=sys.stderr,
        )
        # Unbounded, as it always was: the recount is minutes of work.
        resp = self.post(url, timeout=None)
        if resp.status_code in [200, 201]:
            print("  OK", file=sys.stderr)
        else:
            print(f"FAILED ({resp.status_code}): {resp.text}", file=sys.stderr)
            raise Exception(f"API error: {resp.status_code} - {resp.text}")

        print(
            "\nFinished",
            file=sys.stderr,
        )


#: What a row of the `LocalGovernmentOffices` table carries, and all of it
#: `/api/ingest/region` takes.
OFFICE_FIELDS = ("teryt", "region", "name", "regon", "nip")

#: What a `RegionPayloads` payload carries, and all of it `/api/ingest/region`
#: takes.
REGION_FIELDS = ("node_id", "type", "name", "teryt", "edge", "replaces")

#: The lists in `/api/ingest/region`'s answer, under its `regions` and
#: `offices`, and how a line of the run's output says each.
REGION_ANSWER_LISTS = {
    "regions": (
        ("created", "regions created"),
        ("renamed", "gminy renamed to the name with their kind"),
        ("orphaned", "regions created without an edge, their parent missing"),
        ("removed", "regions that were taken down, left so"),
        ("taken", "ids something else already has, left alone"),
        ("waiting", "regions left for a later run, past --max-new"),
    ),
    "offices": (
        ("without", "regions the table has no urząd for, left as they were"),
        ("refused", "rows left out for a REGON or NIP that fails its check digit"),
        ("unnamed", "urzędy whose name the „Urząd” chip would not know"),
    ),
}


def region_rows(entities) -> tuple[list[dict], list[dict], int]:
    """The region payloads and the urzędy table's rows among the lines read,
    and how many lines were neither.

    `RegionPayloads` wraps each payload as a JSON string in its `payload`
    column; the table's rows come as they are.
    """
    regions: list[dict] = []
    offices: list[dict] = []
    other = 0
    for row in entities:
        if not isinstance(row, dict):
            other += 1
            continue
        if isinstance(row.get("payload"), str):
            try:
                row = json.loads(row["payload"])
            except ValueError:
                row = None
            if not isinstance(row, dict):
                other += 1
                continue
        if row.get("type") == "region" and row.get("node_id"):
            regions.append(
                {key: row[key] for key in REGION_FIELDS if row.get(key) is not None}
            )
        elif row.get("teryt") and row.get("name") and row.get("regon"):
            offices.append({key: row.get(key) for key in OFFICE_FIELDS})
        else:
            other += 1
    return regions, offices, other


class RegionUploader(Uploader):
    r"""Sends `RegionPayloads` and the `LocalGovernmentOffices` table to
    `/api/ingest/region`, in one request.

    The site creates the regions it lacks - every gmina is one since
    2026-11-22 - and gives every region node the rows the relation dialog
    answers it with, so both go up whole and the site works out the rest:

        uv run koryta RegionPayloads --no-backup --refresh RegionPayloads \
            --output stderr 2> regions.jsonl
        uv run koryta LocalGovernmentOffices --no-backup --output stderr \
            2> offices.jsonl
        cat regions.jsonl offices.jsonl | uv run koryta_uploader --type region --submit

    Either file alone works too. `--max-new N` lets the site create at most N
    of the regions it lacks, the rest waiting for the next run; the night's
    step (`koryta_region_import`) sends them that way. `--limit` and
    `--offset` are refused rather than passed on: they count lines, and the
    lines are two tables run together, so a cut could leave a województwo
    with one of its two urzędy.
    """

    #: The site's answer to the last upload, for a job that reads its counts.
    answer: dict | None = None

    @typing.override
    def submit_results(self, entities):
        if self.args.limit is not None or self.args.offset:
            raise SystemExit(
                "--type region sends the whole table: --limit or --offset would "
                "cut it at a line. --max-new caps the regions it creates."
            )
        regions, offices, other = region_rows(entities)
        if other:
            print(
                f"Skipping {other} lines that are neither a region nor a row of "
                "the urzędy table.",
                file=sys.stderr,
            )
        url = f"{self.args.endpoint}/api/ingest/region"
        print(
            f"Uploading {len(regions)} regions and {len(offices)} urzędy to {url}...",
            end=" ",
            file=sys.stderr,
        )
        body: dict[str, typing.Any] = {"regions": regions, "offices": offices}
        max_new = getattr(self.args, "max_new", None)
        if max_new is not None:
            body["maxCreated"] = max_new
        resp = self.post(
            url, json.dumps(body, cls=NumpyEncoder), timeout=REGION_TIMEOUT
        )
        if resp.status_code not in (200, 201):
            print(f"FAILED ({resp.status_code}): {resp.text}", file=sys.stderr)
            raise IngestRefused(
                resp.status_code,
                resp.text,
                {"regions": len(regions), "rows": len(offices)},
            )
        print("  OK", file=sys.stderr)

        answer = json_object(resp)
        self.answer = answer
        placed = answer.get("regions")
        if isinstance(placed, dict):
            print(
                f"Regions: {placed.get('sent')} sent, {placed.get('unchanged')} "
                f"already there, {placed.get('edges')} edges written.",
                file=sys.stderr,
            )
        urzedy = answer.get("offices")
        if isinstance(urzedy, dict):
            print(
                f"Urzędy: on {urzedy.get('regions')} regions, updated "
                f"{urzedy.get('updated')}, already up to date "
                f"{urzedy.get('unchanged')}.",
                file=sys.stderr,
            )
        for part, lists in REGION_ANSWER_LISTS.items():
            for key, what in lists:
                listed = (answer.get(part) or {}).get(key)
                if isinstance(listed, dict) and listed.get("count"):
                    names = [str(name) for name in listed.get("named") or []]
                    more = ", ..." if listed["count"] > len(names) else ""
                    print(
                        f"{listed['count']} {what}: {', '.join(names)}{more}",
                        file=sys.stderr,
                    )


def print_results(entities):
    print("\n--- Payload Preview (First 3) ---", file=sys.stderr)
    for i in range(min(3, len(entities))):
        print(json.dumps(entities[i], indent=2, ensure_ascii=False), file=sys.stderr)


def read_payloads_filtered(args) -> list[dict]:
    # Read from stdin
    entities = []
    skipped = 0
    count = 0

    if sys.stdin.isatty():
        print("Waiting for JSONL data on standard input...", file=sys.stderr)

    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        try:
            payload = json.loads(line)
        except Exception as e:
            print(f"Error parsing JSON on line: {e}", file=sys.stderr)
            continue

        # Allow offsetting the reads, skipping the 'offset' first entries.
        if skipped < args.offset:
            skipped += 1
            continue

        entities.append(payload)
        count += 1

        if args.limit and count >= args.limit:
            break

    return entities


def main():
    args = parse_args()

    # The recount sends nothing: it asks the site to recount what it holds.
    if args.type == "computeNodes":
        entities: list[dict] = [{}]
    else:
        entities = read_payloads_filtered(args)
    print(f"Query returned {len(entities)} rows.", file=sys.stderr)

    if len(entities) == 0:
        print("No results.", file=sys.stderr)
        sys.exit(0)

    if not args.submit:
        print_results(entities)
        print("\nUse --submit to upload.", file=sys.stderr)
    else:
        submit(args, entities)


def submit(
    args: Args,
    entities: list,
    tokens: TokenSource | None = None,
    session: requests.Session | None = None,
) -> None:
    """Upload `entities`, reporting the run to /admin/procesy when its type is
    one the page follows (`REPORTED_AS`)."""
    reported = REPORTED_AS.get(args.type)
    if reported is None:
        Uploader.create(args, tokens, session).submit_results(entities)
        return
    job, unit = reported
    # A `with`, and the uploader built inside it, so a run that raises - a
    # sign-in refused, a site that is down - is reported as failed, and Ctrl+C
    # as stopped by hand.
    with JobRun(job, unit=unit, total=len(entities)) as status:
        uploader = Uploader.create(args, tokens, session)
        uploader.status = status
        uploader.submit_results(entities)
        uploader.finish(status)


if __name__ == "__main__":
    main()
