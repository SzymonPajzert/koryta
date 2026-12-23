"""
This module contains pipelines for downloading and processing data from
Firestore, specifically focusing on 'nodes' and 'edges' collections
to extract and structure information about people and articles.

It defines two main pipelines:
- `process_people`: Extracts `Person` entities from Firestore's 'nodes' collection.
- `process_articles`: Extracts `Article` entities and identifies mentioned people
  within them by processing 'edges' data from Firestore.
"""

import dataclasses
import math
import typing
from datetime import datetime
from zoneinfo import ZoneInfo

import pandas as pd
from leveldb_export import parse_leveldb_documents  # type: ignore
from memoized_property import memoized_property  # type:ignore
from tqdm import tqdm

from entities.company import KorytaCompany
from entities.person import Koryta as Person
from entities.person import PageNote, PersonFact, PersonVote, is_pipeline_uid
from scrapers.koryta.snapshot import hand_export_lacks, is_exported, latest_export
from scrapers.stores import (
    SITE_EXPORT_PREFIX,
    CloudStorage,
    Context,
    Pipeline,
    export_prefix,
    reads_hand_export,
)
from scrapers.stores.file import DataRef, DownloadableFile

CURRENT_DATE = datetime.now().strftime("%Y-%m-%d")

#: How far back `latest_on_or_before` walks when the day it was asked for has
#: no export. The site dumps at least daily, so a gap wider than this means the
#: export job itself has stopped, and quietly scoring against a fortnight-old
#: snapshot of the site is worse than saying so.
MAX_EXPORT_LOOKBACK_DAYS = 14


KORYTA_DUMP = CloudStorage(
    prefix=SITE_EXPORT_PREFIX, max_namespaces=["date"], binary=True
)

#: The day an export belongs to besides its UTC one: the pipelines name their
#: frames by the local day, Warsaw's where they run.
WARSAW = ZoneInfo("Europe/Warsaw")


def export_timestamp(blob_ref: DownloadableFile) -> str | None:
    """The `date=` namespace on a blob path, which is a full ISO timestamp.

    Read off `url` rather than `filename`, because `filename` is the blob name
    with every `/` turned into a `.` and the namespace is no longer a path
    segment there.
    """
    for field in blob_ref.url.split("/"):
        if field.startswith("date="):
            return field.split("=", 1)[1]
    return None


