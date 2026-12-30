"""Send the candidacies and the crops to the site: `/api/ingest/declarations`.

The contract is the site's (`frontend/shared/declarations.ts`,
`declarationIngestSchema`): a candidacy is its `BipPersonOfInterest.key` with
the koryta pages it was matched to, an extract one crop - a file and a page -
with the candidacies it serves. Both have fixed ids, so sending one again
overwrites it rather than doubling it, and the site keeps a crop's pictures
once somebody has answered it.

Only candidacies with a page on the site go: the contract has no room for the
others (`kids` takes at least one), and an extract goes only for the
candidacies of those. Of a council's file, a page goes for a candidacy only
when the name read on it is the candidate's: one page of such a file holds a
stranger's declaration more often than not. The same holds for a file the links
named the candidate in by surname alone: it is a relative's as often as theirs.
Where OCR could not make that name out, a date inside every PKW window of the
candidate's does for it. The page's own birth date is not asked: the list leaves
it out, so that a declaration can speak against it (decision on 2026-10-29).

What was sent is kept in `bip_decl_sent` as a hash, so a run sends what is new
or changed since the last: a candidacy whose search moved on, a crop cut again.
A candidacy sent again takes its crops along, for a page tied to it since.

`--public-post` sends only the candidacies whose page holds a paid post, current
or ended, at a public company (`BipPersonOfInterest.public_post`), and the crops
that serve them: the site publishes a page from its declaration only then
(`frontend/server/utils/publicPosts.ts`), so a crop of anybody else would be
read for a page that never goes up.
After the upload the job calls `/api/declarations/sweep`, which compares the
readings settled since with their pages, and takes up the publication queue.
An upload that sent nothing calls no sweep; `sweep` calls it on its own.
"""

from __future__ import annotations

import base64
import hashlib
import json
import re
import time
from collections import Counter
from collections.abc import Callable, Iterable, Iterator
from dataclasses import dataclass, field, replace
from datetime import date
from typing import Any

import requests

from jobs.bip_declarations.reading import (
    birth_window,
    in_windows,
    name_matches,
    name_tokens,
    names_another,
)
from scrapers.stores import (
    BipDeclarationStore,
    DeclarationCropRow,
    DeclarationCutRow,
    DeclarationLink,
    PersonRow,
    SentRow,
)
from stores.koryta_login import TokenError, TokenSource

#: Where the site is. The merge of the declarations pages lands on autopush
#: first, and autopush writes to production's Firestore (as for people_import).
DEFAULT_ENDPOINT = "https://autopush.koryta.pl"
INGEST = "/api/ingest/declarations"
SWEEP = "/api/declarations/sweep"

# The site's limits (frontend/shared/declarations.ts).
MAX_CANDIDACIES_PER_REQUEST = 500
MAX_EXTRACTS_PER_REQUEST = 25
MAX_REQUEST_IMAGE_BYTES = 8_000_000
MAX_CANDIDACIES_PER_EXTRACT = 20
MAX_KIDS = 5
MAX_BIP_URLS = 10
UNIT_LEVELS = {"gmina", "powiat", "wojewodztwo"}
LOCAL_OFFICES = {
    "Rada gminy",
    "Rada miasta",
    "Rada powiatu",
    "Sejmik",
    "Rada dzielnicy",
    "Wójt",
    "Burmistrz",
    "Prezydent",
}
REASON = re.compile(r"^[a-z][a-z0-9_]{0,40}$")
HTTP_URL = re.compile(r"^https?://", re.I)
#: A skip the site may not repeat: the extract came before its candidacy did.
RETRIED_SKIPS = {"unknown_candidacy"}
#: How long to wait before each try again of a request the site did not take.
BACKOFF_S = (5, 15, 45)

METHODS = {"text_layer": "text_layer", "ocr": "ocr", "handwritten": "handwriting"}


