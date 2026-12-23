"""What koryta.pl already holds, and whether a payload would tell it anything.

`PeoplePayloads` emits a payload per person the scrapers know about - about 4000
of them - and the uploader posts every one, sleeping 0.3s between requests. Most
of them write nothing. The ingest looks a person up by name and writes a
revision only for a field it does not already have (`updatedPerson`), and it
matches every employment and candidacy against the edges already stored
(`findEdgeOrCreate`), so re-running a region that has been uploaded before is an
hour of requests that leave the database exactly as it was.

This module replays those decisions offline, against the nightly Firestore
export, so `--only-changed` can drop the payloads that would be no-ops.

It is a deliberate transcription of `frontend/server/utils/edges.ts` and the
matching helpers in `frontend/server/api/ingest/person.post.ts`, and it is worth
only as much as it stays one. Where the two could disagree it errs towards
*keeping* a payload: one sent needlessly costs a request, one dropped wrongly
loses a fact and nobody would see it go.
"""

import math
import re
import typing
import unicodedata
from collections import Counter, defaultdict
from dataclasses import dataclass

import numpy as np
import pandas as pd
import regex

from entities.company_categories import REGISTER_FACTS
from entities.kbw import UNKNOWN_END_REASON
from scrapers.koryta.download import KorytaEdges, KorytaNodes
from scrapers.krs.public_bodies import KOWR, KZN
from scrapers.krs.stakes import UDZIAL_LIMIT, percent
from scrapers.map.jst import SKARB_PANSTWA
from scrapers.pkw.elections import OTHER_PARTY, party_key, party_sort_key
from scrapers.stores import Context
from util.polish import (
    learns_name,
    names_agree,
    normalize_person_name,
    spaced_surname,
    without_diacritics,
)

#: Fields a node owns rather than states, which a revision never carries. The
#: ingest strips these off the stored document before comparing, so we do too.
#: Mirrors `INTERNAL_FIELDS` in `frontend/server/utils/revisions.ts`.
INTERNAL_FIELDS = frozenset(
    {
        "stats",
        "revision_id",
        "published",
        "revisions",
        "votes",
        "id",
        "deleted",
        "delete_reason",
        "visibility",
        "nameChunksLower",
    }
)

#: Fields whose stored spelling varies without the fact varying. PKW writes the
#: same committee in whatever case that year's file had; see `FOLDED_FIELDS` in
#: `frontend/server/utils/edges.ts`.
FOLDED_FIELDS = frozenset({"committee"})

#: Fields stored as booleans, which a frame read back off jsonl holds as 1.0,
#: 0.0 and NaN. `false` is a blank, as `field` in `server/utils/edges.ts` reads
#: it: an edit form's unticked box, not a recorded defeat.
FLAG_FIELDS = frozenset({"elected"})

#: The office of a local candidacy nothing named: what the payload called every
#: one until it carried the office out of PKW's files, and what it still sends
#: where they do not say. See `UNNAMED_LOCAL_OFFICE` in
#: `frontend/server/utils/edges.ts`.
UNNAMED_LOCAL_OFFICE = "Samorząd"

#: The offices a local election fills, which `UNNAMED_LOCAL_OFFICE` stands in
#: for. Mirrors `LOCAL_OFFICES` in `frontend/server/utils/edges.ts`. "Prezydent"
#: is a city's prezydent here, though `get_election_type` maps a national
#: presidential election to the same string - no scraper produces one today.
LOCAL_OFFICES = frozenset(
    {
        "Sejmik",
        "Rada miasta",
        "Rada gminy",
        "Rada powiatu",
        "Rada dzielnicy",
        "Burmistrz",
        "Wójt",
        "Prezydent",
    }
)

#: The offices a whole district elects, which the pipeline files under the
#: województwo the district lies in and never under a powiat or a gmina.
#: Mirrors `DISTRICT_OFFICES` in `frontend/server/utils/edges.ts`.
DISTRICT_OFFICES = frozenset({"Sejm", "Senat", "Parlament Europejski"})

#: The first round of each election the site holds candidacies in, by kind and
#: year. Mirrors `ELECTION_DAYS` in `frontend/shared/electionDays.ts`.
ELECTION_DAYS: dict[str, dict[str, str]] = {
    "parliament": {
        "1989": "1989-06-04",
        "1991": "1991-10-27",
        "1993": "1993-09-19",
        "1997": "1997-09-21",
        "2001": "2001-09-23",
        "2005": "2005-09-25",
        "2007": "2007-10-21",
        "2011": "2011-10-09",
        "2015": "2015-10-25",
        "2019": "2019-10-13",
        "2023": "2023-10-15",
    },
    "european": {
        "2004": "2004-06-13",
        "2009": "2009-06-07",
        "2014": "2014-05-25",
        "2019": "2019-05-26",
        "2024": "2024-06-09",
    },
    "local": {
        "1990": "1990-05-27",
        "1994": "1994-06-19",
        "1998": "1998-10-11",
        "2002": "2002-10-27",
        "2006": "2006-11-12",
        "2010": "2010-11-21",
        "2014": "2014-11-16",
        "2018": "2018-10-21",
        "2024": "2024-04-07",
    },
}

#: The years of each kind of election the site holds candidacies in.
ELECTION_YEARS: dict[str, frozenset[str]] = {
    kind: frozenset(days) for kind, days in ELECTION_DAYS.items()
}

#: Where to look for the day of a candidacy stored without its office.
#: Mirrors `UNNAMED_OFFICE_ORDER` in `frontend/shared/electionDays.ts`.
UNNAMED_OFFICE_ORDER = ("parliament", "local", "european")


@dataclass(frozen=True)
class EdgeSemantics:
    """When two edges of a type are the same fact. See `EDGE_SEMANTICS`."""

    #: "state" (the tie holds or it does not), "occurrence" (one bounded
    #: episode, and there can be several between a pair) or "authored".
    kind: str
    #: Fields beyond the pair that say *which* episode this is.
    discriminators: tuple[str, ...]
    #: Whether a stored edge may be matched by an incoming one that contradicts
    #: nothing and fills in a discriminator it lacks.
    enrichable: bool
    #: Fields that say something about the episode without saying *which*
    #: episode it is. They enrich - filling one in is a reason to write - but
    #: never take part in `edge_identity`, so learning one cannot move an edge
    #: to another document. Mirrors `annotations` in server/utils/edges.ts:
    #: a candidacy's result and the end of the mandate it won, and a job's
    #: `end_date`.
    annotations: tuple[str, ...] = ()
    #: Annotations only the ingest writes, as its latest reading of the
    #: source, which a different reading replaces rather than conflicts with.
    #: Mirrors `restated` in server/utils/edges.ts: PKW's statements of a
    #: candidate's party and of who backed them.
    restated: tuple[str, ...] = ()


EDGE_SEMANTICS: dict[str, EdgeSemantics] = {
    "owns": EdgeSemantics("state", (), False),
    # Where a company is registered, split out of `owns` after this module was
    # written. No person payload creates one, so it is here to keep the
    # transcription complete rather than because anything reads it yet.
    "seat": EdgeSemantics("state", (), False),
    "mentions": EdgeSemantics("state", (), False),
    "comment": EdgeSemantics("state", (), False),
    "source": EdgeSemantics("state", (), False),
    # `end_date` is learned after the job is stored: an annotation, filled in
    # on the stored spell by `fillAnnotations` in `person.post.ts`.
    "employed": EdgeSemantics(
        "occurrence", ("name", "start_date"), False, ("end_date",)
    ),
    # A mandate that ended before its term, why, and the day a seat was taken
    # over from the list are annotations as the result is (decision on
    # 2026-11-29).
    "election": EdgeSemantics(
        "occurrence",
        ("position", "start_date", "party", "committee", "term"),
        True,
        ("elected", "end_date", "end_reason", "seat_from"),
        ("party_member", "member_parties", "supported_by", "backing_parties"),
    ),
    "connection": EdgeSemantics(
        "authored", ("name", "content", "start_date", "end_date"), False
    ),
}

UNKNOWN_SEMANTICS = EdgeSemantics(
    "authored", ("name", "content", "start_date", "end_date"), False
)

#: What a stored edge must already say before it is specific enough to enrich.
ENRICH_FLOOR: dict[str, tuple[str, ...]] = {"election": ("start_date",)}

#: Candidacies the ingest silently skips for want of a region, rather than
#: failing on. Mirrors `expectedMissingRegion` in `person.post.ts`; a payload
#: whose only news is one of these is still news to nobody.
ALLOWED_MISSING_REGION: tuple[tuple[str, str | None], ...] = (
    ("Samorząd", "1994"),
    ("Samorząd", "1998"),
    ("Sejm", "1991"),
    ("Sejm", "1993"),
    ("Sejm", "1997"),
    ("Sejm", "2001"),
    ("Senat", "1991"),
    ("Senat", "1993"),
    ("Senat", "1997"),
    ("Senat", "2001"),
    ("Senat", "2005"),
)

#: Why a payload is worth sending. Counted per run so a report says what the
#: remaining uploads are actually for.
NEW_PERSON = "person not on koryta.pl"
PERSON_FIELDS = "person node learns a field"
MISSING_COMPANY = "company not on koryta.pl"
NEW_EMPLOYMENT = "employment not stored"
ENDED_EMPLOYMENT = "stored employment learns its end"
NEW_CANDIDACY = "candidacy not stored"
ENRICHED_CANDIDACY = "stored candidacy learns a field"
MOVED_CANDIDACY = "stored candidacy moves to the district it was stood in"
MISSING_ARTICLE = "article not on koryta.pl"
NEW_MENTION = "mention not stored"
UNRESOLVED_REGION = "candidacy the ingest cannot place"

#: Reasons worth reporting that are not writes. The ingest drops a candidacy it
#: cannot place and says so in `unplacedElections`, so a payload whose only
#: difference is one of these would upload to no effect - it is counted, so a
#: run says how many candidacies it is leaving behind, but it does not keep the
#: payload. Until the ingest was changed it did: the drop was a *throw*, and a
#: payload that would fail is one somebody has to see fail.
INFORMATIONAL_REASONS = frozenset({UNRESOLVED_REGION})