class FirestoreCollection(Pipeline):
    """
    Base class for Firestore collection pipelines.
    """

    collection_name: str
    type_name: str | None = None
    date: str | None = None
    #: The folder of the bucket the exports are in: the site's, or a hand
    #: export's for `from_hand_export`.
    prefix: str = SITE_EXPORT_PREFIX

    def __init__(
        self,
        collection_name: str,
        type_name: str | None = None,
        date: str | None = None,
        prefix: str = SITE_EXPORT_PREFIX,
    ) -> None:
        super().__init__()
        self.collection_name = collection_name
        self.type_name = type_name
        self.date = date
        self.prefix = prefix

    @property
    def pipeline_name(self) -> str:
        base = f"FirestoreCollection_{self.collection_name}"
        if self.type_name:
            base += f"_{self.type_name}"
        return base

    @memoized_property
    def filename(self) -> str:
        base = f"firestore_{self.collection_name}"
        if self.type_name:
            base += f"_{self.type_name}"
        if self.date:
            base += f"_{self.date}"
        return base

    @classmethod
    def latest_on_or_before(
        cls,
        ctx: Context,
        collection_name: str,
        type_name: str | None = None,
        date: str | None = None,
        max_lookback_days: int = MAX_EXPORT_LOOKBACK_DAYS,
    ) -> tuple[pd.DataFrame, str]:
        """The newest export on or before `date`, and the date it came from.

        The site dumps once or twice a day, so a pipeline that asks for today
        before that day's dump has landed finds nothing. Walking back a day at
        a time is what `KorytaPeople` has always done; it lives here so that
        every collection gets it rather than only the ones that spelled the
        loop out. `KorytaVotes` did not, and an unlucky run therefore read zero
        votes and said nothing - which reaches the scoring models as "no human
        has ever voted on anybody", seeding them on published pages alone.

        An empty result is read as "no export that day" rather than "the
        collection is empty", which is the same assumption the loop has always
        made and is safe for the collections here: a site with no people, no
        places or no votes at all is not a state worth optimising for.

        Bounded rather than `while True`: with no exports reachable at all - an
        empty bucket, or credentials that can see none of it - an unbounded
        walk lists the bucket once per simulated day forever instead of saying
        what is wrong.

        A run that names a hand export (``KORYTA_EXPORT_PREFIX``) reads that
        one instead (`from_hand_export`).
        """
        asked_for = date or CURRENT_DATE
        if reads_hand_export():
            return cls.from_hand_export(ctx, collection_name, type_name, asked_for)
        date_read = asked_for
        for _ in range(max_lookback_days + 1):
            print(f"Reading {collection_name} for {date_read}")
            df = cls(collection_name, type_name, date_read).process(ctx)
            if len(df) > 0:
                return df, date_read

            print(
                f"Found no {collection_name} for date {date_read}. "
                "Going one day earlier"
            )
            date_read = (
                datetime.strptime(date_read, "%Y-%m-%d") - pd.Timedelta(days=1)
            ).strftime("%Y-%m-%d")

        raise FileNotFoundError(
            f"No {collection_name} export in the {max_lookback_days} days up to "
            f"{asked_for}. The nightly Firestore dump to "
            f"gs://koryta-pl-crawled/hostname=koryta.pl/ has probably stopped."
        )

    @classmethod
    def from_hand_export(
        cls,
        ctx: Context,
        collection_name: str,
        type_name: str | None,
        date: str,
    ) -> tuple[pd.DataFrame, str]:
        """`collection_name` as the newest finished hand export holds it.

        That export alone, and only on its own day: it holds the few
        collections it was asked for, so an older one - or the site's -
        standing in for one it lacks would mix two moments of the site, and an
        old one read under today's name would reach every run that reads
        today's frame.
        """
        stamp = latest_export(ctx)
        taken = datetime.fromisoformat(stamp.replace("Z", "+00:00"))
        if date not in (stamp[:10], taken.astimezone(WARSAW).date().isoformat()):
            raise FileNotFoundError(
                f"The newest hand export under {export_prefix()}/ was taken at "
                f"{stamp}, not on {date}: take a new one "
                "(data/nightly/hand-export.sh), or read the site's export "
                "without KORYTA_EXPORT_PREFIX"
            )
        if not is_exported(ctx, stamp, collection_name):
            raise FileNotFoundError(hand_export_lacks(stamp, collection_name))
        print(f"Reading {collection_name} from the hand export of {stamp}")
        hand = cls(collection_name, type_name, stamp, prefix=export_prefix())
        return hand.process(ctx), date

    def wanted_blobs(self, blobs: typing.Iterable[DataRef]) -> list[DownloadableFile]:
        """This collection's blobs, from one export rather than a day's worth.

        `self.date` names a day, but the `date=` namespace on a blob holds a
        full timestamp - `date=2026-08-07T18:16:39.344Z` - so matching the day
        as a substring selects every export made that day and reads each
        document once per export. 2026-08-07 has two, and returned 12230 person
        nodes for a site with 6115 people; the same doubling reaches
        `KorytaVotes` as every human vote counted twice, which is somebody's
        opinion weighed double in `PeopleScoreModel.human_votes`.

        The newest export of the day wins, because a later dump supersedes the
        earlier one rather than adding to it. With no date set the caller wants
        everything it can see - `KorytaDiffer` compares one export against
        another - so nothing is dropped there.
        """
        selected = []
        for blob in blobs:
            assert isinstance(blob, DownloadableFile)
            if (
                # Only outputs hold exported documents.
                "output" in blob.filename
                and self.collection_name in blob.filename
                and (not self.date or f"date={self.date}" in blob.filename)
            ):
                selected.append(blob)

        if not self.date:
            return selected

        stamps = {
            stamp for blob in selected if (stamp := export_timestamp(blob)) is not None
        }
        if len(stamps) <= 1:
            return selected

        newest = max(stamps)
        print(
            f"{len(stamps)} exports on {self.date}; reading {newest} and "
            f"ignoring the {len(stamps) - 1} earlier"
        )
        return [blob for blob in selected if export_timestamp(blob) == newest]

    def process(self, ctx: Context):
        """
        List the objects from the specified Firestore collection and output entities.
        """
        output = []
        # Every export sits under its own `date=<timestamp>/`, so naming the day
        # in the prefix lists that day's exports and nothing else. Listing the
        # whole host meant every export ever taken - ~290 of them at ~500
        # objects each - to keep one day's worth in `wanted_blobs`, and it took
        # a quarter of an hour per collection read, per day
        # `latest_on_or_before` walks back. Without a date the caller wants
        # every export, so there the whole host is still listed.
        prefix = self.prefix
        if self.date:
            prefix += f"/date={self.date}"
        blobs = ctx.io.list_files(CloudStorage(prefix=prefix, binary=True))
        for blob_ref in tqdm(self.wanted_blobs(blobs)):
            date = export_timestamp(blob_ref)
            content = ctx.io.read_data(blob_ref).read_file()

            for data in parse_leveldb_documents(content):
                key_info = data.get("_key", {})
                # Try to get ID from standard fields or _key metadata
                document_id = str(data.get("id", "") or key_info.get("name", ""))
                if not document_id and "_key" in data:
                    document_id = str(data["_key"].get("name", ""))

                del data["_key"]
                if self.type_name and data.get("type") != self.type_name:
                    continue
                data["id"] = document_id
                data["date"] = date
                output.append(data)

        print(f"Finished processing collection: {self.collection_name}.")
        return pd.DataFrame.from_records(output)