def digest(record: dict[str, Any], *images: str) -> str:
    """A hash of what a record says, its pictures by their own hashes."""
    text = json.dumps(record, sort_keys=True, ensure_ascii=False) + "|".join(images)
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def candidacy_record(person: PersonRow, roots: list[str]) -> dict[str, Any] | None:
    """The candidacy as the site takes it, or None when it has no page there."""
    info = person.person
    kids = [str(k) for k in info.get("koryta_ids") or []][:MAX_KIDS]  # type: ignore[attr-defined]
    level, office = info.get("unit_level"), info.get("office")
    if not kids or level not in UNIT_LEVELS or office not in LOCAL_OFFICES:
        return None
    record: dict[str, Any] = {
        "key": person.key,
        "kids": kids,
        "teryt": str(info.get("teryt") or person.unit),
        "level": level,
        "office": office,
        "year": person.election_year,
        "status": person.status,
        "files": person.docs,
    }
    if info.get("unit_name"):
        record["unitName"] = str(info["unit_name"])[:200]
    if person.reason and REASON.match(person.reason):
        record["reason"] = person.reason
    urls = [u for u in roots if HTTP_URL.match(u) and len(u) <= 2000][:MAX_BIP_URLS]
    if urls:
        record["bipUrls"] = urls
    return record


@dataclass
class Extract:
    """One extract to send, with its pictures' ids to load when it goes."""

    id: str
    record: dict[str, Any]
    digest: str
    crop: tuple[str, int] | None = None
    image_bytes: int = 0


@dataclass
class _File:
    """What the upload knows about one file: its links, and whose they are."""

    sha256: str
    links: list[DeclarationLink]
    council: bool


def _person(row: PersonRow) -> tuple[tuple[str, ...], tuple[str, ...]]:
    """Who a candidacy is, by the words of the name: PKW spells one double
    surname with spaces round its hyphen in one election, without in another."""
    return tuple(name_tokens(row.first_name)), tuple(name_tokens(row.last_name))


def _by_first_name(file: _File) -> bool:
    """Whether a link that named the file's person gave their first name, not
    their surname alone: 19 of the first 500 crops were a relative's
    declaration, every one from a surname-only link (2026-10-31)."""
    return any(link.first_name for link in file.links if link.named)


def _given_names(row: PersonRow) -> set[str]:
    """The words of a candidate's given names, the middle one too, and as OCR
    reads them more often than not where they have an "ł": "Pawet"."""
    names = f"{row.first_name} {row.person.get('middle_name') or ''}"
    return {*name_tokens(names), *name_tokens(re.sub("[łŁ]", "t", names))}


def _named(name: str, row: PersonRow, given_names: set[str]) -> bool:
    """Whether the name read on a page is this candidate's. Their own middle
    name may come first: OCR takes a line's words out of order."""
    others = given_names - _given_names(row)
    return name_matches(name, row.first_name, row.last_name, others)


def _dated(
    crop: DeclarationCropRow, rows: list[PersonRow], given_names: set[str]
) -> bool:
    """Whether the date read on a page is that of the person `rows` are the
    candidacies of: inside every PKW window, with nobody else's name on the
    page. A wife's or a husband's date is inside often enough to ask."""
    row = rows[0]
    others = given_names - _given_names(row)
    return _in_pkw_windows(crop, rows)[1] == "yes" and not names_another(
        crop.name, row.first_name, row.last_name, others
    )


def _served(
    file: _File,
    crop: DeclarationCropRow,
    people: dict[str, PersonRow],
    given_names: set[str],
) -> tuple[list[str], bool, bool | None]:
    """The candidacies a page serves, whether a link named them, and whether the
    name read on the page is theirs (None when nothing was read).

    One person's file serves the candidacies its links named; when no link gave
    their first name, only on a page where the name read is theirs, or failing
    that the date (`_dated`). A council's page serves the candidacies whose name
    is the one read on it, and only when that is one person: two namesakes on a
    council are told apart by a reader, not here.

    `given_names` are everybody's on the list: they tell a stranger's first name
    from the words of a stamp or of the form.
    """
    name = crop.name
    if not file.council:
        keys = list(dict.fromkeys(link.key for link in file.links if link.named))
        first = people.get(keys[0]) if keys else None
        matches = _named(name, first, given_names) if name and first else None
        if matches or _by_first_name(file):
            return keys, True, matches
        rows = [people[key] for key in keys if key in people]
        if rows and _dated(crop, rows, given_names):
            return keys, True, matches
        return [], False, None
    if not name:
        return [], False, None
    keys = [
        key
        for key in dict.fromkeys(link.key for link in file.links)
        if key in people and _named(name, people[key], given_names)
    ]
    persons = {_person(people[k]) for k in keys}
    if len(persons) != 1:
        return [], False, None
    return keys, False, True


