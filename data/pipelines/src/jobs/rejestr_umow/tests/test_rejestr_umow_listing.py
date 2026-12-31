"""Listing a day whole, however many contracts it has."""

from datetime import date, datetime

import pytest

from jobs.rejestr_umow import listing
from jobs.rejestr_umow.client import Register
from jobs.rejestr_umow.listing import FilterIgnored, Short, check_filters, list_day
from jobs.rejestr_umow.tests.conftest import Contract, Site
from scrapers.cru.register import CHANGED, PUBLISHED

DAY = date(2026, 12, 29)


def listed(site: Site, kind: str = PUBLISHED, day: date = DAY) -> list[str]:
    register = Register(0, 0, site, sleep=lambda seconds: None)  # type: ignore[arg-type]
    now = lambda: datetime.fromisoformat("2026-12-30T03:05:00+01:00")  # noqa: E731
    return [row["idUmowy"] for row in list_day(register, kind, day, "run", now).rows]


def contracts(n: int, **fields) -> list[Contract]:
    start = len(fields.pop("after", []))
    return [Contract(f"c{start + i}", "2026-12-29", **fields) for i in range(n)]


@pytest.fixture
def small_window(monkeypatch) -> int:
    monkeypatch.setattr(listing, "WINDOW", 60)
    return 60


def test_a_day_is_read_page_after_page():
    site = Site(contracts(120) + [Contract("other", "2026-12-28")])

    assert sorted(listed(site)) == sorted(c.id for c in contracts(120))
    assert len(site.searches) == 3


def test_a_day_nobody_published_on_is_whole_and_empty():
    assert listed(Site([])) == []


def test_the_changed_are_listed_by_their_last_change():
    site = Site(
        [
            Contract("changed", "2026-08-01", changed="2026-12-29"),
            Contract("changed later", "2026-08-01", changed="2026-12-30"),
            Contract("published", "2026-12-29"),
        ]
    )

    assert listed(site, CHANGED) == ["changed"]


def test_a_day_past_the_window_is_cut_and_loses_nothing(small_window):
    signed_on = {
        "2026-07-01": 60,
        "2026-09-10": 60,
        "2026-09-11": 60,
        "2026-12-29": 50,
        "2026-12-30": 1,  # a slip of the pen: signed after it was published
    }
    many = [
        Contract(f"{signed}-{i}", "2026-12-29", signed=signed)
        for signed, n in signed_on.items()
        for i in range(n)
    ]
    site = Site(many, window=small_window)

    assert sorted(listed(site)) == sorted(c.id for c in many)


def test_a_signing_day_past_the_window_is_cut_by_voivodeship(small_window):
    many = [
        Contract(f"{name}-{i}", "2026-12-29", signed="2026-12-01", voivodeship=name)
        for name in ("ŁÓDZKIE", "ŚLĄSKIE")
        for i in range(55)
    ]

    assert sorted(listed(Site(many, window=small_window))) == sorted(c.id for c in many)


def test_a_cut_that_misses_a_contract_is_not_taken_as_whole(small_window):
    # Published by a body in no voivodeship the register names.
    many = contracts(61, signed="2026-12-01")
    many[0].voivodeship = "ZAGRANICA"

    with pytest.raises(Short, match="60 of 61"):
        listed(Site(many, window=small_window))


def test_a_contract_that_slipped_between_pages_is_found_the_second_time():
    many = contracts(120)
    site = Site(many, slips={"c70"})

    assert sorted(listed(site)) == sorted(c.id for c in many)
    assert len(site.searches) == 6


def test_a_filter_the_register_ignores_stops_the_run():
    """Every day would list the whole register, under that day's name."""
    ok = Site(contracts(3))
    renamed = Site(contracts(3), ignores={"inne"})

    def check(site: Site) -> None:
        check_filters(Register(0, 0, site), date(2026, 12, 31))  # type: ignore[arg-type]

    check(ok)
    with pytest.raises(FilterIgnored, match="dataPublikacjiOstatniejZmiany"):
        check(renamed)