def _teryt_from_edges(data: dict) -> tuple[list[str], list[str]]:
    """Extract woj/powiat TERYT codes from a person's edge targets.

    A person's ``stats.edges.all.targetNodeIds`` links them to ``teryt*``
    nodes whose suffix is the TERYT code: 2 digits = województwo, 4 =
    powiat, 7 = gmina (woj is the first 2 digits, powiat the first 4). The
    codes are collected across all edges, deduplicated, and split into the
    same ``teryt_wojewodztwo``/``teryt_powiat`` shape people_merged uses.
    """
    woj: set[str] = set()
    powiat: set[str] = set()
    for node_id in (
        data.get("stats", {}).get("edges", {}).get("all", {}).get("targetNodeIds", [])
        or []
    ):
        suffix = str(node_id)
        if not suffix.startswith("teryt"):
            continue
        code = suffix[len("teryt") :]
        if len(code) == 2:
            woj.add(code)
        elif len(code) == 4:
            powiat.add(code)
            woj.add(code[:2])
        elif len(code) == 7:
            powiat.add(code[:4])
            woj.add(code[:2])
    return sorted(woj), sorted(powiat)


def _missing(value: object) -> bool:
    """Whether a field is absent - None, or the float NaN pandas leaves behind.

    An optional field is absent for some document types and a float NaN rather
    than None once the export has been through a DataFrame, and NaN is truthy.
    `math.isnan` needs the guard because it raises on anything non-float.
    """
    return value is None or (isinstance(value, float) and math.isnan(value))


def _merged_into(data: dict) -> str | None:
    """The id a merged-away person node points at, or None when it is a person.

    A merge sets `merged_into` on the duplicate alongside `deleted`, so a node
    carrying it is a tombstone - its url still resolves for readers, but it is
    no longer a person and nothing may be joined to it. Absent on exports from
    before the site started merging, and a float NaN once a frame has been
    through pandas, which is truthy and must not become the string "nan".
    """
    value = data.get("merged_into")
    if _missing(value):
        return None
    text = str(value).strip()
    return text or None


def _deleted(data: dict) -> bool:
    """Whether a node is removed, by an approved removal or by a merge.

    Absent on every node nobody removed, which is a float NaN once a frame has
    been through pandas, and NaN is truthy.
    """
    value = data.get("deleted")
    return not _missing(value) and bool(value)


def _birth_date(data: dict) -> str | None:
    """The birth date a person page stores, or None for none.

    106 pages of the 2026-10-10 export store "" - the edit form's empty field -
    which is no date, and an export from before the field existed has none at
    all, NaN once it has been through a frame.
    """
    value = data.get("birthDate")
    if _missing(value):
        return None
    text = str(value).strip()
    return text or None


def model_scores(page: dict) -> dict[str, int]:
    """Each scoring model's score on a page of an export, by the model's uid."""
    stats = page.get("stats")
    votes = stats.get("votes") if isinstance(stats, dict) else None
    models = votes.get("models") if isinstance(votes, dict) else None
    return {str(uid): int(score) for uid, score in (models or {}).items()}


def scores_on_pages(people: pd.DataFrame, model: str) -> dict[str, int]:
    """Node id -> the score `model` has on the page, over `KorytaPeople`.

    Removed and merged pages included: a score left on one is taken off like
    any other the model no longer gives.
    """
    if "model_scores" not in people:
        # Read as no scores at all, every one would go up again and none would
        # come off.
        raise ValueError(
            "KorytaPeople on disk was built before it kept the models' scores: "
            "rebuild it with --refresh KorytaPeople"
        )
    return {
        str(page): scores[model]
        for page, scores in zip(people["id"], people["model_scores"])
        if model in scores
    }