NEW_COMPANY = "company not on koryta.pl"
COMPANY_FIELDS = "company node learns a field"
COMPANY_UNAPPROVED = "company node has no approved revision"
NEW_OWNER = "owner link not stored"
SMALL_STAKE = "owner link moves to or from 10%"
OWNER_STAKE = "owner link learns the stake"
OWNER_BACK = "former owner link loses its end"
NEW_FORMER_OWNER = "former owner link not stored"
NEW_FOUNDER = "founder link not stored"
NEW_SEAT = "seat not stored"

#: The site's own node for the Skarb Panstwa, which has no KRS and no TERYT of
#: its own. Hardcoded on both sides of the wire - see `SKARB_PANSTWA_NODE_ID`
#: in `frontend/server/api/ingest/company.post.ts`, where the comment explains
#: why a document id cannot travel in a payload.
SKARB_PANSTWA_NODE_ID = "qMsAXmM5nDGNdUqmQpWR"

#: The site's own nodes for the owners outside both registers, by the name a
#: payload gives them. Mirrors `OWNER_BODIES` in the same file.
OWNER_BODY_NODES = {
    SKARB_PANSTWA: SKARB_PANSTWA_NODE_ID,
    KOWR: "etKUYxK5UkYlmPrysKX6",
    KZN: "ndXpZ7SVpZkqr79yiyhO",
}

Edge = dict[str, typing.Any]

#: A reason a payload would write something, and the day the fact it writes
#: dates from (`SiteSnapshot.dated_changes`), or None when it has no date.
Change = tuple[str, str | None]

#: How `lookupPersonDoc` reaches a person's page, or why it does not
#: (`SiteSnapshot.resolve`).
BY_PAGE_ID = "korytaId"
BY_REGISTER = "rejestrIo"
BY_NAME_AND_DATE = "name and birth date"
BY_NAME = "name"
#: Past the exact name: an agreeing name on a page that already holds one of
#: the payload's jobs (`lookupByNameAndJob`).
BY_NAME_AND_JOB = "name and a job the page holds"
#: The `partiesSource` such a page gets: its parties come with the candidacies
#: a reviewer approves, never from the payload (`updatedPerson`).
BY_CANDIDACIES = "candidacies"
NOT_ON_SITE = "not on koryta.pl"
#: The answers the ingest refuses with a 409 rather than guess between.
HELD_SEVERAL = "held: several pages of that name and birth date"
HELD_UNDATED = "held: a page of that name stores no birth date"
HELD_JOB = "held: several pages of an agreeing name hold one of its jobs"
#: And the two it refuses outright: the page the payload names is somebody
#: born on another day (`refuseAnotherBirthDate`), or the page it reaches
#: links another register entry than its own (`refuseAnotherEntry`).
HELD_BORN = "held: the page the payload names stores another birth date"
HELD_ENTRY = "held: the page the payload reaches links another register entry"
HELD = (HELD_SEVERAL, HELD_UNDATED, HELD_JOB, HELD_BORN, HELD_ENTRY)
#: What identifies a person, as against a name alone.
IDENTIFIED = (BY_PAGE_ID, BY_REGISTER, BY_NAME_AND_DATE)


@dataclass(frozen=True)
class Resolution:
    """Where a payload lands (`page`) and how, or why it lands nowhere."""

    page: dict | None
    how: str

    @property
    def held(self) -> bool:
        return self.how in HELD


def register_entry(link: typing.Any) -> str | None:
    """The number of a rejestr.io link, or the link as written where it has
    none - `registerEntry` in `person.post.ts`, so that a link pasted from a
    browser, with the person's name after the number, is the same entry."""
    if not isinstance(link, str) or not link:
        return None
    found = re.search(r"rejestr\.io/osoby/(\d+)", link)
    return found.group(1) if found else link


def links_another_entry(stored: typing.Any, sent: typing.Any) -> bool:
    """Whether a page links another register entry than the payload names."""
    page, payload = register_entry(stored), register_entry(sent)
    return page is not None and payload is not None and page != payload


def iso_birth_date(value: typing.Any) -> str | None:
    """`YYYY-MM-DD`, or a bare `YYYY`, as written; None for anything else."""
    if not isinstance(value, str):
        return None
    date = value.strip()
    return date if re.fullmatch(r"\d{4}(-\d{2}-\d{2})?", date) else None


def born_another_day(stored: typing.Any, sent: typing.Any) -> bool:
    """Whether a page's birth date and a payload's are two different days -
    `bornAnotherDay` in `person.post.ts`: compared to the precision both have,
    a bare year with the other side's year, and no date contradicting none."""
    page, payload = iso_birth_date(stored), iso_birth_date(sent)
    if page is None or payload is None:
        return False
    return not page.startswith(payload) and not payload.startswith(page)


def surname_key(name: typing.Any) -> str:
    """The folded last word of a name, which a page's namesakes share."""
    words = normalize_person_name(name if isinstance(name, str) else "").split()
    return words[-1] if words else ""


#: Every character the name index reads as a space: `NOT_A_WORD` in
#: `frontend/shared/search.ts`.
NOT_A_WORD = regex.compile(r"[^\p{L}\p{M}\p{N}\s-]+")


def searchable_text(text: str) -> str:
    """A name as the name index reads it: `searchableText` in
    `frontend/shared/search.ts`."""
    lowered = unicodedata.normalize("NFC", text).lower()
    return " ".join(NOT_A_WORD.sub(" ", lowered).split())


def name_index(name: str) -> set[str]:
    """What the name index holds of a person's page (`nameChunksLower`): every
    prefix of the whole name, of each of its words where it has two or more,
    and of each part of a hyphenated word after the first, and each of them
    with its Polish letters written plain. `generateChunksLower` in
    `frontend/shared/search.ts`, for a person.

    Worked out from the name, since the export's frame leaves the stored index
    out (`NODE_FIELDS`); the trigger keeps the two the same.
    """
    text = searchable_text(name)
    words = text.split(" ")
    pieces = [text, *(words if len(words) > 1 else [])]
    pieces += [part for word in words for part in word.split("-")[1:]]
    chunks = {piece[:end] for piece in pieces for end in range(1, len(piece) + 1)}
    return chunks | {without_diacritics(chunk) for chunk in chunks}


def namesake_spellings(name: str) -> set[str]:
    """What `namesakes` in `person.post.ts` asks the name index for: the last
    word as written, the last part of a double surname, and the last word as
    the index cuts it, each also with its Polish letters written plain.

    Plain is added, never taken away: „Żuk” asks for „żuk” and „zuk”, „Zuk” for
    „zuk” alone, which a page titled „Żuk” is filed under as well.
    """
    words = name.strip().lower().split()
    if not words:
        return set()
    surname = words[-1]
    last_part = (spaced_surname(name).strip().lower().split() or [surname])[-1]
    cut = [word for word in re.split(r"[\s-]+", searchable_text(name)) if word]
    indexed = cut[-1] if cut else last_part
    return {
        spelling
        for word in (surname, last_part, indexed)
        for spelling in (word, without_diacritics(word))
    }


def day_of(value: typing.Any) -> str | None:
    """A payload's date as `YYYY-MM-DD`, or None for no date at all.

    The register's dates reach a payload as ISO strings, but one built off a
    pandas row can hold a date or a Timestamp, and an unset one NaN.
    """
    if value is None or value is pd.NaT:
        return None
    if isinstance(value, float) and math.isnan(value):
        return None
    if hasattr(value, "isoformat"):
        value = value.isoformat()
    text = str(value)[:10]
    return text or None


def is_live(page: typing.Mapping[str, typing.Any]) -> bool:
    """Whether a visitor can see the page: `pageIsPublic` in
    `frontend/shared/model.ts`. A frame holds both flags as 1.0, 0.0 or NaN."""
    return page.get("published") == 1 and page.get("deleted") != 1


#: Stored yes-or-no fields whose `false` is an answer rather than the unset
#: `field` reads it as: `paidSeats` false says nobody is paid for a seat.
ANSWER_FIELDS = frozenset({"paidSeats"})


def _answer(value: typing.Any) -> bool | None:
    """A stored yes or no, where absent and NaN are no answer and `false` is
    one: unlike `field`, which reads `false` as unset."""
    if value is None or (isinstance(value, float) and math.isnan(value)):
        return None
    return bool(value)


def _pay_changes(
    data: typing.Mapping[str, typing.Any], payload: typing.Mapping[str, typing.Any]
) -> bool:
    """Whether the payload's answer on pay would change the node: the ingest
    leaves a person's answer alone, reads "" as a deletion of the answer and
    its reason, and absent as no answer, which `false` is not."""
    paid = payload.get("paid_seats")
    if paid is None or data.get("paidSeatsSource") == "manual":
        return False
    if paid == "":
        return _answer(data.get("paidSeats")) is not None or bool(
            data.get("paidSeatsReason")
        )
    return _answer(data.get("paidSeats")) != (paid == "paid") or (
        data.get("paidSeatsReason") or ""
    ) != (payload.get("paid_seats_reason") or "")


def candidacy_day(
    start: str, position: typing.Any = None, by_election: typing.Any = None
) -> str:
    """The day of the election a candidacy's `start_date` stands for:
    `candidacyDay` in `frontend/shared/electionDays.ts`."""
    year = re.fullmatch(r"(\d{4})(?:-01-01)?", start)
    if year is None:
        return start
    # True, or 1.0 off a frame read back from disk.
    if by_election == 1:
        return year[1]
    kind = election_kind(position)
    for each in (kind,) if kind else UNNAMED_OFFICE_ORDER:
        if (day := ELECTION_DAYS[each].get(year[1])) is not None:
            return day
    return year[1]


def mandate_end(
    end: typing.Any,
    start: typing.Any,
    position: typing.Any = None,
    by_election: typing.Any = None,
) -> str | None:
    """The day the mandate won in a candidacy ended before its term did, or
    None: `mandateEnd` in `frontend/shared/electionDays.ts`. An end on or
    before the candidacy's own day is the edit form's, not a mandate's."""
    if not isinstance(end, str) or not end:
        return None
    if isinstance(start, str) and start:
        day = candidacy_day(start, position, by_election)
        if end <= start or end <= day:
            return None
    return end


def _shares(stakes: typing.Any) -> dict[str, float]:
    """A payload's `owner_shares`, less what a frame filled in."""
    if not isinstance(stakes, dict):
        return {}
    read = {str(key): percent(share) for key, share in stakes.items()}
    return {key: share for key, share in read.items() if share is not None}


