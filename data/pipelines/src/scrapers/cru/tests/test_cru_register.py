"""Reading back what the contracts register answered."""

import math

import pytest

from scrapers.cru.register import (
    CHANGED,
    PUBLISHED,
    STATUS_FAILED,
    STATUS_NOT_FOUND,
    STATUS_OK,
    DetailRead,
    Listing,
    details,
    listings,
    owed,
    read_known,
    read_listing,
)


def a_read(id_umowy: str, at: str, status: str = STATUS_OK, **fields) -> DetailRead:
    body = {"idUmowy": id_umowy} if status == STATUS_OK else None
    return DetailRead(id_umowy, f"{at}T10:00:00+01:00", status, body=body, **fields)


def test_an_answer_survives_the_log_as_it_came(contract):
    read = DetailRead(contract["idUmowy"], "2026-12-30", STATUS_OK, None, "r", contract)

    assert DetailRead.from_line(read.to_line()) == read


def test_half_a_character_cannot_stop_the_log(contract):
    """JSON can carry one, UTF-8 cannot, and a part that fails to write takes
    the rest of its batch with it."""
    contract["szczegolyUmowy"]["przedmiotUmowy"] = "umowa \ud83d"
    read = DetailRead(contract["idUmowy"], "2026-12-30", STATUS_OK, body=contract)

    assert DetailRead.from_line(read.to_line().encode().decode()) == read


def test_a_listing_survives_the_log_as_it_came(row):
    listing = Listing(PUBLISHED, "2026-12-29", "2026-12-30T03:06:00", "run", [row])

    assert Listing.from_bytes(listing.to_bytes()) == listing
    # The same bytes each time, or a write repeated reads as a name used twice.
    assert listing.to_bytes() == listing.to_bytes()


def test_details_come_newest_first(log):
    log.details("run-1", a_read("a", "2026-12-30"), a_read("b", "2026-12-30"))
    log.details("run-2", a_read("c", "2026-12-30"))
    log.details("run-3", a_read("a", "2026-12-31"))

    order = [(read.id_umowy, read.read_at[:10]) for read in details(log)]
    assert order == [
        ("a", "2026-12-31"),
        ("c", "2026-12-30"),
        ("b", "2026-12-30"),
        ("a", "2026-12-30"),
    ]


def test_the_last_answer_is_the_one_known_and_a_failure_is_kept_apart(log):
    log.details(
        "run-1",
        a_read("a", "2026-12-29"),
        a_read("never", "2026-12-29", STATUS_FAILED, error='a "body": in the error'),
    )
    log.details(
        "run-2",
        a_read("a", "2026-12-30", STATUS_FAILED, error="HTTP 503"),
        a_read("gone", "2026-12-30", STATUS_NOT_FOUND),
        a_read("again", "2026-12-30", STATUS_FAILED),
        a_read("again", "2026-12-30"),
    )

    known = read_known(log)

    assert known.answered == {
        "a": "2026-12-29",
        "gone": "2026-12-30",
        "again": "2026-12-30",
    }
    # The one that has waited longest first.
    assert list(known.failed) == ["never", "a"]


def test_the_newest_listing_of_a_day_is_the_one_held(log, row):
    log.listing(PUBLISHED, "2026-12-29", "run-1")
    log.listing(PUBLISHED, "2026-12-29", "run-2", row)
    log.listing(CHANGED, "2026-12-29", "run-1")

    held = listings(log)

    assert set(held) == {(PUBLISHED, "2026-12-29"), (CHANGED, "2026-12-29")}
    assert read_listing(log, held[PUBLISHED, "2026-12-29"]).rows == [row]


@pytest.mark.parametrize(
    "kind, read_on, expected",
    [
        (PUBLISHED, None, True),
        # Listed one day, then published under a later one.
        (PUBLISHED, "2026-12-28", True),
        (PUBLISHED, "2026-12-29", False),
        (CHANGED, None, True),
        (CHANGED, "2026-12-28", True),
        # That day, but before the change or after it? The register does not say.
        (CHANGED, "2026-12-29", True),
        (CHANGED, "2026-12-30", False),
    ],
)
def test_what_a_listing_leaves_to_ask(kind, read_on, expected):
    listing = Listing(kind, "2026-12-29", "", "run", [{"idUmowy": "a"}])

    assert list(owed(listing, {"a": read_on} if read_on else {})) == ["a"] * expected


def test_what_is_asked_about_comes_with_its_worth():
    values = {"free": 0, "small": 148.07, "withheld": None}
    rows = [{"idUmowy": k, "wartoscPrzedmiotuUmowy": v} for k, v in values.items()]
    listing = Listing(PUBLISHED, "2026-12-29", "", "run", rows)

    assert owed(listing, {}) == {"free": 0, "small": 148.07, "withheld": math.inf}