class KorytaPeople(Pipeline[Person]):
    date: str

    def __init__(self, date: str | None = None) -> None:
        super().__init__()
        self.date = date or CURRENT_DATE

    @memoized_property
    def filename(self) -> str:
        if self.date:
            return f"person_koryta_{self.date}"
        return "person_koryta"

    def process(self, ctx: Context):
        """
        Pipeline to process and output `Person` entities.
        """
        df, _ = FirestoreCollection.latest_on_or_before(
            ctx, "nodes", "person", self.date
        )

        outputs = []
        for data in tqdm(df.to_dict(orient="records")):
            votes_interesting = (
                data.get("stats", {}).get("votes", {}).get("interesting", None)
            )
            teryt_wojewodztwo, teryt_powiat = _teryt_from_edges(data)
            outputs.append(
                Person(
                    full_name=data.get("name", ""),
                    parties=data.get("parties", []),
                    id=data["id"],
                    data={},  # data,
                    is_public=data.get("stats", {}).get("isApproved", False),
                    votes_interesting=votes_interesting,
                    rejestrIo=data.get("rejestrIo"),
                    teryt_wojewodztwo=teryt_wojewodztwo,
                    teryt_powiat=teryt_powiat,
                    merged_into=_merged_into(data),
                    birth_date=_birth_date(data),
                    deleted=_deleted(data),
                    model_scores=model_scores(data),
                )
            )

        print("Finished processing people.")
        return pd.DataFrame.from_records([dataclasses.asdict(o) for o in outputs])


def was_public(page: dict) -> bool:
    """Whether a person page was public in an export, by the rule of its day.

    The site's rule is `pageIsPublic` in frontend/shared/model.ts: a removed
    page is hidden, and `published` says the rest. `published` exists since
    2026-07-22; before it a page was public once a revision of it had been
    approved, and `revision_id` is what the field was backfilled from on
    2026-08-08. Not `stats.isApproved`, the site's copy of the answer that
    `KorytaPeople` keeps: no export before June 2026 carries it, and the 884
    pages public on 2026-04-01 all lack it.
    """
    if _deleted(page):
        return False
    published = page.get("published")
    if not _missing(published):
        return bool(published)
    revision = page.get("revision_id")
    return not _missing(revision) and bool(revision)


class KorytaPublished(Pipeline):
    """The ids of the person pages that were public in the export of `date`.

    For a day gone by, which `KorytaPeople` cannot answer (`was_public`).
    Today's export grows through the day, but a past day's never changes, so
    nor does this once it has run: `ScrapeRejestrIO` reads it for one day,
    `PUBLISHED_SINCE`, from disk or the shared cache after the first run.
    """

    dtype = {"id": str}
    date: str

    def __init__(self, date: str | None = None) -> None:
        super().__init__()
        self.date = date or CURRENT_DATE

    @memoized_property
    def filename(self) -> str:
        return f"koryta_published_{self.date}"

    def process(self, ctx: Context):
        df, date_read = FirestoreCollection.latest_on_or_before(
            ctx, "nodes", "person", self.date
        )
        ids = sorted(
            str(page["id"]) for page in df.to_dict(orient="records") if was_public(page)
        )
        print(f"Person pages public in the {date_read} export: {len(ids)} of {len(df)}")
        return pd.DataFrame({"id": ids}, columns=["id"])


#: How a removal that says nothing about whose a candidacy is starts: the same
#: run stored twice, a page merge folding a copy into the one it repeated, the
#: half-surname tier taking its own match back. Any other removal says the
#: candidacy is somebody else's.
NOT_A_VERDICT = ("duplikat", "scalenie stron", "wycofane automatycznie")


def is_verdict(reason: object) -> bool:
    """Whether a candidacy's removal says it is not the person's: a reason that
    is none of `NOT_A_VERDICT`. One with no reason says nothing."""
    if _missing(reason):
        return False
    text = str(reason).strip().lower()
    return bool(text) and not text.startswith(NOT_A_VERDICT)


def _election_kind(position: object) -> str | None:
    """Which election a stored office was in, as `electionKind` in
    frontend/shared/electionDays.ts names it; None for a candidacy stored
    without one, which could be either election of its year."""
    if _missing(position) or not str(position).strip():
        return None
    office = str(position).strip()
    if office in ("Sejm", "Senat"):
        return "parliament"
    if office == "Parlament Europejski":
        return "european"
    return "local"


REMOVED_COLUMNS = ["koryta_id", "teryt", "year", "kind", "reason"]


