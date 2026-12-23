"""From a decision or a table's row to the candidacies it changes, dated.

An event is one candidacy's mandate ending (`ended`), or a candidacy that lost
at the election taking a seat over from the list (`took_over`). One change is
told several times - the komisarz's decision stating the end, the one filling
the seat, the delegatura's table - so `merge` keeps one event per candidacy and
side, dated by the most precise of them.
"""

from collections.abc import Iterable
from dataclasses import dataclass, replace
from datetime import date

from scrapers.kbw.decisions import (
    OTHER_OFFICE,
    filled_by,
    is_table,
    names_apart,
    read_decision,
    reason_beside,
    reason_of,
    role_at,
    states_changes,
)
from scrapers.kbw.match import (
    COUNCILS,
    ELECTION_DAYS,
    OFFICES,
    TERM_ENDS,
    Candidacy,
    Places,
    Pool,
    by_vote,
    roles,
    settle,
    term_year,
)
from scrapers.kbw.tables import Row
from scrapers.kbw.text import first_date, fold

ENDED = "ended"
TOOK_OVER = "took_over"

#: How a day was learnt, most precise first: the day a mandate ended on, as
#: its decision states it („wygaśnięcie z dniem…”); the decision's own day; a
#: table's date for it; the day of the decision a later one cites; a date
#: standing next to the name in a list of changes.
DAY_KINDS = ("effective", "decided", "table", "cited", "listed")

#: A decision naming this many candidacies is a list of changes, not one
#: change: who is on which side comes from the election, not the wording.
_LIST = 3
_MAYORS = ("wojt", "burmistrz", "prezydent")


@dataclass(frozen=True)
class Event:
    candidacy: Candidacy
    role: str
    day: date | None
    day_kind: str
    reason: str | None
    source: str


def decision_events(
    text: str,
    source: str,
    woj: str,
    section_year: int,
    pool: Pool,
    places: Places,
    common: frozenset[str],
) -> list[Event]:
    """The events one decision's text states."""
    if not states_changes(text):
        return []
    text = names_apart(text)
    decision = read_decision(text)
    # Of a council elected before the terms read.
    if decision.term and decision.term < min(ELECTION_DAYS):
        return []
    year = (
        decision.term
        if decision.term in ELECTION_DAYS
        else term_year(decision.decided, section_year)
    )
    # Somebody elected councillor and mayor at once stood for both in one
    # place: which mandate the decision is about tells the two apart.
    offices = {"council": COUNCILS, "mayor": OFFICES - COUNCILS}.get(
        decision.about or "", OFFICES
    )
    if decision.about == "council" and decision.council:
        offices = decision.council
    hits = settle(
        pool.named(text, woj, [year], places, offices, common),
        won=True if decision.ended and not decision.took_over else None,
    )
    folded = fold(text)
    # Who let the seat pass to the next on the list neither left nor came in.
    hits = [hit for hit in hits if role_at(folded, hit.position) != "waived"]
    if not hits:
        return []
    listing = len(hits) >= _LIST or is_table(folded)
    if listing:
        # Not a winner whom a list says came in, which was after a later vote; nor a
        # mayor who lost, who came in so too or left.
        sided = [
            (hit, by_vote(hit))
            for hit in hits
            if not (hit.candidacy.won and filled_by(folded, hit.position))
            and (hit.candidacy.won or hit.candidacy.office in COUNCILS)
        ]
    else:
        sided = roles(text, hits, ended=decision.ended, took_over=decision.took_over)
    positions = [hit.position for hit in hits]
    out = []
    for hit, role in sided:
        beside = reason_beside(folded, hit.position, positions)
        if listing:
            day, kind, reason = None, "listed", None
            if role == ENDED and len(hits) < _LIST:
                reason = beside
        elif role == ENDED:
            if decision.effective:
                day, kind = decision.effective, "effective"
            elif not decision.took_over:
                day, kind = decision.decided, "decided"
            else:
                day, kind = decision.expiry_decided, "cited"
            reason = decision.reason
            if len(hits) > 1 and not decision.took_over:
                reason = beside or reason
        else:
            day, kind, reason = decision.decided, "decided", None
        out.append(Event(hit.candidacy, role, day, kind, reason, source))
    return out


def _named_in(cell: str, hits: list) -> list:
    """The hits whose name stands in `cell`, which leads the text matched."""
    end = len(fold(cell))
    return [hit for hit in hits if hit.position < end]