def _stake_change(stored: list[dict], share: float | None) -> str | None:
    """Why the ingest would write a stake onto the ownership edges of a pair:
    it differs from the stored one, or there is none. None where it would not:
    the payload gives none, or the edge was removed."""
    live = [percent(e.get("share")) for e in stored if e.get("deleted") != 1]
    if share is None or not live or share in live:
        return None
    before = live[0]
    small = share <= UDZIAL_LIMIT
    was_small = before is not None and before <= UDZIAL_LIMIT
    return SMALL_STAKE if small != was_small else OWNER_STAKE


def _ended(stored: list[dict]) -> bool:
    """Whether the ownership edge the ingest would write onto is a former
    owner's: of two copies, the one not removed."""
    live = [e for e in stored if e.get("deleted") != 1]
    return bool(live) and field(live[0], "end_date") is not None


def field(edge: typing.Mapping[str, typing.Any], name: str) -> typing.Any:
    """One writer's "unset" read as another's.

    The edit form writes `name: ""` and `party: ""` where the ingest omits the
    field; pandas turns a column no row of this type fills into NaN. All three
    mean the same nothing, and a comparison that told them apart would keep
    re-stating facts the site already holds. So does an end the form saved on
    a candidacy's own vote day (`mandate_end`).
    """
    value = edge.get(name)
    if value is None or value is False:
        return None
    if isinstance(value, float) and math.isnan(value):
        return None
    if name == "end_date" and edge.get("type") == "election":
        return mandate_end(
            day_of(value),
            edge.get("start_date"),
            edge.get("position"),
            edge.get("by_election"),
        )
    if name in FLAG_FIELDS:
        return True if value == 1 else None
    if isinstance(value, str):
        if not value:
            return None
        if name in FOLDED_FIELDS:
            return " ".join(value.lower().split())
    if isinstance(value, np.ndarray):
        # A list off a frame read back from disk, compared as the list it was.
        return value.tolist()
    return value


#: What the ingest is told of a candidacy's mandate and a reviewer may clear.
CLEARABLE_FIELDS = frozenset({"end_date", "end_reason", "seat_from"})


def cleared(
    stored: typing.Mapping[str, typing.Any],
    incoming: typing.Mapping[str, typing.Any],
    name: str,
) -> bool:
    """Whether somebody took off the stored candidacy what the payload says of
    its mandate, which the edit form stores as "" (decision on 2026-12-23).
    `cleared` in server/utils/edges.ts."""
    if stored.get("type") != "election":
        return False
    if name in ("end_date", "end_reason"):
        return stored.get("end_date") == "" or stored.get("end_reason") == ""
    return stored.get("seat_from") == "" and (
        name == "seat_from"
        or (name == "elected" and field(incoming, "seat_from") is not None)
    )


def semantics(edge_type: typing.Any) -> EdgeSemantics:
    if isinstance(edge_type, str):
        return EDGE_SEMANTICS.get(edge_type, UNKNOWN_SEMANTICS)
    return UNKNOWN_SEMANTICS


def describing(edge_type: typing.Any) -> tuple[str, ...]:
    """The fields that say something about an edge without saying which one
    it is: its annotations, then the ones it restates."""
    rules = semantics(edge_type)
    return (*rules.annotations, *rules.restated)


def learns(
    stored: typing.Mapping[str, typing.Any],
    incoming: typing.Mapping[str, typing.Any],
    name: str,
) -> bool:
    """Whether writing `incoming` would change what the stored edge says about
    one of the fields that describe it: a blank filled in, or a restated field
    read differently. `learns` in server/utils/edges.ts."""
    after = field(incoming, name)
    if after is None or cleared(stored, incoming, name):
        return False
    before = field(stored, name)
    if before is None:
        return True
    if specifies(name, before, after):
        return True
    return name in semantics(incoming.get("type")).restated and before != after


def edge_identity(edge: typing.Mapping[str, typing.Any]) -> tuple:
    """What the edge asserts, as something two edges can be compared by."""
    return (
        edge.get("source"),
        edge.get("target"),
        edge.get("type"),
        *(field(edge, name) for name in semantics(edge.get("type")).discriminators),
    )


def narrows(name: str, stored: typing.Any, incoming: typing.Any) -> bool:
    """Whether the stored value says what the incoming one says, more precisely.

    A reviewer who told the site which council a "Samorząd" candidacy was for
    has not contradicted the payload's "Samorząd", nor has one who said why a
    mandate ended contradicted its `UNKNOWN_END_REASON`. The other way round is
    `specifies`. See `narrows` in `frontend/server/utils/edges.ts`.
    """
    return specifies(name, incoming, stored)


def specifies(name: str, stored: typing.Any, incoming: typing.Any) -> bool:
    """Whether the incoming value names the office a stored candidacy only says
    was local, or the reason it only calls unknown - a blank the ingest fills
    in, writing over the word. See `specifies` in
    `frontend/server/utils/edges.ts`.
    """
    if name == "end_reason":
        return stored == UNKNOWN_END_REASON and incoming not in (None, "", stored)
    return (
        name == "position"
        and stored == UNNAMED_LOCAL_OFFICE
        and isinstance(incoming, str)
        and incoming in LOCAL_OFFICES
    )


def edge_relation(
    stored: typing.Mapping[str, typing.Any],
    incoming: typing.Mapping[str, typing.Any],
    stored_annotations_stand: bool = False,
) -> str:
    """How `incoming` stands to a stored edge of the same pair and type.

    "conflict" when they disagree about a discriminator they both know,
    "enriches" when the incoming edge fills in one the stored edge lacks, and
    "same" when there is nothing to add. Asymmetric on purpose: a discriminator
    only the *stored* edge knows - a `term` a reviewer typed in - is not a
    disagreement, because the pipeline saying nothing is not saying "none". An
    office a reviewer narrowed down is not one either; see `narrows`.

    `stored_annotations_stand`: an annotation the stored edge answers stands
    against a row answering it otherwise, the way the ingest places a row. See
    `storedAnnotationsStand` in `server/utils/edges.ts`.
    """
    added = 0
    rules = semantics(incoming.get("type"))
    for name in (*rules.discriminators, *describing(incoming.get("type"))):
        if cleared(stored, incoming, name):
            continue
        before = field(stored, name)
        after = field(incoming, name)
        if before is None:
            if after is not None:
                added += 1
            continue
        if after is not None and before != after:
            if name in rules.restated:
                added += 1
                continue
            if narrows(name, before, after):
                continue
            if specifies(name, before, after):
                added += 1
                continue
            if stored_annotations_stand and name in rules.annotations:
                continue
            return "conflict"
    return "enriches" if added else "same"


def meets_enrich_floor(stored: typing.Mapping[str, typing.Any]) -> bool:
    required = ENRICH_FLOOR.get(str(stored.get("type")), ())
    return all(field(stored, name) is not None for name in required)


def fills_annotations(
    stored: typing.Mapping[str, typing.Any],
    incoming: typing.Mapping[str, typing.Any],
) -> bool:
    """Whether the ingest writes onto a stored edge it matched exactly.

    `fillAnnotations` in `person.post.ts`: everything the row adds is an
    annotation - a job's end, on a job stored while it was held - and the edge
    has not been removed. `deleted` is True off a fresh frame and 1.0 off one
    read back from disk.

    Not predicted: the ingest also replaces a stored end only an import wrote
    (`importedEnd`), which takes the edge's revisions, and the export read here
    has none. A payload whose only news is such an end reads as unchanged.
    """
    if stored.get("deleted") == 1:
        return False
    rules = semantics(incoming.get("type"))

    def adds(name: str) -> bool:
        return field(stored, name) is None and field(incoming, name) is not None

    return any(
        learns(stored, incoming, name) for name in describing(incoming.get("type"))
    ) and not any(adds(name) for name in rules.discriminators)


def preferred_copy(
    edge: typing.Mapping[str, typing.Any],
    copies: list[tuple[dict, str]],
) -> tuple[dict, str] | None:
    """Which stored copy a row of an enrichable type takes, and how it stands
    to it. A transcription of `preferredCopy` in
    `frontend/server/utils/edges.ts`, which says why: one asserting exactly
    what the row does first, then one agreeing about the annotations, then a
    live one, then one needing no write, then by id.
    """
    identity = edge_identity(edge)
    rules = semantics(edge.get("type"))

    def disagreements(stored: dict, names: tuple[str, ...]) -> int:
        return sum(field(stored, name) != field(edge, name) for name in names)

    def rank(copy: tuple[dict, str]) -> tuple:
        stored, relation = copy
        return (
            0 if edge_identity(stored) == identity else 1,
            disagreements(stored, rules.annotations),
            disagreements(stored, rules.restated),
            1 if stored.get("deleted") == 1 else 0,
            0 if relation == "same" else 1,
            str(stored.get("id")),
        )

    return min(copies, key=rank, default=None)


def election_kind(position: typing.Any) -> str | None:
    """Which kind of election an office is filled in: `electionKind` in
    `frontend/shared/electionDays.ts`. Every office but the national ones is
    local, „Samorząd” included."""
    if not isinstance(position, str) or not position:
        return None
    if position in ("Sejm", "Senat"):
        return "parliament"
    if position == "Parlament Europejski":
        return "european"
    return "local"


def is_same_run(stored: typing.Mapping[str, typing.Any], incoming: Edge) -> bool:
    """Whether a stored candidacy is a copy of the run `incoming` states, as far
    as the year and the office tell - `isSameRun` in
    `frontend/server/utils/edges.ts`, which says why a copy with no office
    counts only in a year that held no other kind of election."""
    start = field(incoming, "start_date")
    if start is None or field(stored, "start_date") != start:
        return False
    office = field(stored, "position")
    if office is not None:
        return office == incoming.get("position")
    kind = election_kind(incoming.get("position"))
    held = [k for k, years in ELECTION_YEARS.items() if str(start)[:4] in years]
    return kind is not None and held == [kind]


def misfiled_run_of(
    stored: typing.Mapping[str, typing.Any],
    stored_teryt: typing.Any,
    incoming: Edge,
    district_teryt: typing.Any,
) -> bool:
    """Whether `stored`, filed under `stored_teryt`, is the run `incoming`
    places under its district's województwo, filed under the candidate's home
    instead. A transcription of `misfiledRunOf` in
    `frontend/server/utils/edges.ts`, which gives the reasons."""
    office = incoming.get("position")
    if office not in DISTRICT_OFFICES:
        return False
    if stored.get("deleted") == 1:
        return False
    if not is_same_run(stored, incoming):
        return False
    if not isinstance(stored_teryt, str) or len(stored_teryt) <= 2:
        return False
    if office != "Parlament Europejski" and (
        not isinstance(district_teryt, str)
        or not stored_teryt.startswith(district_teryt)
    ):
        return False
    return edge_relation(stored, incoming, stored_annotations_stand=True) != "conflict"