def removed_candidacies(edges: pd.DataFrame) -> pd.DataFrame:
    """The candidacies taken off a person's page as somebody else's, one row
    each: the page, the TERYT code of the region it was filed under, its year
    and the kind of its election.

    What `PeopleMerged` takes a PKW record off the person by (decision on
    2026-11-22): a reviewer's removal, or the declarations automation's of a
    namesake's run (reason „Imiennik. ...”), but not a duplicate's or a page
    merge's (`is_verdict`)."""
    rows = []
    for edge in edges.to_dict(orient="records"):
        deleted = edge.get("deleted")
        if edge.get("type") != "election" or _missing(deleted) or not deleted:
            continue
        if not is_verdict(edge.get("delete_reason")):
            continue
        target = str(edge.get("target") or "")
        start = edge.get("start_date")
        if not target.startswith("teryt") or _missing(start) or not str(start):
            continue
        rows.append(
            {
                "koryta_id": str(edge.get("source")),
                "teryt": target[len("teryt") :],
                "year": str(start)[:4],
                "kind": _election_kind(edge.get("position")),
                "reason": str(edge.get("delete_reason")).strip(),
            }
        )
    return pd.DataFrame(rows, columns=REMOVED_COLUMNS, dtype=object)


class KorytaRemovedCandidacies(Pipeline):
    """`removed_candidacies` of the export of `date`.

    Named after the day, as `KorytaPeople` is, and rebuilt with it by every
    people run (`DEFAULT_REFRESH` in jobs/people_import), so that a removal
    reaches the merge the night after it is made."""

    dtype = {name: str for name in REMOVED_COLUMNS}
    date: str

    def __init__(self, date: str | None = None) -> None:
        super().__init__()
        self.date = date or CURRENT_DATE

    @memoized_property
    def filename(self) -> str:
        return f"removed_candidacies_{self.date}"

    def process(self, ctx: Context):
        df, date_read = FirestoreCollection.latest_on_or_before(
            ctx, "edges", "election", self.date
        )
        removed = removed_candidacies(df)
        print(
            f"Candidacies removed as somebody else's in the {date_read} export: "
            f"{len(removed)} of {len(df)}"
        )
        return removed


class KorytaCompanies(Pipeline[KorytaCompany]):
    """Lists companies (place nodes) already submitted to koryta.pl.

    Mirrors `KorytaPeople`: it reads the latest Firestore export and yields the
    companies present on the site, so a migration can re-submit only companies
    that already exist rather than creating new ones.
    """

    date: str

    def __init__(self, date: str | None = None) -> None:
        super().__init__()
        self.date = date or CURRENT_DATE

    @memoized_property
    def filename(self) -> str:
        if self.date:
            return f"company_koryta_{self.date}"
        return "company_koryta"

    def process(self, ctx: Context):
        df, _ = FirestoreCollection.latest_on_or_before(
            ctx, "nodes", "place", self.date
        )

        outputs = []
        for data in tqdm(df.to_dict(orient="records")):
            krs = data.get("krsNumber")
            if not krs or pd.isna(krs):
                # Some place nodes (e.g. associations) have no KRS number.
                continue
            outputs.append(
                KorytaCompany(
                    id=data["id"],
                    krs=str(krs),
                    is_approved=bool(data.get("revision_id")),
                )
            )

        print("Finished processing companies.")
        return pd.DataFrame.from_records([dataclasses.asdict(o) for o in outputs])