def row_events(
    row: Row,
    source: str,
    woj: str,
    section_year: int,
    pool: Pool,
    places: Places,
    common: frozenset[str],
) -> list[Event]:
    """The events one row of a delegatura's table states."""
    context = " ".join(
        part for part in (row.council, row.district, row.committee) if part
    )
    mayor = fold(row.council).startswith(_MAYORS)
    offices = OFFICES - COUNCILS if mayor else COUNCILS
    if not row.ended_name and not row.took_over_name:
        day = first_date(row.text)
        year = term_year(day, section_year)
        hits = settle(pool.named(row.text, woj, [year], places, offices, common))
        return [
            Event(
                hit.candidacy,
                ENDED if hit.candidacy.won else TOOK_OVER,
                None,
                "listed",
                None,
                source,
            )
            for hit in hits
        ]
    out = []
    ended_day = first_date(row.ended_when) if row.ended_when else None
    took_day = first_date(row.took_over_when) if row.took_over_when else None
    year = term_year(ended_day or took_day, section_year)
    sides = [(ENDED, row.ended_name, ended_day)]
    if not row.by_election and not mayor:
        sides.append((TOOK_OVER, row.took_over_name, took_day))
    for role, name, day in sides:
        if not name or name == context:
            continue
        # The name first: a committee's words before it would silence it.
        text = f"{name} | {context}"
        named = pool.named(text, woj, [year], places, offices, common)
        hits = _named_in(name, settle(named, won=role == ENDED))
        if len(hits) != 1:
            continue
        reason = (
            (reason_of(row.reason) or reason_of(row.ended_when))
            if role == ENDED
            else None
        )
        out.append(
            Event(
                hits[0].candidacy,
                role,
                day,
                "table" if day else "listed",
                reason,
                source,
            )
        )
    return out


@dataclass(frozen=True)
class Change:
    """What the site is told of one candidacy's seat."""

    candidacy: Candidacy
    role: str
    day: date | None
    day_kind: str | None
    reason: str | None
    sources: tuple[str, ...]


def in_term(event: Event) -> Event:
    """The event, undated where its day is not in the term its seat was won
    for: a scan without its heading gives the day of the act it cites, 5
    January 2011 for the Kodeks wyborczy."""
    vote = ELECTION_DAYS[event.candidacy.election_year]
    last_day = TERM_ENDS.get(event.candidacy.election_year, date.max)
    if event.day is None:
        return event
    # A seat won beside a mayor's ends on the vote day; none is taken over then.
    begun = event.day > vote or (event.day == vote and event.role == ENDED)
    if begun and event.day <= last_day:
        return event
    return replace(event, day=None)


def merge(events: Iterable[Event]) -> list[Change]:
    """One change per candidacy and side, dated by its most precise event and
    given the reason of the most precise one that names it."""
    grouped: dict[tuple, list[Event]] = {}
    for event in map(in_term, events):
        grouped.setdefault((event.candidacy.key, event.role), []).append(event)
    changes = {}
    for side, group in grouped.items():
        ranked = sorted(
            group, key=lambda e: (e.day is None, DAY_KINDS.index(e.day_kind))
        )
        best = ranked[0]
        # One that names the office before one that does not.
        reasons = sorted(
            (e.reason for e in ranked if e.reason), key=lambda r: r == OTHER_OFFICE
        )
        reason = reasons[0] if reasons else None
        changes[side] = Change(
            candidacy=best.candidacy,
            role=best.role,
            day=best.day,
            day_kind=best.day_kind if best.day else None,
            reason=reason,
            sources=tuple(sorted({e.source for e in group})),
        )
    return [
        change
        for (run, _), change in changes.items()
        if not _the_other_ones(change, changes.get((run, TOOK_OVER)))
    ]


def _the_other_ones(change: Change, takeover: Change | None) -> bool:
    """Whether the change happened to the other councillor its decision names:
    one filling a seat names who left it too, and the wording does not always
    tell them apart. Who won the vote has no seat to take over from the list,
    and who came in from it has not left on that day or before."""
    if change.role == TOOK_OVER:
        return change.candidacy.won is True
    return (
        change.candidacy.won is not True
        and takeover is not None
        and change.day is not None
        and takeover.day is not None
        and change.day <= takeover.day
    )