def _in_pkw_windows(
    crop: DeclarationCropRow, people: list[PersonRow]
) -> tuple[date | None, str]:
    """The full date read on a page, if any, and whether it fits every PKW
    window of the candidacies (`in_windows`)."""
    windows = [
        window
        for p in people
        if (window := birth_window(p.election_year, _int(p.person.get("pkw_age"))))
    ]
    born = date.fromisoformat(crop.birth_date) if len(crop.birth_date) == 10 else None
    return born, in_windows(born, windows)


def _machine(
    crop: DeclarationCropRow, people: list[PersonRow], name_match: bool | None
) -> dict[str, Any]:
    """What the job read, in the site's terms. Only a date a PDF's text layer
    gives, inside every PKW window of the person's candidacies, is "high": it
    settles without readers (Szymon, 2026-10-29). OCR cannot tell neat
    handwriting from type, so a date it reads is at most "medium"."""
    born, in_window = _in_pkw_windows(crop, people)
    confidence = None
    if born and crop.sort == "text_layer":
        confidence = "high" if in_window == "yes" else "medium"
    elif born and crop.sort == "ocr":
        confidence = "medium" if in_window == "yes" else "low"
    machine: dict[str, Any] = {
        "birthDate": crop.birth_date or None,
        "confidence": confidence,
        "method": METHODS.get(crop.sort),
        "inPkwWindow": in_window,
        "name": crop.name[:200] or None,
        "nameMatches": name_match,
    }
    return machine


def _int(value: object) -> int | None:
    try:
        return int(value)  # type: ignore[call-overload]
    except (TypeError, ValueError):
        return None


def _base(file: _File, keys: list[str], page: int, link_named: bool) -> dict[str, Any]:
    links = [link for link in file.links if link.key in keys] or file.links
    link = next((link for link in links if link.named), links[0])
    record: dict[str, Any] = {
        "sha256": file.sha256,
        "page": page,
        "url": link.url[:2000],
        "candidacies": keys[:MAX_CANDIDACIES_PER_EXTRACT],
        "linkNamed": link_named,
    }
    if HTTP_URL.match(link.page_url) and len(link.page_url) <= 2000:
        record["pageUrl"] = link.page_url
    label = " ".join((link.anchor or link.context).split())[:400]
    if label:
        record["label"] = label
    return record


def extract_records(
    store: BipDeclarationStore, on_site: set[str], people: dict[str, PersonRow]
) -> Iterator[Extract]:
    """Every extract the site should hold: a crop of a page, or a file that gave
    none, for the candidacies on the site it serves."""
    files: dict[str, _File] = {}
    for link in store.links():
        files.setdefault(link.sha256, _File(link.sha256, [], False)).links.append(link)
    for file in files.values():
        named = {
            _person(people[k])
            for k in {link.key for link in file.links if link.named}
            if k in people
        }
        file.council = len(named) != 1
    given_names = {name for row in people.values() for name in _given_names(row)}
    given_names.discard("maja")  # a stamp's "6 maja 2024" far oftener than Maja
    crops: dict[str, list[DeclarationCropRow]] = {}
    for crop in store.crops():
        crops.setdefault(crop.sha256, []).append(crop)
    for sha, cut in store.cuts().items():
        cut_file = files.get(sha)
        if cut_file is None:
            continue
        if cut.status == "cut":
            for crop in crops.get(sha, []):
                extract = _crop_extract(cut_file, crop, on_site, people, given_names)
                if extract:
                    yield extract
        elif not cut_file.council:
            extract = _failed_extract(cut_file, cut, on_site)
            if extract:
                yield extract


def extract_id(sha256: str, page: int) -> str:
    """The id the site keeps an extract under: the file and the 0-based page."""
    return f"{sha256}-p{page}"


def _crop_extract(
    file: _File,
    crop: DeclarationCropRow,
    on_site: set[str],
    people: dict[str, PersonRow],
    given_names: set[str],
) -> Extract | None:
    keys, link_named, name_match = _served(file, crop, people, given_names)
    keys = [k for k in keys if k in on_site]
    if not keys:
        return None
    record = _base(file, keys, crop.page, link_named)
    if crop.declaration_year:
        record["declarationYear"] = crop.declaration_year
    machine = _machine(crop, [people[k] for k in keys], name_match)
    if crop.sort == "blank":
        record.update(outcome="failed", reason="blank_field", machine=machine)
        return Extract(extract_id(file.sha256, crop.page), record, digest(record))
    if not crop.date_png_hash:
        record.update(outcome="failed", reason="no_date_line", machine=machine)
        return Extract(extract_id(file.sha256, crop.page), record, digest(record))
    settles = machine["confidence"] == "high" and len(crop.birth_date) == 10
    record.update(outcome="read" if settles else "crop", machine=machine)
    return Extract(
        extract_id(file.sha256, crop.page),
        record,
        digest(record, crop.date_png_hash, crop.name_png_hash),
        crop=(crop.sha256, crop.page),
    )