#: What a node has to carry for `analysis.payloads.site` to answer the four
#: lookups the person ingest makes - a person by name, a company by KRS, a
#: region by TERYT, an article by URL - and to tell whether a person node would
#: learn anything. Everything else an export holds (the search chunks, the
#: stats, the `meta` of an article) is dropped: it is most of the bytes and
#: none of the answer.
NODE_FIELDS = [
    "id",
    "type",
    "name",
    "parties",
    # Says a person stated `parties` ("manual") or that they come with the
    # approved candidacies ("candidacies"), and `updatedPerson` then leaves them
    # alone: read for those two values, never compared, on the same terms as the
    # two company markers below.
    "partiesSource",
    # What `main_party_of` reads to tell whether a payload's main party would
    # be stored (`mainPartyToLearn`).
    "mainParty",
    "connectedParties",
    "content",
    "wikipedia",
    # As `partiesSource`, for the Wikipedia link of a person or a company.
    "wikipediaSource",
    "rejestrIo",
    # Filled in once and never rewritten (`updatedPerson`), so a payload
    # carrying one teaches the node nothing when it has a date already. Left
    # out, every page with a date read as a node the payload would change -
    # which is all the 33 `unchanged` answers of the 2026-10-08 night were -
    # and 1,111 of that night's 10,301 planned had nothing else to send.
    "birthDate",
    "krsNumber",
    "sourceURL",
    "teryt",
    # What a company payload can write, on the terms `company.post.ts` sets.
    # The `...Source` markers are not compared with anything: they say a
    # person has answered, and the ingest then declines to write the field they
    # answered, so a payload disagreeing with a manual answer is not a change.
    "nameSource",
    "activity",
    "categories",
    "categoriesSource",
    "isPublic",
    "isPublicSource",
    "paidSeats",
    "paidSeatsReason",
    "paidSeatsSource",
    "supervisoryBody",
    "supervisoryOrgan",
    "legalForm",
    # Only ever read for whether it is there at all. A live page with no
    # approved revision to point at is written even where it already says the
    # right thing, so a payload for one is never dropped - see
    # `revisionChangesNothing` in `frontend/server/utils/revisions.ts`.
    "revision_id",
    # What makes a page live: `pageIsPublic` in `frontend/shared/model.ts`.
    "published",
    # And, with `merged_into`, what the lookup by KRS number steps over
    # (`is_retired` in `analysis.payloads.site`).
    "deleted",
    # The page a duplicate was merged into. A tombstone keeps its name and
    # birth date, so the ingest's name-and-date lookup follows it to the page
    # it stands for rather than counting the two as two people.
    "merged_into",
]

#: The node columns that are not strings. `parties`, `connectedParties`,
#: `activity` and `categories` are lists and `isPublic` a boolean, and pinning
#: any of them to `str` on the way back off disk turns them into `"['PiS']"`
#: and `"True"`.
NODE_LIST_FIELDS = frozenset(
    {"parties", "connectedParties", "activity", "categories", "isPublic"}
)

#: The other node columns that are booleans. Unpinned they come back as 1.0,
#: 0.0 and NaN, as the edges' do.
NODE_BOOLEAN_FIELDS = frozenset({"paidSeats", "published", "deleted"})

#: What an edge has to carry to be compared with one the pipeline is about to
#: send: the pair and type it is looked up by, and every discriminator and
#: annotation any edge type declares in `frontend/server/utils/edges.ts`.
EDGE_FIELDS = [
    "id",
    "type",
    "source",
    "target",
    "name",
    "content",
    "start_date",
    "end_date",
    "position",
    "party",
    "committee",
    "term",
    # What a candidacy restates (`restated`): PKW's words on the candidate's
    # party and on who backed them, with the parties read off each.
    "party_member",
    "member_parties",
    "supported_by",
    "backing_parties",
    # A candidacy's annotation: whether it took the seat. Left out, every win
    # already stored read as one the payload would add.
    "elected",
    # A candidacy's annotations too: why the mandate ended (`end_date` above
    # says when), and the day a seat was taken over from the list.
    "end_reason",
    "seat_from",
    # An owner's stake, in per cent, which the company step sends when it
    # differs.
    "share",
    # Read only by the seat check: a seat somebody has removed is not a
    # competing claim, so the ingest writes the correct one over it. Every
    # other lookup counts a removed edge as present, the way `findEdge` does.
    "deleted",
]

#: The edge columns that are booleans rather than strings, the ones that are
#: numbers and the ones that are lists.
EDGE_BOOLEAN_FIELDS = frozenset({"deleted", "elected"})
EDGE_NUMBER_FIELDS = frozenset({"share"})
EDGE_LIST_FIELDS = frozenset({"member_parties", "backing_parties"})


class KorytaExport(Pipeline):
    """One collection of the latest export, narrowed to the fields we compare.

    `KorytaPeople` reads the same dumps but keeps only what scoring needs. This
    keeps what *ingest* needs, which is a different set and includes the edges:
    telling an upload that would change something from one that would not means
    replaying the ingest's own matching, and that is all edges.
    """

    collection_name: str
    fields: list[str]
    date: str

    def __init__(self, date: str | None = None) -> None:
        super().__init__()
        self.date = date or CURRENT_DATE

    @memoized_property
    def filename(self) -> str:
        return f"koryta_{self.collection_name}_{self.date}"

    def process(self, ctx: Context):
        df, date_read = FirestoreCollection.latest_on_or_before(
            ctx, self.collection_name, None, self.date
        )
        print(f"Read {len(df)} {self.collection_name} from the {date_read} export")
        # A column no document of the export fills is still one the comparison
        # asks about, so it has to exist and be empty rather than be missing.
        return df.reindex(columns=self.fields)