def unnamed_local(stored: typing.Mapping[str, typing.Any]) -> bool:
    """Whether a stored candidacy says no more than that it was local:
    „Samorząd”, or no office at all in a year that held only local elections.
    `unnamedLocal` in `frontend/server/utils/edges.ts`."""
    office = field(stored, "position")
    if office is not None:
        return office == UNNAMED_LOCAL_OFFICE
    start = field(stored, "start_date")
    held = [k for k, years in ELECTION_YEARS.items() if str(start)[:4] in years]
    return held == ["local"]


def misfiled_sejmik_run_of(
    stored: typing.Mapping[str, typing.Any],
    stored_teryt: typing.Any,
    incoming: Edge,
    district_teryt: typing.Any,
) -> bool:
    """Whether `stored` is the sejmik run `incoming` places under its
    województwo, stored without its office under the candidate's home. A
    transcription of `misfiledSejmikRunOf` in `frontend/server/utils/edges.ts`:
    only where the payload has no other local run that year, which its caller
    checks."""
    if incoming.get("position") != "Sejmik":
        return False
    if stored.get("deleted") == 1:
        return False
    start = field(incoming, "start_date")
    if start is None or field(stored, "start_date") != start:
        return False
    if not unnamed_local(stored):
        return False
    if not isinstance(stored_teryt, str) or len(stored_teryt) <= 2:
        return False
    if not isinstance(district_teryt, str) or not stored_teryt.startswith(
        district_teryt
    ):
        return False
    return edge_relation(stored, incoming, stored_annotations_stand=True) != "conflict"


def placing_order(elections: list[dict]) -> list[dict]:
    """A payload's candidacies in the order the ingest places them: the won
    ones first, otherwise as sent. `placingOrder` in `person.post.ts`."""
    return sorted(elections, key=lambda election: election.get("elected") is not True)


def is_retired(node: typing.Mapping[str, typing.Any]) -> bool:
    """Whether a page is out of use, removed or merged into another:
    `isRetiredPage` in `frontend/server/utils/companies.ts`. `deleted` is True
    off a fresh frame and 1.0 off one read back from disk."""
    return node.get("deleted") == 1 or field(node, "merged_into") is not None


def _records(df: pd.DataFrame) -> list[dict]:
    """The frame's rows as dicts, with the columns a row does not fill dropped.

    Every row of a Firestore export carries every column any document of the
    collection has, so a person node arrives with a `krsNumber` of NaN. Reading
    those as absent here is what lets the rest of the module treat a stored
    document like the JSON the ingest reads. A `CLEARABLE_FIELDS` one somebody
    cleared keeps its "": it is an answer (`cleared`).

    In document id order, which is the order a query with no `orderBy` hands
    the ingest its matches in, so the first page an index here keeps is the
    one its `limit(1)` reads. An export's frame is in that order only by luck:
    each shard holds a run of ids, but the shards are read in the order their
    names list in - `output-420` to `output-570` for the nodes of the 10-12
    export - and `output-1000` lists before `output-999`.
    """
    if df is None or df.empty:
        return []
    records = []
    for raw in df.to_dict(orient="records"):
        row = {str(key): value for key, value in raw.items()}
        records.append(
            {
                k: v
                for k, v in row.items()
                if (
                    _answer(v) is not None
                    if k in ANSWER_FIELDS
                    else field(row, k) is not None
                    or (k in CLEARABLE_FIELDS and v == "")
                )
            }
        )
    return sorted(records, key=lambda record: str(record.get("id", "")))