def _failed_extract(
    file: _File, cut: DeclarationCutRow, on_site: set[str]
) -> Extract | None:
    if not _by_first_name(file):
        return None  # no page whose name could say it is theirs
    keys = [
        k
        for k in dict.fromkeys(link.key for link in file.links if link.named)
        if k in on_site
    ]
    if not keys:
        return None
    record = _base(file, keys, 0, True)
    record.update(outcome="failed", reason=cut.status)
    return Extract(extract_id(file.sha256, 0), record, digest(record))


def due(records: Iterable[tuple[str, str]], sent: dict[str, SentRow]) -> set[str]:
    """The ids whose record is new, changed, or was skipped for want of
    something that may be there now."""
    wanted = set()
    for id_, record_digest in records:
        last = sent.get(id_)
        if (
            last is None
            or last.digest != record_digest
            or (last.result == "skipped" and last.reason in RETRIED_SKIPS)
        ):
            wanted.add(id_)
    return wanted


def batches(extracts: list[Extract]) -> Iterator[list[Extract]]:
    """Extracts in requests the site takes: 25 at most, 8 MB of pictures at most."""
    batch: list[Extract] = []
    size = 0
    for extract in extracts:
        if batch and (
            len(batch) >= MAX_EXTRACTS_PER_REQUEST
            or size + extract.image_bytes > MAX_REQUEST_IMAGE_BYTES
        ):
            yield batch
            batch, size = [], 0
        batch.append(extract)
        size += extract.image_bytes
    if batch:
        yield batch


class ListTooOld(RuntimeError):
    """The night's list does not say what the run was asked to filter by."""


class SiteError(RuntimeError):
    """The site refused a request: retrying the same one will not help."""

    def __init__(self, message: str, status: int | None = None) -> None:
        super().__init__(message)
        #: The HTTP status it answered with; None when no answer said why.
        self.status = status


class SiteUnavailable(RuntimeError):
    """The site did not answer, or not yet: a later run can try again."""

    def __init__(self, message: str, status: int | None = None) -> None:
        super().__init__(message)
        #: The HTTP status of the last answer; None when there was none.
        self.status = status


@dataclass
class Site:
    """The site's ingest, signed in as the run's token source says."""

    endpoint: str
    tokens: TokenSource
    session: Any = field(default_factory=requests.Session)
    sleep: Callable[[float], None] = time.sleep

    def post(
        self,
        path: str,
        body: dict[str, Any],
        *,
        backoff: tuple[float, ...] = BACKOFF_S,
    ) -> dict[str, Any]:
        """The site's answer. One it did not give is asked again after each
        of `backoff`'s waits, so a try more than there are waits."""
        refreshed = False
        for attempt in range(len(backoff) + 1):
            try:
                response = self.session.post(
                    f"{self.endpoint.rstrip('/')}{path}",
                    json=body,
                    headers={"Authorization": f"Bearer {self.tokens.token()}"},
                    timeout=300,
                )
            except (requests.ConnectionError, requests.Timeout) as exc:
                if attempt == len(backoff):
                    raise SiteUnavailable(f"{path}: {exc}") from exc
                self.sleep(backoff[attempt])
                continue
            if response.status_code == 401 and not refreshed:
                refreshed = True
                try:
                    self.tokens.refresh()
                except TokenError as exc:
                    raise SiteError(str(exc)) from exc
                continue
            if response.status_code == 429 or response.status_code >= 500:
                if attempt == len(backoff):
                    raise SiteUnavailable(
                        f"{path}: {response.status_code}", response.status_code
                    )
                self.sleep(backoff[attempt])
                continue
            if not response.ok:
                text = " ".join(response.text.split())[:500]
                raise SiteError(
                    f"{path}: {response.status_code} {text}", response.status_code
                )
            return dict(response.json())
        raise SiteUnavailable(f"{path}: no answer")


@dataclass
class UploadResult:
    candidacies: Counter[str] = field(default_factory=Counter)
    extracts: Counter[str] = field(default_factory=Counter)
    requests: int = 0
    sweep: dict[str, Any] | None = None