class KorytaNodes(KorytaExport):
    """Every node on koryta.pl: the people, companies, regions and articles.

    Every field here is looked up by its exact stored value, and a column of
    digits is what `read_json` most likes to guess wrong: a KRS comes back as
    349305.0 and a wojewodztwo's TERYT as 2.0, neither of which any payload
    would ever match. `parties` is the one column that is not a string.
    """

    collection_name = "nodes"
    fields = NODE_FIELDS
    dtype = {
        name: str
        for name in NODE_FIELDS
        if name not in NODE_LIST_FIELDS | NODE_BOOLEAN_FIELDS
    }


class KorytaEdges(KorytaExport):
    """Every edge on koryta.pl: who worked where, who stood where, who is named."""

    collection_name = "edges"
    #: `deleted` and `elected` are booleans; pinning them to `str` on the way
    #: back off disk would make every edge's flags the truthy string "False".
    #: Unpinned they come back as 1.0, 0.0 and NaN (`site.FLAG_FIELDS`).
    dtype = {
        name: str
        for name in EDGE_FIELDS
        if name not in EDGE_BOOLEAN_FIELDS | EDGE_NUMBER_FIELDS | EDGE_LIST_FIELDS
    }
    fields = EDGE_FIELDS


class KorytaVotes(Pipeline[PersonVote]):
    date: str | None = None

    def __init__(self, date: str | None = None) -> None:
        # TODO this should be argument, passed as a flag or constructor argument
        super().__init__()
        self.date = date or CURRENT_DATE

    @memoized_property
    def filename(self) -> str:
        if self.date:
            return f"person_votes_{self.date}"
        return "person_votes"

    def process(self, ctx: Context):
        """
        Pipeline to process and output `PersonVote` entities.
        """
        df, _ = FirestoreCollection.latest_on_or_before(ctx, "votes", date=self.date)

        outputs = []
        for data in tqdm(df.to_dict(orient="records")):
            if is_pipeline_uid(data["userUid"]):
                # A model's document, from when the scores were votes too.
                continue
            category_votes = data.get("categoryVotes", {})
            if isinstance(category_votes, float):
                # The vote is not matching the format
                continue
            # A vote on an extracted fact carries `extractionId` and no
            # `nodeId`, which pandas turns into a NaN rather than a blank. NaN
            # is truthy and equals nothing, so testing it the obvious two ways
            # lets it through, and `str(nan)` then reaches the consumers as a
            # person id of "nan" that no person has.
            person_koryta_id = data.get("nodeId")
            if pd.isna(person_koryta_id) or not str(person_koryta_id).strip():
                continue
            outputs.append(
                PersonVote(
                    person_koryta_id=str(person_koryta_id),
                    interesting=category_votes.get("interesting", None),
                )
            )

        return pd.DataFrame.from_records([dataclasses.asdict(o) for o in outputs])


#: What `KorytaNotes` keeps of a note entry, which is not what it says.
NOTE_FIELDS = [field.name for field in dataclasses.fields(PageNote)]


class KorytaNotes(Pipeline[PageNote]):
    """The notes readers left on the site's pages, an entry a row.

    Kept for which pages somebody is waiting on, and for what: a correction,
    data they found missing (`PageNote`). Not the text, the link or the author:
    nothing reads them here, and an output is backed up to the shared cache.
    """

    date: str | None = None
    dtype = {"node_id": str, "kind": str, "admin_status": str}

    def __init__(self, date: str | None = None) -> None:
        super().__init__()
        self.date = date or CURRENT_DATE

    @memoized_property
    def filename(self) -> str:
        return f"koryta_notes_{self.date}"

    def process(self, ctx: Context):
        df, _ = FirestoreCollection.latest_on_or_before(ctx, "notes", date=self.date)

        outputs = []
        for data in df.to_dict(orient="records"):
            node_id = data.get("nodeId")
            entries = data.get("sources")
            # Nothing validates what a client writes into a note, and a field
            # one document lacks is a NaN once the export is a DataFrame.
            if _missing(node_id) or not str(node_id).strip():
                continue
            if not isinstance(entries, list):
                continue
            for entry in entries:
                if not isinstance(entry, dict):
                    continue
                kind = _note_word(entry.get("kind")) or "source"
                status = _note_word(entry.get("adminStatus"))
                outputs.append(
                    PageNote(
                        node_id=str(node_id).strip(),
                        kind=kind,
                        admin_status=status,
                        # `noteNeedsAction` in frontend/shared/model.ts: an
                        # admin's word decides, and until there is one any
                        # kind but a source is somebody asking for something.
                        open=status == "unresolved" if status else kind != "source",
                    )
                )

        pages = len({note.node_id for note in outputs})
        print(f"Read {len(outputs)} note entries on {pages} pages")
        return pd.DataFrame.from_records(
            [dataclasses.asdict(o) for o in outputs], columns=NOTE_FIELDS
        )