class SiteSnapshot:
    """The site as one Firestore export left it, indexed the way ingest looks.

    Every lookup here mirrors a query in `person.post.ts`: a person by exact
    `name`, a company by `krsNumber`, a region by `teryt`, an article by
    `sourceURL`, and edges by the (source, target, type) triple the ingest
    narrows in memory afterwards.
    """

    def __init__(self, nodes: pd.DataFrame, edges: pd.DataFrame) -> None:
        #: People by their rejestr.io link, which is what identifies them. See
        #: `person_for`.
        self.people: dict[str, dict] = {}
        #: People by node id, for a payload that already knows which page it is.
        self.people_by_id: dict[str, dict] = {}
        #: People by name, for the ones the site has no register link for.
        self.people_by_name: dict[str, dict] = {}
        #: How many person nodes carry each name. `people_by_name` keeps the
        #: first, because that is what `limit(1)` does, so the count of the
        #: others would otherwise be lost - and a name shared by two pages is
        #: exactly where the name fallback must not be trusted.
        self.people_named: typing.Counter[str] = Counter()
        #: People by the birth date they store, and by the folded last word of
        #: their name: what the ingest reads a person with no register entry
        #: by (`lookupByNameAndBirthDate`).
        self.people_born: dict[str, list[dict]] = defaultdict(list)
        self.people_by_surname: dict[str, list[dict]] = defaultdict(list)
        self.companies: dict[str, str] = {}
        #: The same companies as `self.companies`, whole rather than by id.
        #: `CompaniesPayloads` compares fields; the person payload only ever
        #: needs somewhere to point an employment at.
        self.company_nodes: dict[str, dict] = {}
        self.regions: dict[str, str] = {}
        #: The same regions the other way round: the code of each by node id.
        self.region_teryts: dict[str, str] = {}
        #: Every node id, for the one lookup that goes by id rather than by a
        #: field: `findRegionByTeryt` tries the document `teryt<code>` before it
        #: queries anything.
        self.node_ids: set[str] = set()
        self.articles: dict[str, str] = {}
        places: list[dict] = []

        for node in _records(nodes):
            node_id = str(node.get("id", ""))
            if not node_id:
                continue
            self.node_ids.add(node_id)
            node_type = node.get("type")
            if node_type == "person":
                self.people_by_id[node_id] = node
                register = field(node, "rejestrIo")
                if register is not None:
                    self.people.setdefault(str(register), node)
                if "name" in node:
                    # `limit(1)` on an equality query: with two nodes of one
                    # name the ingest takes whichever Firestore hands it first,
                    # and so do we. Keeping the first is at least stable across
                    # runs. 170 names identify two people each, so this is not
                    # hypothetical - but it only decides the fallback now, and
                    # the fallback only fires for somebody with no register
                    # link at all.
                    self.people_by_name.setdefault(str(node["name"]), node)
                    self.people_named[str(node["name"])] += 1
                    self.people_by_surname[surname_key(node["name"])].append(node)
                if (born := day_of(field(node, "birthDate"))) is not None:
                    self.people_born[born].append(node)
            elif node_type == "place":
                places.append(node)
            elif node_type == "region" and "teryt" in node:
                self.regions.setdefault(str(node["teryt"]), node_id)
                self.region_teryts[node_id] = str(node["teryt"])
            elif node_type == "article" and "sourceURL" in node:
                self.articles.setdefault(str(node["sourceURL"]), node_id)

        self._index_companies(places)

        self.edges: dict[tuple, list[dict]] = {}
        #: Each person's candidacies wherever they were filed, and each
        #: company's seats, for the two lookups that are not by pair:
        #: `_misfiled_candidacy` and `_seat_elsewhere`.
        self.candidacies: dict[str, list[dict]] = defaultdict(list)
        self.seats: dict[str, list[dict]] = defaultdict(list)
        for edge in _records(edges):
            pair = (edge.get("source"), edge.get("target"), edge.get("type"))
            self.edges.setdefault(pair, []).append(edge)
            if edge.get("type") == "election":
                self.candidacies[str(edge.get("source"))].append(edge)
            elif edge.get("type") == "seat":
                self.seats[str(edge.get("target"))].append(edge)
        for siblings in [*self.edges.values(), *self.candidacies.values()]:
            # The ingest sorts its candidates by document id, so that which of
            # several indistinguishable candidacies gets matched is arbitrary
            # but not arbitrary differently twice. Same reason here.
            siblings.sort(key=lambda edge: str(edge.get("id", "")))

    def _index_companies(self, places: list[dict]) -> None:
        """`companies` and `company_nodes`, keyed by KRS number the way
        `lookupCompanyByKrs` in `frontend/server/utils/companies.ts` picks a
        page for one: the first in use, `places` being in document id order,
        then the page a merged-away one went into, then the first retired one.
        """
        by_id = {str(node["id"]): node for node in places}
        retired = []
        for node in places:
            if "krsNumber" not in node:
                continue
            if is_retired(node):
                retired.append(node)
                continue
            self.companies.setdefault(str(node["krsNumber"]), str(node["id"]))
            self.company_nodes.setdefault(str(node["krsNumber"]), node)
        for node in retired:
            survivor = _follow_merges(node, by_id)
            if survivor is None or is_retired(survivor):
                continue
            self.companies.setdefault(str(node["krsNumber"]), str(survivor["id"]))
            self.company_nodes.setdefault(str(node["krsNumber"]), survivor)
        for node in retired:
            self.companies.setdefault(str(node["krsNumber"]), str(node["id"]))
            self.company_nodes.setdefault(str(node["krsNumber"]), node)

    @classmethod
    def read(cls, ctx: Context, date: str | None = None) -> "SiteSnapshot":
        """The snapshot from the export of `date`, or the latest before it."""
        return cls(
            KorytaNodes(date).read_or_process(ctx),
            KorytaEdges(date).read_or_process(ctx),
        )

    def person_for(self, payload: typing.Mapping[str, typing.Any]) -> dict | None:
        """The stored person this payload would land on, or None for a new one
        - or for one the ingest would hold back (`resolve`)."""
        return self.resolve(payload).page

    def resolve(self, payload: typing.Mapping[str, typing.Any]) -> Resolution:
        """The stored person this payload would land on, and how; or that it
        is a new one, or one the ingest holds back with a 409.

        Mirrors `lookupPersonDoc` in `frontend/server/api/ingest/person.post.ts`
        exactly, and has to: this filter exists to predict what an upload would
        write, and a filter that identifies people differently from the ingest
        predicts the wrong page. It would drop a payload as a no-op against a
        node the upload was never going to touch.

        The node id first where the payload carries one, because that is the
        page and there is nothing left to work out - unless the page stores
        another birth date than the payload's, which the ingest refuses with a
        409 rather than look further (`_born_elsewhere`), or links another
        register entry, which it refuses the same way (`_links_elsewhere`).
        Then the register link, because that is the identity - the name is
        not, and matching on it exactly is what filed 170 people under two
        pages each - held as well where a merge leads from it to a page
        linking another entry. Then, for a payload with a birth date, the name
        and the date together (`_by_name_and_date`). The name alone only as a
        fallback for a payload with neither, and only onto somebody the site
        has no register link for, because a page carrying a *different* link
        is a different human however the two are spelled. Past the exact
        name, a page of an agreeing name that holds one of the payload's jobs
        (`_by_name_and_job`).

        Every branch follows a merge to the page that survived it, as the
        ingest does (`resolveMergedNode`, `lookupNodeDoc`): a tombstone keeps
        the name and the link it was found by, and nothing is written to it.
        Read as found, 77 of the 145,696 payloads of 2026-10-10 reached a
        merged page by their link and were counted there - as changes to a
        page nobody sees, and not as one more payload reaching its survivor.
        """
        koryta_id = field(payload, "korytaId")
        if koryta_id is not None:
            stored = self._found(self.people_by_id.get(str(koryta_id)))
            if stored is not None:
                if self._born_elsewhere(stored, payload):
                    return Resolution(None, HELD_BORN)
                if self._links_elsewhere(stored, payload):
                    return Resolution(None, HELD_ENTRY)
                return Resolution(stored, BY_PAGE_ID)

        register = field(payload, "rejestrIo")
        if register is not None:
            stored = self._found(self.people.get(str(register)))
            if stored is not None:
                if self._links_elsewhere(stored, payload):
                    return Resolution(None, HELD_ENTRY)
                return Resolution(stored, BY_REGISTER)

        born = day_of(field(payload, "birthDate"))
        if born is not None:
            return self._by_name_and_date(payload, born)
        return self._by_name(payload, None)

    @staticmethod
    def _born_elsewhere(page: dict, payload: typing.Mapping[str, typing.Any]) -> bool:
        """`refuseAnotherBirthDate`: whether the page a payload names by its
        `korytaId` stores another birth date than the payload's, and does not
        link the payload's own register entry - which would make it the page
        whatever date it stores."""
        sent = register_entry(field(payload, "rejestrIo"))
        if sent is not None and register_entry(field(page, "rejestrIo")) == sent:
            return False
        return born_another_day(
            field(page, "birthDate"), day_of(field(payload, "birthDate"))
        )

    def _links_elsewhere(
        self, page: dict, payload: typing.Mapping[str, typing.Any]
    ) -> bool:
        """`refuseAnotherEntry`: whether the page a payload reaches - followed
        through a merge, as `resolveMergedNode` follows one - links another
        register entry than the payload's.

        By its `korytaId`, a `people_merged` row holding two entries did it:
        Tadeusz Rozpara's page, linking 1220490, reached by a payload of his
        namesake's 670747 in the 10-06 plan, one of 12. By the payload's own
        link only through a merge, which none of the 173 merged people of the
        2026-10-10 export makes. The same entry spelled another way is the
        same entry (`register_entry`), and not held."""
        survivor = self._survivor(page)
        return survivor is not None and links_another_entry(
            field(survivor, "rejestrIo"), field(payload, "rejestrIo")
        )

    def _by_name(
        self, payload: typing.Mapping[str, typing.Any], born: str | None
    ) -> Resolution:
        """`lookupByName`: the first page of the payload's exact name, unless it
        links another register entry, or stores a birth date and the payload's
        is another. Failing one of the exact name, a page writing the payload's
        double surname with a space (`spaced_surname`).

        Another entry is another number (`links_another_entry`), not another
        string: a page storing its link the way a browser writes it, with the
        person's name after the number, is missed by the register lookup and
        found here by its own entry's payload.

        Failing both, or where the page they find is somebody else's, the page
        of an agreeing name that holds one of the payload's jobs
        (`_by_name_and_job`)."""
        register = field(payload, "rejestrIo")
        name = str(payload.get("name"))
        by_name = self._found(self.people_by_name.get(name))
        if by_name is None:
            by_name = self._found(self.people_by_name.get(spaced_surname(name)))
        if by_name is None:
            return self._by_name_and_job(payload)
        stored = day_of(field(by_name, "birthDate"))
        if born is not None and stored is not None and stored != born:
            return self._by_name_and_job(payload)
        if links_another_entry(field(by_name, "rejestrIo"), register):
            return self._by_name_and_job(payload)
        return Resolution(by_name, BY_NAME)

    def _by_name_and_job(self, payload: typing.Mapping[str, typing.Any]) -> Resolution:
        """`lookupByNameAndJob`, which says why: the one page of an agreeing
        name (`names_agree`), linking no register entry and storing no birth
        date, that holds one of the payload's jobs - an employment not removed,
        at the same company, in the same role, from the same day
        (`edge_identity`). Held where two pages do.

        Only a page the ingest's name index returns (`namesake_spellings`):
        planned onto one it does not, the payload would get a page of its own
        there, which stops the people run.
        """
        name = payload.get("name")
        jobs: list[tuple[str, typing.Mapping[str, typing.Any]]] = []
        for company in _rows(payload.get("companies")):
            krs = company.get("krs")
            company_id = self.companies.get(str(krs)) if krs else None
            if company_id is not None and field(company, "start") is not None:
                jobs.append((company_id, company))
        if not jobs:
            return Resolution(None, NOT_ON_SITE)

        asked = namesake_spellings(name if isinstance(name, str) else "")
        pages: dict[str, dict] = {}
        for node in self.people_by_surname.get(surname_key(name), ()):
            if not names_agree(node.get("name"), name):
                continue
            if asked.isdisjoint(name_index(str(node.get("name")))):
                continue
            page = self._survivor(node)
            # True off a fresh frame and 1.0 off one read back from disk.
            if page is None or page.get("deleted") == 1:
                continue
            if register_entry(field(page, "rejestrIo")) is not None:
                continue
            if field(page, "birthDate") is not None:
                continue
            pages[str(page.get("id"))] = page

        holding = [
            page
            for page_id, page in pages.items()
            if any(
                self._holds_job(page_id, company_id, company)
                for company_id, company in jobs
            )
        ]
        if len(holding) > 1:
            return Resolution(None, HELD_JOB)
        if holding:
            return Resolution(holding[0], BY_NAME_AND_JOB)
        return Resolution(None, NOT_ON_SITE)

    def _holds_job(
        self, page_id: str, company_id: str, company: typing.Mapping[str, typing.Any]
    ) -> bool:
        """Whether the page holds the payload's row as a job not removed, by the
        identity `_employment_changes` places a row by."""
        row: Edge = {
            "type": "employed",
            "name": company.get("role"),
            "source": page_id,
            "target": company_id,
            "start_date": company.get("start"),
        }
        identity = edge_identity(row)
        return any(
            stored.get("deleted") != 1 and edge_identity(stored) == identity
            for stored in self.edges.get((page_id, company_id, "employed"), ())
        )

    def _by_name_and_date(
        self, payload: typing.Mapping[str, typing.Any], born: str
    ) -> Resolution:
        """`lookupByNameAndBirthDate`: the one page whose name agrees with the
        payload's (`names_agree`) and which stores the same birth date; held
        where two do. A page linking another register entry than the payload's
        is never a match.

        Where none does, a payload with a register entry goes on to the name
        alone (`_by_name`), and one without is held wherever a page of the name
        stores no birth date at all.

        Wider than the ingest where it cannot be exact: the ingest finds the
        undated namesakes through the search index by the surname as written
        (and a hyphenated one's last part), and this by the folded surname, so
        it may hold back a person the ingest would take - never the other way
        round.
        """
        name, register = payload.get("name"), field(payload, "rejestrIo")
        dated: dict[str, dict] = {}
        undated: set[str] = set()

        def consider(node: dict) -> None:
            if not names_agree(node.get("name"), name):
                return
            page = self._survivor(node)
            if page is None:
                return
            if links_another_entry(field(page, "rejestrIo"), register):
                return
            stored = day_of(field(page, "birthDate"))
            if stored is None:
                undated.add(str(page.get("id")))
            elif stored == born:
                dated[str(page.get("id"))] = page

        for node in self.people_born.get(born, ()):
            consider(node)
        if len(dated) == 1:
            return Resolution(next(iter(dated.values())), BY_NAME_AND_DATE)
        if dated:
            return Resolution(None, HELD_SEVERAL)
        if register is not None:
            return self._by_name(payload, born)
        for node in self.people_by_surname.get(surname_key(name), ()):
            consider(node)
        if len(dated) == 1 and not undated:
            return Resolution(next(iter(dated.values())), BY_NAME_AND_DATE)
        if dated or undated:
            return Resolution(None, HELD_UNDATED)
        return Resolution(None, NOT_ON_SITE)

    def _survivor(self, node: dict) -> dict | None:
        """The person page a merged one was folded into (`_follow_merges`)."""
        return _follow_merges(node, self.people_by_id)

    def _found(self, node: dict | None) -> dict | None:
        """The page a lookup that found `node` lands on: its survivor where it
        was merged (`_survivor`), None where it found nothing - or a merge
        into a page the export has no person for, which `lookupNodeDoc`
        treats as nothing found and goes on past."""
        return None if node is None else self._survivor(node)

    def changes(self, payload: typing.Mapping[str, typing.Any]) -> list[str]:
        """What uploading this payload would write. Empty means it is a no-op.

        Deliberately not short-circuited past the first change: the counts are
        what tell a reader whether a run is 300 new people or 3000 candidacies
        waiting on a committee.
        """
        return [reason for reason, _ in self.dated_changes(payload)]

    def dated_changes(self, payload: typing.Mapping[str, typing.Any]) -> list[Change]:
        """`changes`, each with the day the fact it writes dates from.

        An employment the site lacks dates from its start, the end of one it
        holds from the day it ended, a candidacy from the first day of its
        election year; the person's own fields and a mention carry no date
        (None). It is how a capped upload sends the newest news first
        (`analysis.payloads.priority`): the day a post began, not the day
        anybody noticed, since neither the crawl nor the export says when a
        fact first arrived.
        """
        found = self.resolve(payload)
        stored = found.page
        if stored is None:
            return [(NEW_PERSON, None)]

        person_id = str(stored["id"])
        changes: list[Change] = []
        if self._person_learns(stored, payload, found.how):
            changes.append((PERSON_FIELDS, None))

        matcher = _EdgeMatcher(self)
        changes += self._employment_changes(matcher, person_id, payload)
        changes += self._mention_changes(matcher, person_id, payload)
        changes += self._candidacy_changes(matcher, person_id, payload)
        return changes

    def missing_companies(self, payload: typing.Mapping[str, typing.Any]) -> list[str]:
        """The KRS numbers of the companies the payload names that the site has
        no page for, each once, in the payload's order - a new person's as much
        as a stored one's.

        Looked up as `_employment_changes` looks a job's company up, by
        `krsNumber`. The ingest takes the person without their jobs there
        (`unplacedEmployments`), and the uploader creates the companies and
        sends the person again; the night creates them before its people
        instead (`koryta_people_import --companies-only`).
        """
        missing: list[str] = []
        for company in _rows(payload.get("companies")):
            krs = company.get("krs")
            if krs and str(krs) not in self.companies and str(krs) not in missing:
                missing.append(str(krs))
        return missing

    def _person_learns(
        self, stored: dict, payload: typing.Mapping[str, typing.Any], how: str
    ) -> bool:
        """Whether the node itself would gain a revision. See `updatedPerson`.

        Read through `field`, because a payload states an absent link as NaN -
        `map_person_payload` takes it off a pandas row - and NaN is both truthy
        and unequal to itself. Read literally, every person the pipeline has no
        Wikipedia page for would look like a person about to learn one.
        `iterate_pipeline_dict` turns it into None on the way to the uploader,
        so the request the site actually receives carries no such field.
        """
        data = {k: v for k, v in stored.items() if k not in INTERNAL_FIELDS}

        learned: dict[str, typing.Any] = {}
        source = data.get("partiesSource")
        if how == BY_NAME_AND_JOB and source != "manual":
            source = learned["partiesSource"] = BY_CANDIDACIES
        # A list a person stated carries `partiesSource: "manual"`, and the
        # ingest then leaves `parties` alone - so a payload naming another
        # party writes nothing. A candidate of a coalition committee can arrive
        # naming both of its parties, and counted here each pinned person would
        # be sent again and again for nothing. So would a page whose parties
        # wait for its candidacies.
        if source not in ("manual", BY_CANDIDACIES):
            stored_parties = _as_list(data.get("parties"))
            parties = sorted(
                set(stored_parties) | set(_as_list(payload.get("parties"))),
                key=party_sort_key,
            )
            # The ingest also lets a lone „Inne” give way to a party the payload
            # names (`partiesAfterImport`), which the union here does not; it
            # does that only where the union grows, so the answer is the same.
            if len(parties) > len(stored_parties):
                learned["parties"] = parties

        # The main party, on the ingest's terms (`mainPartyToLearn`): one of
        # the page's parties its lists alone do not settle on, never over one
        # a person chose.
        offered = field(payload, "mainParty")
        chosen = source == "manual" and field(data, "mainParty")
        if offered and not chosen and source != BY_CANDIDACIES:
            if main_party_to_learn({**data, **learned}, offered):
                learned["mainParty"] = offered
        for key in ("content", "wikipedia", "rejestrIo"):
            # A link a person set or took off is left alone as well.
            if key == "wikipedia" and data.get("wikipediaSource") == "manual":
                continue
            value = field(payload, key)
            if value:
                learned[key] = value

        # Filled in, never rewritten, so a payload restating a date the node
        # already carries writes nothing and must not keep the payload alive.
        # In `updatedPerson` this and the name below have that rule; the rest
        # above are last-write-wins.
        birth_date = field(payload, "birthDate")
        if birth_date and not data.get("birthDate"):
            learned["birthDate"] = birth_date

        # Written into, never rewritten, which is the birth date's rule again:
        # a name that only adds middle names to the stored one, or the hyphen
        # of a double surname the page writes with a space, is learned
        # (`learns_name`), and any other difference writes nothing - so it
        # must not keep the payload either, or every page whose spelling a
        # reviewer settled would be sent every night.
        name, stored_name = payload.get("name"), data.get("name")
        if (
            isinstance(name, str)
            and isinstance(stored_name, str)
            and learns_name(name, stored_name)
        ):
            learned["name"] = name

        return any(value != data.get(key) for key, value in learned.items())

    def company_changes(self, payload: typing.Mapping[str, typing.Any]) -> list[str]:
        """What uploading this company payload would write. Empty means no-op.

        A transcription of `frontend/server/api/ingest/company.post.ts`, on the
        same terms as `changes` is one of the person ingest: where the two could
        disagree it keeps the payload.

        It is looser than the ingest in exactly one place, and deliberately.
        A stored `isPublic: false` reaches this module as an absent field -
        `field` reads `False` as unset, because for every other field on the
        site that is what an empty one means - so a payload saying
        `is_public: false` about a node that has never carried the field looks
        like a no-op, while the ingest would write it. What it would write is a
        field whose absence already says the same thing, once, and never again;
        against that stands a revision on each of the ~3,900 companies that have
        no `isPublic` today.

        Two things it does not see at all, both of them repairs rather than
        facts: a node whose `stats` nothing has computed, which the write would
        seed, and one whose arrays are stored as numbered-key maps. The second
        looks like a difference and keeps the payload, which is the right
        answer by accident; the first does not, and a company on the site
        without counters waits for a run that has something else to say.
        """
        krs = str(payload.get("krs") or "")
        stored = self.company_nodes.get(krs)
        if stored is None:
            return [NEW_COMPANY]

        reasons: list[str] = []
        # An update to a live page is approved, and approving is also what
        # points the node at a revision, so one with nothing to point at is
        # written whatever it says. See `revisionChangesNothing`.
        if is_live(stored) and not stored.get("revision_id"):
            reasons.append(COMPANY_UNAPPROVED)
        # The ingest also writes the number it looked the company up by: news
        # on a page only a merge leads to, whose own number is missing.
        if field(stored, "krsNumber") is None or self._company_learns(stored, payload):
            reasons.append(COMPANY_FIELDS)

        company_id = str(stored["id"])
        reasons += self._owner_changes(company_id, payload)
        reasons += self._founder_changes(company_id, payload)
        reasons += self._seat_changes(company_id, payload)
        return reasons

    def company_rename(
        self, payload: typing.Mapping[str, typing.Any]
    ) -> tuple[str, str] | None:
        """The company's name as the site has it and as this payload would
        write it, where the upload would rename the company; None where it
        would not: the site has no page for it, or a page with no name to
        replace, a person named it (`nameSource: "manual"`), or the payload
        says the same.

        `_company_learns`'s rule for the name, on its own, for the night's
        company import (`jobs.company_import`), which sends the site's name in
        place of the register's unless told to rename.
        """
        stored = self.company_nodes.get(str(payload.get("krs") or ""))
        if stored is None:
            return None
        current = stored.get("name")
        if not isinstance(current, str) or not current:
            return None
        if stored.get("nameSource") == "manual":
            return None
        name = payload.get("name")
        if not isinstance(name, str) or name == current:
            return None
        return current, name

    def company_is_public_change(
        self, payload: typing.Mapping[str, typing.Any]
    ) -> bool | None:
        """The `isPublic` this payload would write over the site's, where the
        two differ: True makes a private company public, False a public one
        private. None where the upload would leave the flag as it is: the site
        has no page for the company, the payload says nothing of who owns it, a
        person decided it (`isPublicSource: "manual"`), or the two agree.

        `_company_learns`'s rule for the flag, on its own. A stored `false`
        reads as no field at all, as `field` reads it, and both say private.
        """
        stored = self.company_nodes.get(str(payload.get("krs") or ""))
        if stored is None:
            return None
        is_public = payload.get("is_public")
        if is_public is None or stored.get("isPublicSource") == "manual":
            return None
        if bool(is_public) == bool(stored.get("isPublic")):
            return None
        return bool(is_public)

    def _company_learns(
        self, stored: dict, payload: typing.Mapping[str, typing.Any]
    ) -> bool:
        """Whether the node itself would gain a revision.

        The `...Source: "manual"` markers are why this cannot be a plain
        comparison: a person who has named a company, set its categories or
        its Wikipedia link, or said who owns it has the last word, and the
        ingest then declines to write the payload's answer at all - so
        disagreeing with them is not a change. "Stawy Milickie" against the
        register's "STAWY MILICKIE (Ruda Sułowska)" is none.
        """
        data = {k: v for k, v in stored.items() if k not in INTERNAL_FIELDS}
        named_by_hand = data.get("nameSource") == "manual" and data.get("name")
        written: dict[str, typing.Any] = (
            {} if named_by_hand else {"name": payload.get("name")}
        )

        # An empty `activity` is a payload that found no codes rather than one
        # asserting there are none, and the ingest leaves the stored list alone.
        activity = _as_list(payload.get("activity"))
        if activity:
            written["activity"] = activity

        # An empty `categories`, by contrast, is a real answer: this company is
        # in no sector we track. Absent means the payload did not work them out.
        categories = payload.get("categories")
        if categories is not None:
            written["categories"] = _categories_written(data, _as_list(categories))

        is_public = payload.get("is_public")
        if is_public is not None and data.get("isPublicSource") != "manual":
            written["isPublic"] = bool(is_public)

        # "" is not a value here but a deletion: an ordinary company has no
        # supervisory body, and marking 3,900 of them with an empty string
        # would be a field that means nothing on all but a hundred.
        body = payload.get("supervisory_body")
        if body is not None:
            if body == "":
                if "supervisoryBody" in data:
                    return True
            else:
                written["supervisoryBody"] = body

        # Written when the payload has one and left alone when it has not: the
        # register's form and organ, and the company's Wikipedia article - which
        # is overwritten when the pipelines find one, as a person's link is (see
        # `updatedPerson` in `frontend/server/api/ingest/person.post.ts`), unless
        # a person set it or took it off.
        for key, field_name, by_hand in (
            ("legal_form", "legalForm", False),
            ("supervisory_organ", "supervisoryOrgan", False),
            ("wikipedia", "wikipedia", data.get("wikipediaSource") == "manual"),
        ):
            if payload.get(key) and not by_hand:
                written[field_name] = payload[key]

        for key, value in written.items():
            current = data.get(key)
            if isinstance(value, list):
                if _as_list(current) != value:
                    return True
            elif isinstance(value, bool):
                if bool(current) != value:
                    return True
            elif current != value:
                return True
        return _pay_changes(data, payload)

    def _owner_changes(
        self, company_id: str, payload: typing.Mapping[str, typing.Any]
    ) -> list[str]:
        """The ownership edges the upload would draw and the site has not, and
        the ones whose stake it would write or whose end it would take off.

        An owner the site does not hold a node for is skipped by the ingest
        rather than created, so it is not a change: the register names 238
        companies as shareholders that koryta.pl does not track, and a TERYT
        the region ingest has not reached yet resolves to nothing.

        A former owner is a change only where the pair has no edge: the ingest
        ends no owner the site shows, however the register reads.
        """
        shares = _shares(payload.get("owner_shares"))
        owners = self._owner_nodes(
            payload.get("owners"),
            payload.get("owner_teryts"),
            payload.get("owner_skarb_panstwa"),
            payload.get("owner_bodies"),
        )
        reasons = []
        for source, key in owners.items():
            stored = self.edges.get((source, company_id, "owns"))
            if not stored:
                reasons.append(NEW_OWNER)
            elif key and _ended(stored):
                reasons.append(OWNER_BACK)
            elif key and (reason := _stake_change(stored, shares.get(key))):
                reasons.append(reason)
        for former in _as_list(payload.get("former_owners")):
            body = former.get("body")
            nodes = self._owner_nodes(
                [former["krs"]] if former.get("krs") else [],
                [former["teryt"]] if former.get("teryt") else [],
                body == SKARB_PANSTWA,
                [body] if body else [],
            )
            for source, key in nodes.items():
                if key and source not in owners and not self._owns(source, company_id):
                    reasons.append(NEW_FORMER_OWNER)
        return reasons

    def _founder_changes(
        self, company_id: str, payload: typing.Mapping[str, typing.Any]
    ) -> list[str]:
        """The founder edges the upload would draw and the site has not.

        A founder is drawn as an `owns` edge marked `founder`, so any `owns`
        edge between the pair already carries it: the ingest finds that one and
        writes nothing, and the same goes for an owner listed as a founder too.
        """
        sources = self._owner_nodes(
            payload.get("founders"),
            payload.get("founder_teryts"),
            payload.get("founder_skarb_panstwa"),
        )
        return [NEW_FOUNDER for source in sources if not self._owns(source, company_id)]

    def _owner_nodes(
        self,
        krss: typing.Any,
        teryts: typing.Any,
        skarb_panstwa: typing.Any,
        bodies: typing.Any = None,
    ) -> dict[str, str | None]:
        """The site's nodes behind a payload's owners, each once, in order,
        with the name the payload gives the owner - or None on a powiat that
        only stands in for its gmina, onto which the ingest writes nothing of
        the gmina's.

        `drawOwner` keeps its own set of the ids a request has already added,
        because nothing is committed until the end and a payload naming one
        owner twice would otherwise write the link twice over.
        """
        sources: dict[str, str | None] = {}
        for owner_krs in _as_list(krss):
            owner_id = self.companies.get(str(owner_krs))
            if owner_id:
                sources.setdefault(owner_id, str(owner_krs))
        for body in [*([SKARB_PANSTWA] if skarb_panstwa else []), *_as_list(bodies)]:
            body_id = OWNER_BODY_NODES.get(str(body))
            if body_id in self.node_ids:
                sources.setdefault(str(body_id), str(body))
        stand_ins = []
        for owner_teryt in map(str, _as_list(teryts)):
            if region_id := self._region(owner_teryt):
                sources.setdefault(region_id, owner_teryt)
            elif region_id := self._region_by_teryt(owner_teryt):
                stand_ins.append(region_id)
        for region_id in stand_ins:
            sources.setdefault(region_id, None)
        return sources

    def _owns(self, source: str, company_id: str) -> bool:
        return self._edge_exists(source, company_id, "owns")

    def _seat_changes(
        self, company_id: str, payload: typing.Mapping[str, typing.Any]
    ) -> list[str]:
        """Whether the company's registered seat would be drawn.

        Three ways it would not, each one the ingest's: the TERYT resolves to no
        region node, a seat in a *different* region is already stored - a
        disagreement the ingest reports and refuses to act on - or the pair
        already carries an `owns` edge, which is what a seat written before the
        `owns`/`seat` split looks like until `split-seat-edges.ts` retypes it.
        """
        teryt = payload.get("teryt_code")
        if not teryt:
            return []
        region_id = self._region_by_teryt(str(teryt))
        if region_id is None:
            return []
        if self._seat_elsewhere(company_id, region_id):
            return []
        if self._edge_exists(region_id, company_id, "seat"):
            return []
        if self._edge_exists(region_id, company_id, "owns"):
            return []
        return [NEW_SEAT]

    def _edge_exists(self, source: str, target: str, edge_type: str) -> bool:
        """`findEdge`: any edge asserting this, removed ones included.

        A removed edge still counts, because the ingest looks it up the same
        way and would not write a second one beside it. The seat check is the
        one place that reads `deleted`, and it does so itself.
        """
        return bool(self.edges.get((source, target, edge_type)))

    def _seat_elsewhere(self, company_id: str, region_id: str) -> str | None:
        """The region already recorded as this company's seat, if another one.

        See `findSeatFromAnotherRegion`. A seat an admin has removed is not a
        competing claim - it is one they have already ruled on.
        """
        for stored in self.seats.get(company_id, []):
            if stored.get("deleted") == 1:
                continue
            source = stored.get("source")
            if source and source != region_id:
                return str(source)
        return None

    def _region_by_teryt(self, teryt: str) -> str | None:
        """`findRegionByTeryt`: the exact code, then the powiat above it.

        Each tried as a document id first and as a `teryt` field second, which
        is what the ingest does - the region pipeline mints `teryt<code>`, but
        a region node written before it carries the code as a field only.
        """
        return self._region(teryt) or self._region(teryt[:4])

    def _region(self, code: str) -> str | None:
        node_id = f"teryt{code}"
        return node_id if node_id in self.node_ids else self.regions.get(code)

    def _employment_changes(
        self,
        matcher: "_EdgeMatcher",
        person_id: str,
        payload: typing.Mapping[str, typing.Any],
    ) -> list[Change]:
        reasons: list[Change] = []
        for company in _rows(payload.get("companies")):
            started = day_of(company.get("start"))
            krs = company.get("krs")
            company_id = self.companies.get(str(krs)) if krs else None
            if company_id is None:
                # The ingest writes the rest of the person and leaves this job
                # out (`unplacedEmployments`), and the uploader creates the
                # company and posts the person again, which places it. A write,
                # then, unlike a candidacy the ingest cannot place: sending the
                # payload is what makes the company. Until 2026-10-14 the
                # ingest answered 404 and wrote nothing of the person instead;
                # the reason is the same either way, since the uploader made
                # the company and sent them again then too.
                reasons.append((MISSING_COMPANY, started))
                continue
            edge: Edge = {
                "type": "employed",
                "name": company.get("role"),
                "source": person_id,
                "target": company_id,
            }
            if company.get("start"):
                edge["start_date"] = company["start"]
            if company.get("end"):
                edge["end_date"] = company["end"]
            match matcher.place(edge):
                case "same":
                    pass
                case "enriches":
                    # The news is the end, so that is the day it dates from.
                    reasons.append((ENDED_EMPLOYMENT, day_of(company.get("end"))))
                case _:
                    reasons.append((NEW_EMPLOYMENT, started))
        return reasons

    def _mention_changes(
        self,
        matcher: "_EdgeMatcher",
        person_id: str,
        payload: typing.Mapping[str, typing.Any],
    ) -> list[Change]:
        reasons: list[Change] = []
        for url in payload.get("sources") or []:
            article_id = self.articles.get(str(url))
            if article_id is None:
                reasons.append((MISSING_ARTICLE, None))
                continue
            edge: Edge = {
                "source": person_id,
                "target": article_id,
                "type": "mentions",
            }
            if matcher.place(edge) != "same":
                reasons.append((NEW_MENTION, None))
        return reasons

    def _candidacy_changes(
        self,
        matcher: "_EdgeMatcher",
        person_id: str,
        payload: typing.Mapping[str, typing.Any],
    ) -> list[Change]:
        reasons: list[Change] = []
        # How many local runs the payload states each year, as the ingest
        # counts them for `moveMisfiledCandidacy` (`localRunsByYear`).
        local_runs: typing.Counter[str] = Counter(
            str(election.get("election_year"))
            for election in _rows(payload.get("elections"))
            if election.get("election_type") in LOCAL_OFFICES
            or election.get("election_type") == UNNAMED_LOCAL_OFFICE
        )
        # The won ones first, as `placingOrder` in `person.post.ts` places them.
        for election in placing_order(_rows(payload.get("elections"))):
            year = election.get("election_year")
            held = f"{year}-01-01" if year else None
            region_id = self._region_of(election)
            if region_id is _SKIPPED:
                continue
            if region_id is None:
                # The ingest reports this candidacy and writes nothing, so
                # sending the payload for it achieves nothing either. Counted
                # rather than acted on - see `INFORMATIONAL_REASONS`.
                reasons.append((UNRESOLVED_REGION, held))
                continue
            edge = candidacy_edge(person_id, region_id, election)

            if self._misfiled_candidacy(
                matcher, edge, election.get("teryt"), local_runs
            ):
                reasons.append((MOVED_CANDIDACY, held))
                continue
            match matcher.place(edge):
                case "same":
                    pass
                case "enriches":
                    reasons.append((ENRICHED_CANDIDACY, held))
                case _:
                    reasons.append((NEW_CANDIDACY, held))
        return reasons

    def _misfiled_candidacy(
        self,
        matcher: "_EdgeMatcher",
        edge: Edge,
        district_teryt: typing.Any,
        local_runs: typing.Mapping[str, int] | None = None,
    ) -> bool:
        """`moveMisfiledCandidacy`: whether the ingest moves a stored Sejm,
        Senate, European or sejmik candidacy to this one's district rather
        than placing this one.

        A district's run filed under a powiat or a gmina is the candidate's
        home, read as the place by older uploads (`misfiled_run_of` says which
        copy is one). A sejmik run stored there says only „Samorząd”, so it is
        taken only where the payload has no other local run that year
        (`misfiled_sejmik_run_of`): beside a council or mayoral run it could
        be either. The ingest moves the first such copy no row has taken,
        unless the run is already filed in the district.
        """
        position = edge.get("position")
        if not edge.get("start_date"):
            return False
        district = None if district_teryt is None else str(district_teryt)
        stored_runs = self.candidacies.get(str(edge["source"]), [])
        if position in DISTRICT_OFFICES:
            same_run = [stored for stored in stored_runs if is_same_run(stored, edge)]

            def misfiled(stored: dict, teryt: str | None) -> bool:
                return misfiled_run_of(stored, teryt, edge, district)

        elif position == "Sejmik":
            year = str(edge["start_date"])[:4]
            if (local_runs or {}).get(year, 0) != 1:
                return False
            same_run = [
                stored
                for stored in stored_runs
                if field(stored, "start_date") == field(edge, "start_date")
                and (stored.get("position") == "Sejmik" or unnamed_local(stored))
            ]

            def misfiled(stored: dict, teryt: str | None) -> bool:
                return misfiled_sejmik_run_of(stored, teryt, edge, district)

        else:
            return False
        if any(stored.get("target") == edge["target"] for stored in same_run):
            return False
        for stored in same_run:
            edge_id = str(stored.get("id"))
            if edge_id in matcher.claimed:
                continue
            if not misfiled(stored, self.region_teryts.get(str(stored.get("target")))):
                continue
            matcher.claimed[edge_id] = edge_identity(edge)
            return True
        return False

    def _region_of(self, election: typing.Mapping[str, typing.Any]):
        """The region node a candidacy hangs off, or why there is none.

        `_SKIPPED` for the elections the ingest is content to drop, `None` for
        the ones it raises on.
        """
        teryt = election.get("teryt")
        if not teryt:
            for position, year in ALLOWED_MISSING_REGION:
                if position == election.get("election_type") and (
                    year is None or year == str(election.get("election_year"))
                ):
                    return _SKIPPED
            return None
        return self.regions.get(str(teryt))


