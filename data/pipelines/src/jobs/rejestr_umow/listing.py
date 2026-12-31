"""Listing every contract the register published, or last changed, on one day.

The register pages through the first 10,000 results of a search and no further,
and a working day has more: 33,997 contracts were published on 2026-12-29. So a
day is cut by the date the contracts were signed, in halves, until each piece
fits. The pieces cover every date, and the register says how many contracts
each search matches, so a piece that lost one shows: the day is then listed
again, and never taken as whole.
"""

from collections.abc import Callable
from dataclasses import dataclass, replace
from datetime import date, datetime, timedelta

from jobs.rejestr_umow.client import NoAnswer, Register
from scrapers.cru.register import CHANGED, FIRST_DAY, KINDS, PUBLISHED, Listing

#: How far into a search's results the register will page.
WINDOW = 10_000

#: Times a day is listed before it is left for the next run. A contract changed
#: again while its day is being listed leaves the list, and moves the rest up.
TRIES = 3

#: The filter behind each kind: its group in the request, and its name there.
FILTERS = {
    PUBLISHED: ("menuGlowne", "dataPublikacji"),
    CHANGED: ("inne", "dataPublikacjiOstatniejZmiany"),
}

VOIVODESHIPS = (
    "DOLNOŚLĄSKIE",
    "KUJAWSKO-POMORSKIE",
    "LUBELSKIE",
    "LUBUSKIE",
    "ŁÓDZKIE",
    "MAŁOPOLSKIE",
    "MAZOWIECKIE",
    "OPOLSKIE",
    "PODKARPACKIE",
    "PODLASKIE",
    "POMORSKIE",
    "ŚLĄSKIE",
    "ŚWIĘTOKRZYSKIE",
    "WARMIŃSKO-MAZURSKIE",
    "WIELKOPOLSKIE",
    "ZACHODNIOPOMORSKIE",
)


class Short(NoAnswer):
    """Fewer contracts came than the register counts."""


class FilterIgnored(RuntimeError):
    """The register no longer filters by a day it used to."""


@dataclass(frozen=True)
class Piece:
    """The contracts of a day signed from `first` to `last`, either end open if
    None, and bought in one voivodeship, or any."""

    first: date | None = None
    last: date | None = None
    voivodeship: str | None = None

    def filters(self, kind: str, day: date) -> dict:
        group, name = FILTERS[kind]
        filters: dict[str, dict] = {group: _between(name, day, day)}
        signed = _between("dataZawarcia", self.first, self.last)
        if signed:
            filters.setdefault("menuGlowne", {}).update(signed)
        if self.voivodeship:
            filters["jsfp"] = {"wojewodztwo": self.voivodeship}
        return filters

    def cut(self, day: date) -> list["Piece"]:
        first, last = self.first or FIRST_DAY, self.last or day
        if first < last:
            middle = first + (last - first) // 2
            return [
                replace(self, last=middle),
                replace(self, first=middle + timedelta(days=1)),
            ]
        if self.voivodeship is None:
            return [replace(self, voivodeship=name) for name in VOIVODESHIPS]
        raise Short(f"{self} of {day} is past {WINDOW} contracts and cannot be cut")


def _between(name: str, first: date | None, last: date | None) -> dict[str, str]:
    ends = {f"{name}Od": first, f"{name}Do": last}
    return {key: day.strftime("%Y.%m.%d") for key, day in ends.items() if day}


def list_day(
    register: Register, kind: str, day: date, run: str, now: Callable[[], datetime]
) -> Listing:
    """The whole listing of a day that is over, or `NoAnswer`."""
    for attempt in range(TRIES):
        rows: dict[str, dict] = {}
        try:
            _read(register, kind, day, Piece(), rows)
            break
        except Short:
            if attempt + 1 == TRIES:
                raise
    return Listing(
        kind=kind,
        day=day.isoformat(),
        listed_at=now().isoformat(timespec="seconds"),
        run=run,
        rows=list(rows.values()),
    )


def _read(
    register: Register, kind: str, day: date, piece: Piece, rows: dict[str, dict]
) -> int:
    """Adds a piece's contracts to `rows`; how many the register counts in it."""
    filters = piece.filters(kind, day)
    page = register.search(filters)
    total = page.total
    if total > WINDOW:
        got = sum(_read(register, kind, day, part, rows) for part in piece.cut(day))
    else:
        found: dict[str, dict] = {}
        asked = 0
        while page.rows:
            found.update((row["idUmowy"], row) for row in page.rows)
            asked += len(page.rows)
            if asked >= total:
                break
            page = register.search(filters, asked)
        rows.update(found)
        got = len(found)
    if got < total:
        raise Short(f"{kind} {day}, {piece}: {got} of {total} contracts")
    return total


def check_filters(register: Register, today: date) -> None:
    """Fails unless the register still filters by both days.

    It ignores a filter it does not know, and answers with everything it holds:
    after a rename, every day would list the whole register. Nothing can have
    been published or changed next week, so there any contract is a sign of it.
    """
    ahead = today + timedelta(days=7)
    for kind in KINDS:
        total = register.search(Piece().filters(kind, ahead)).total
        if total:
            raise FilterIgnored(f"{FILTERS[kind]}: {total} contracts on {ahead}")