def _note_word(value: object) -> str:
    """A note entry's `kind` or `adminStatus`, "" when it has none."""
    return "" if _missing(value) else str(value).strip()


class KorytaFacts(Pipeline[PersonFact]):
    """The extracted facts the site has managed to put on a named person.

    The `extractions` collection is one document per fact, and most of them
    name nobody the graph knows: `/api/ingest/extraction` only writes
    `personNodeId` when the article's confirmed people include one whose name
    the fact's own subject bears. Those are the only rows worth carrying, so
    the rest are dropped here rather than in every consumer.

    What a reviewer said comes along with the fact. The aggregate the
    `onVoteWritten` trigger keeps on the extraction document holds `correct`
    summed over reviewers and, since the match became reportable, `wrongPerson`
    - and a fact somebody has already rejected should not be evidence that the
    person it names is worth a look.
    """

    date: str | None = None

    def __init__(self, date: str | None = None) -> None:
        super().__init__()
        self.date = date or CURRENT_DATE

    @memoized_property
    def filename(self) -> str:
        if self.date:
            return f"person_facts_{self.date}"
        return "person_facts"

    def process(self, ctx: Context):
        df, _ = FirestoreCollection.latest_on_or_before(
            ctx, "extractions", date=self.date
        )

        outputs = []
        for data in tqdm(df.to_dict(orient="records")):
            # A fact matched to nobody is the common case, and pandas turns the
            # absent field into NaN rather than a blank - which is truthy, and
            # would reach the consumers as a person id of "nan". The same trap
            # `KorytaVotes` documents for `nodeId`.
            person_koryta_id = data.get("personNodeId")
            if pd.isna(person_koryta_id) or not str(person_koryta_id).strip():
                continue

            article_url = data.get("articleUrl")
            if pd.isna(article_url) or not str(article_url).strip():
                # Every fact carries the url it was pulled from, so this is a
                # malformed row rather than a state worth modelling. Skipped
                # because the consumers count distinct articles.
                continue

            votes = _fact_votes(data)
            correct = votes.get("correct")
            outputs.append(
                PersonFact(
                    person_koryta_id=str(person_koryta_id).strip(),
                    article_url=str(article_url).strip(),
                    fact_type=str(data.get("fact_type") or ""),
                    correct=int(correct) if isinstance(correct, (int, float)) else None,
                    wrong_person=bool(votes.get("wrongPerson")),
                    # The fact's own content, so a consumer can rebuild the same
                    # dedup key `ArticleAnalyzed` uses. Blank and NaN both mean
                    # "not set" - pandas turns an absent string field into NaN.
                    person=_fact_str(data, "person"),
                    organization=_fact_str(data, "organization"),
                    role=_fact_str(data, "role"),
                    party=_fact_str(data, "party"),
                    subject=_fact_str(data, "subject"),
                    object=_fact_str(data, "object"),
                    relation=_fact_str(data, "relation"),
                    affair=_fact_str(data, "affair"),
                    justification=_fact_str(data, "justification"),
                    justification_in_text=_fact_str(data, "justification_in_text"),
                    article_domain=_fact_str(data, "articleDomain"),
                    tag=_fact_str(data, "tag"),
                )
            )

        print(f"Finished processing facts: {len(outputs)} matched to a person.")
        return pd.DataFrame.from_records(
            [dataclasses.asdict(o) for o in outputs],
            columns=[f.name for f in dataclasses.fields(PersonFact)],
        )


def _fact_votes(data: dict) -> dict:
    """The `stats.votes` aggregate on an extraction row, whatever pandas made of it.

    Absent for a fact nobody has voted on, and a float NaN rather than a
    missing key once the export has been through a DataFrame.
    """
    stats = data.get("stats")
    if not isinstance(stats, dict):
        return {}
    votes = stats.get("votes")
    return votes if isinstance(votes, dict) else {}


def _fact_str(data: dict, key: str) -> str | None:
    """A fact's string field, or None for a blank/absent/NaN value.

    An optional field on an extraction row is absent for some fact types and a
    float NaN rather than None once the export has been through a DataFrame,
    and NaN is truthy - storing it would hand consumers the literal string
    "nan" as an organization.
    """
    value = data.get(key)
    if _missing(value):
        return None
    text = str(value).strip()
    return text or None