def candidacy_edge(
    person_id: str, region_id: typing.Any, election: typing.Mapping[str, typing.Any]
) -> Edge:
    """The election edge `createElection` would write for a payload's
    candidacy."""
    edge: Edge = {
        "source": person_id,
        "target": region_id,
        "type": "election",
        "name": "kandydatura",
        "position": election.get("election_type"),
    }
    if election.get("party"):
        edge["party"] = election["party"]
    if election.get("committee"):
        edge["committee"] = election["committee"]
    # Only a win, the way `createElection` writes only a win - so the
    # prediction does not count a recorded defeat as something the upload
    # would store.
    if election.get("elected") is True:
        edge["elected"] = True
    # A mandate that ended early and why, and a seat taken over from the list,
    # as `createElection` writes them.
    for name in ("end_date", "end_reason", "seat_from"):
        if field(election, name) is not None:
            edge[name] = election[name]
    # PKW's statements, as `createElection` writes them.
    for name in ("party_member", "supported_by"):
        if election.get(name):
            edge[name] = election[name]
    for name in ("member_parties", "backing_parties"):
        if len(_as_list(election.get(name))):
            edge[name] = _as_list(election.get(name))
    if election.get("election_year"):
        edge["start_date"] = f"{election['election_year']}-01-01"
    return edge