def _skips(result: dict[str, Any], part: str, key: str) -> dict[str, str]:
    skipped = (result.get(part) or {}).get("skipped") or []
    return {str(s.get(key)): str(s.get("reason") or "") for s in skipped}


def _sent_rows(
    kind: str, ids_digests: list[tuple[str, str]], skipped: dict[str, str]
) -> list[SentRow]:
    return [
        SentRow(
            kind,
            id_,
            record_digest,
            "skipped" if id_ in skipped else "stored",
            skipped.get(id_, ""),
        )
        for id_, record_digest in ids_digests
    ]


def plan(
    store: BipDeclarationStore,
    *,
    priorities: set[int] | None = None,
    sample: int | None = None,
    public_post: bool = False,
) -> tuple[list[tuple[dict[str, Any], str]], list[Extract]]:
    """What a run would send: the candidacies and extracts new or changed since
    the last, each candidacy with its digest.

    `priorities` keeps the candidacies the night's list ranks so
    (`BipPersonOfInterest.priority`: 0 a draft page without a birth date, 1 a
    draft with one, 3 a published page) and the extracts that serve them.
    `sample` makes a test run of it: that many crops not sent yet, by their ids
    so that a dry run picks the same ones, and only the candidacies they serve.
    `public_post` keeps the candidacies with a public post on their page
    (`BipPersonOfInterest.public_post`), and raises `ListTooOld` on a list that
    does not say.
    """
    # Every candidacy, kept or not: a file's links tell a council's file from
    # one person's by everybody they name.
    people = {p.key: p for p in store.candidacies()}
    if public_post and all(
        p.person.get("public_post") is None for p in people.values()
    ):
        raise ListTooOld(
            "the night's list says nobody's public_post: it was built before the "
            "field existed; the next night's list will"
        )
    roots = store.unit_roots()
    candidacies = []
    for person in people.values():
        if priorities is not None and person.priority not in priorities:
            continue
        if public_post and person.person.get("public_post") is not True:
            continue
        record = candidacy_record(person, roots.get(person.unit, []))
        if record is not None:
            candidacies.append((record, digest(record)))
    on_site = {record["key"] for record, _ in candidacies}
    extracts = list(extract_records(store, on_site, people))
    wanted_extracts = due(((e.id, e.digest) for e in extracts), store.sent("extract"))
    sent = store.sent("candidacy")
    wanted = due(((r["key"], d) for r, d in candidacies), sent)
    if sample is not None:
        crops = [e for e in extracts if e.crop and e.id in wanted_extracts]
        extracts = sorted(crops, key=lambda e: e.id)[:sample]
        served = {key for e in extracts for key in e.record["candidacies"]}
        # One the site holds waits for a whole run, which takes all its crops.
        wanted = (wanted - sent.keys()) & served
    else:
        # A candidacy sent again may have a page more, which its crops are not
        # on: the site compares a settled crop with such a page only once the
        # crop comes again.
        again = wanted & sent.keys()
        along = [e for e in extracts if again.intersection(e.record["candidacies"])]
        ids = {e.id for e in along}
        extracts = along + [
            e for e in extracts if e.id in wanted_extracts and e.id not in ids
        ]
    return [(r, d) for r, d in candidacies if r["key"] in wanted], extracts


def _with_images(store: BipDeclarationStore, extracts: list[Extract]) -> list[Extract]:
    """The extracts' pictures, base64 as the site takes them."""
    images = store.crop_images([e.crop for e in extracts if e.crop])
    for extract in extracts:
        if extract.crop is None:
            continue
        date_png, name_png = images.get(extract.crop, (b"", b""))
        extract.record["images"] = {
            "date": base64.b64encode(date_png).decode("ascii"),
            "name": base64.b64encode(name_png).decode("ascii") if name_png else None,
        }
        extract.image_bytes = len(date_png) + len(name_png)
    return extracts