class _SkippedRegion:
    """A candidacy the ingest drops on purpose, told apart from one it fails on."""


_SKIPPED = _SkippedRegion()


class _EdgeMatcher:
    """One payload's worth of edge placement, as `findEdgeOrCreate` does it.

    Both counters exist because a payload routinely states the same thing twice
    - two spells at one company, two 2024 candidacies in one powiat - and the
    ingest reads a repeat as a second fact rather than as a duplicate. Each row
    takes one stored edge - the n-th of a job's identity, the copy a candidacy
    agrees with best (`preferred_copy`) - which is what stops a re-run growing
    the collection while still letting it hold both.
    """

    def __init__(self, snapshot: SiteSnapshot) -> None:
        self.snapshot = snapshot
        self.occurrences: typing.Counter[tuple] = Counter()
        #: Stored edges a row has taken, and the `edge_identity` of the row
        #: that took each. The identity, not just the id, for the reason
        #: `claimedEdgeIds` carries it in `person.post.ts`.
        self.claimed: dict[str, tuple] = {}

    def place(self, edge: Edge) -> str:
        """Whether the site already says this: "same", "enriches" or "new"."""
        identity = edge_identity(edge)
        occurrence = self.occurrences[identity]
        self.occurrences[identity] += 1

        pair = (edge.get("source"), edge.get("target"), edge.get("type"))
        siblings = self.snapshot.edges.get(pair, [])
        may_enrich = semantics(edge.get("type")).enrichable

        same: list[dict] = []
        enrichable: list[dict] = []
        for stored in siblings:
            if edge_identity(stored) == identity:
                # The same episode by everything that says which episode it is,
                # and still possibly missing an annotation this row carries -
                # which is a write. See the same branch in `findEdgeMatches`.
                if may_enrich and (
                    edge_relation(stored, edge, stored_annotations_stand=True)
                    == "enriches"
                ):
                    enrichable.append(stored)
                else:
                    same.append(stored)
                continue
            if not may_enrich or not meets_enrich_floor(stored):
                continue
            match edge_relation(stored, edge, stored_annotations_stand=True):
                case "enriches":
                    enrichable.append(stored)
                case "same":
                    same.append(stored)

        if may_enrich:
            # The copy that is this row's own, as `findEdgeOrCreate` picks it
            # for a type that can be enriched: no position, because which
            # copies count as "same" depends on what the row says.
            copies = [
                (stored, "same")
                for stored in same
                if str(stored.get("id")) not in self.claimed
            ] + [
                (stored, "enriches")
                for stored in enrichable
                if str(stored.get("id")) not in self.claimed
            ]
            chosen = preferred_copy(edge, copies)
            if chosen is None:
                return "new"
            stored, relation = chosen
            self.claimed[str(stored.get("id"))] = identity
            return relation

        # The n-th row of this identity onto the n-th stored edge that says it,
        # out of those no *other* identity has taken. Both halves, and for the
        # two different collisions `findEdgeOrCreate` names: another row's claim
        # excludes an edge, an earlier row of this same identity is already
        # counted by `occurrence`. Subtracting the second twice is what let the
        # ingest write a duplicate.
        unclaimed = [
            stored
            for stored in same
            if self.claimed.get(str(stored.get("id")), identity) == identity
        ]
        # A live copy before a removed one, as `findEdgeMatches` sorts them.
        unclaimed.sort(key=lambda stored: stored.get("deleted") == 1)
        if occurrence < len(unclaimed):
            taken = unclaimed[occurrence]
            self.claimed[str(taken.get("id"))] = identity
            # Matched exactly and still a write: the ingest fills in what the
            # row says about the episode and the edge does not
            # (`fillAnnotations`), on the spare copies past it as well. A
            # payload states each spell once (`one_row_per_spell`), so no other
            # row takes those.
            spell = unclaimed[occurrence:]
            fills = any(fills_annotations(stored, edge) for stored in spell)
            return "enriches" if fills else "same"

        for candidate in enrichable:
            if str(candidate.get("id")) not in self.claimed:
                self.claimed[str(candidate.get("id"))] = identity
                return "enriches"

        return "new"