def upload(
    store: BipDeclarationStore,
    site: Site,
    *,
    tag: str,
    run_id: str,
    max_requests: int | None = None,
    priorities: set[int] | None = None,
    sample: int | None = None,
    public_post: bool = False,
    log: Callable[[str], None] = print,
) -> UploadResult:
    """Send what is new or changed: the candidacies first, as an extract names
    candidacies the site must already hold, then the extracts, a batch at a time,
    each batch's answer kept as it comes. `priorities`, `sample` and
    `public_post` as in `plan`."""
    candidacies, extracts = plan(
        store, priorities=priorities, sample=sample, public_post=public_post
    )
    result = UploadResult()
    log(f"to send: {len(candidacies)} candidacies, {len(extracts)} extracts")
    # Due until they have gone: a run stopped in between leaves the next one
    # nothing else that says a candidacy's crops were to go along with it.
    sent = store.sent("extract")
    store.record_sent(
        [replace(sent[e.id], digest="") for e in extracts if e.id in sent], run_id
    )
    for start in range(0, len(candidacies), MAX_CANDIDACIES_PER_REQUEST):
        if max_requests is not None and result.requests >= max_requests:
            return result
        chunk = candidacies[start : start + MAX_CANDIDACIES_PER_REQUEST]
        answer = site.post(
            INGEST, {"tag": tag, "runId": run_id, "candidacies": [r for r, _ in chunk]}
        )
        result.requests += 1
        skipped = _skips(answer, "candidacies", "key")
        rows = _sent_rows("candidacy", [(r["key"], d) for r, d in chunk], skipped)
        store.record_sent(rows, run_id)
        result.candidacies.update(row.reason or row.result for row in rows)
    # Pictures are loaded a slice at a time: all of them are a few hundred MB.
    for start in range(0, len(extracts), 100):
        for batch in batches(_with_images(store, extracts[start : start + 100])):
            if max_requests is not None and result.requests >= max_requests:
                return result
            answer = site.post(
                INGEST,
                {"tag": tag, "runId": run_id, "extracts": [e.record for e in batch]},
            )
            result.requests += 1
            skipped = _skips(answer, "extracts", "id")
            rows = _sent_rows("extract", [(e.id, e.digest) for e in batch], skipped)
            store.record_sent(rows, run_id)
            result.extracts.update(row.reason or row.result for row in rows)
            for extract in batch:
                extract.record.pop("images", None)
            log(f"sent {result.requests}: {dict(result.extracts)}")
    if result.requests:
        result.sweep = site.post(SWEEP, {})
    return result


#: Sweeps one `sweep` run makes at most. A sweep takes up 25 pages at most
#: (`DRAIN_BATCH` in frontend/server/utils/declarationPublish.ts), and a page
#: held gives its slot back, so the day's 200 takes 8 sweeps or more; 16 has
#: room for half of them held.
MAX_SWEEPS = 16


@dataclass
class SweepRun:
    """What the sweeps of one run did, added up, and why they stopped:
    `cap` (the day's limit is used), `empty` (a sweep took up nobody),
    `max_sweeps`, or the site's reason for skipping the pass (`night`,
    `import`, `off`)."""

    sweeps: int = 0
    checked: int = 0
    changed: int = 0
    published: list[str] = field(default_factory=list)
    restored: list[str] = field(default_factory=list)
    held: Counter[str] = field(default_factory=Counter)
    confirmed: int = 0
    failed: int = 0
    stopped: str = "max_sweeps"


def sweep(
    site: Site, *, max_sweeps: int = MAX_SWEEPS, log: Callable[[str], None] = print
) -> SweepRun:
    """Call `/api/declarations/sweep` until it stops publishing, sending
    nothing. Each page a sweep publishes takes a slot of the day's limit, as
    after an upload, so this never goes past the limit; only an admin's
    „Opublikuj z kolejki” does."""
    run = SweepRun()
    for _ in range(max_sweeps):
        answer = site.post(SWEEP, {})
        run.sweeps += 1
        drain = answer.get("drain") or {}
        reverted = answer.get("reverted") or {}
        published = list(drain.get("published") or [])
        held = [*(drain.get("held") or []), *(reverted.get("held") or [])]
        confirmed = len(drain.get("confirmed") or [])
        failed = len(drain.get("failed") or [])
        run.checked += int(answer.get("checked") or 0)
        run.changed += int(answer.get("changed") or 0)
        run.published += published
        run.restored += list(reverted.get("restored") or [])
        run.held.update(str(h.get("reason") or "") for h in held)
        run.confirmed += confirmed
        run.failed += failed
        log(
            f"sweep {run.sweeps}: published {len(published)}, held {len(held)}, "
            f"already public {confirmed}, failed {failed}"
        )
        if drain.get("capReached"):
            run.stopped = "cap"
            break
        if drain.get("skipped"):
            run.stopped = str(drain["skipped"])
            break
        if not (published or drain.get("held") or confirmed or failed):
            run.stopped = "empty"
            break
    return run