def _categories_written(stored: dict, categories: list) -> list:
    """The categories the ingest would leave on a node, given the payload's.

    Where a person set them, it keeps their sectors and takes the owner and
    status from the payload (`withRegisterFactsFrom`), so only those can change.
    """
    if stored.get("categoriesSource") != "manual":
        return categories
    return [
        c for c in _as_list(stored.get("categories")) if c not in REGISTER_FACTS
    ] + [c for c in categories if c in REGISTER_FACTS]


def main_party_of(node: typing.Mapping[str, typing.Any]) -> str | None:
    """`mainPartyOf` in frontend/shared/mainParty.ts: the stored main party
    while it is one of the page's parties, else the one its lists leave no
    choice about - the only named party, then the only named connected one,
    then „Inne”."""
    direct = _party_names(node.get("parties"))
    connected = [
        party
        for party in _party_names(node.get("connectedParties"))
        if party not in direct
    ]
    stored = node.get("mainParty")
    if isinstance(stored, str) and (stored in direct or stored in connected):
        return stored
    named = [party for party in direct if party != OTHER_PARTY]
    if named:
        return _sole_named(named)
    named = [party for party in connected if party != OTHER_PARTY]
    if named:
        return _sole_named(named)
    return OTHER_PARTY if direct or connected else None


def main_party_to_learn(
    node: typing.Mapping[str, typing.Any], offered: str | None
) -> str | None:
    """`mainPartyToLearn`: the offered main party where storing it says
    something - one of the page's parties `main_party_of` does not name."""
    if not offered:
        return None
    direct = _party_names(node.get("parties"))
    if offered not in direct and offered not in _party_names(
        node.get("connectedParties")
    ):
        return None
    return None if main_party_of(node) == offered else offered


def _party_names(value: typing.Any) -> list[str]:
    return [
        party for party in _as_list(value) if isinstance(party, str) and party.strip()
    ]


def _sole_named(named: list[str]) -> str | None:
    """The one party these names stand for, SLD and Nowa Lewica being one."""
    keys = {party_key(party) for party in named}
    if len(keys) != 1:
        return None
    (key,) = keys
    return key if key in named else named[0]


def _follow_merges(node: dict, by_id: typing.Mapping[str, dict]) -> dict | None:
    """The page a merged one was folded into, as `resolveMergedNode` follows
    `merged_into`; the node itself where it was not merged, None where the
    chain leads off the export."""
    seen = {str(node.get("id"))}
    while (target := field(node, "merged_into")) is not None:
        if str(target) in seen:
            return node
        seen.add(str(target))
        following = by_id.get(str(target))
        if following is None:
            return None
        node = following
    return node


def _as_list(value: typing.Any) -> list:
    """A list field, with every way of saying "no list" read as an empty one."""
    if isinstance(value, np.ndarray):
        return list(value)
    if isinstance(value, (list, tuple)):
        return list(value)
    return []


def _rows(value: typing.Any) -> list[dict]:
    if value is None or isinstance(value, float):
        return []
    return [row for row in value if isinstance(row, dict)]
