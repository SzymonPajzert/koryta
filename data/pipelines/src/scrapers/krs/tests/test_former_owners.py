"""A company sold by the public names its former owner, with the day it left,
and stays private - see `CompaniesKRS.add_former_owners`."""

from collections.abc import Sequence
from itertools import zip_longest

import pytest
from pandas import DataFrame

from entities.company import KRS
from scrapers.krs.list import FORMERLY_PRIVATE, GROUPS_OWN, CompaniesKRS
from scrapers.krs.odpis_holdings import Holdings, Span
from scrapers.krs.tests.test_struck_off_owners import (
    NO_POSTAL_CODES,
    ORLEN,
    feed,
    holding,
    org,
    pomorskie,
)
from scrapers.map.jst import SKARB_PANSTWA

GRUPA_LOTOS = "0000106150"
#: UNIMOT TERMINALE, LOTOS's and then Orlen's terminal company.
TERMINALE = "0000102608"
BUYER = "0000386590"
GMINA = "GMINA MIASTA GDAŃSKA"


def holdings(
    *owners: list[Span], capital: float = 1000, krs: Sequence[str | None] = ()
) -> Holdings:
    """TERMINALE's owners, each by its shares over the entries and the KRS
    number printed of it, None for none."""
    listed: list[dict[str, Sequence[Span]]] = [
        {
            "listed": [(shares[0][0], shares[-1][1], True)],
            "krs": [(shares[0][0], shares[-1][1], number)],
            "shares": shares,
            "whole": [],
        }
        for shares, number in zip_longest(owners, krs)
    ]
    return Holdings(TERMINALE, [(1, None, capital)], listed)


#: Whoever is struck out, one listed owner has it all.
SOLD = holdings([(1, None, 1000)])


def listed(
    name: str,
    added: str,
    removed: str | None = None,
    day: str | None = None,
    role: str = "wspolnik",
    krs: str = TERMINALE,
    since: str | None = None,
) -> dict:
    """An owner's row in `KrsOdpisSeats`: the entries that listed it and struck
    it out, and their days."""
    return {
        "krs": krs,
        "role": role,
        "surname": name,
        "entry_added": added,
        "date_added": since,
        "entry_removed": removed,
        "date_removed": day,
        "stated_on": "2026-11-19",
    }


def sold(
    *rows: dict,
    feeds=(),
    public=(ORLEN, GRUPA_LOTOS),
    held: Holdings | None = SOLD,
    wholly_listed=(),
    struck_off_on=(),
) -> CompaniesKRS:
    """The pipeline once it is settled who is public, with the former owners.

    `held` is what TERMINALE's odpis pełny gives of the shares, or None where
    it does not read, and `wholly_listed` the companies whose owners of today
    hold the whole.
    """
    pipeline = CompaniesKRS()
    pipeline.wholly_listed.update(wholly_listed)
    pipeline.struck_off_on.update(struck_off_on)
    pipeline.jst_index = pomorskie()
    everybody = (feed("0000000001", "aktualne"), [org(k) for k in (TERMINALE, *public)])
    for blob_name, items in (everybody, *feeds):
        pipeline.process_rejestrio_blob(blob_name, items, NO_POSTAL_CODES)
    seeds = pipeline.compute_public_krss(
        {krs: KRS(krs, {"SPOLKI_SKARBU_PANSTWA"}) for krs in public}
    )
    pipeline.propagate_is_public(seeds, pipeline.build_parent_to_children())
    pipeline.add_former_owners(
        DataFrame.from_records(list(rows)),
        lambda krss: {krs: held for krs in krss if held is not None},
    )
    return pipeline


def held_until(owner: str, day: str, owned: str = TERMINALE) -> tuple[str, list[dict]]:
    """`owner`'s historical feed, with `owned` on it until `day`."""
    child = org(owned, holding("PASYWNY", "2004-01-01", day))
    return feed(owner, "historyczne"), [child]


def former(pipeline: CompaniesKRS) -> list[tuple[str | None, str | None]]:
    owners = pipeline.companies[TERMINALE].former_parents
    return [(owner.krs or owner.teryt, owner.until) for owner in owners]


def test_a_gmina_that_sold_its_stake_is_a_former_owner():
    pipeline = sold(listed(GMINA, "1", "20", "2014-03-07"), listed("KOWALSKI", "20"))

    assert former(pipeline) == [("2261011", "2014-03-07")]


def test_the_company_stays_private_and_nobody_reads_it_as_an_owner():
    pipeline = sold(listed(GMINA, "1", "20", "2014-03-07"), listed("KOWALSKI", "20"))

    company = pipeline.companies[TERMINALE]
    assert not company.is_public
    assert company.parents == []


def test_an_owner_the_new_capital_left_under_ten_per_cent_has_not_sold():
    """The entry that struck the gmina out raised the capital: its 100 PLN are
    now with nobody the register lists."""
    rows = [listed(GMINA, "1", "20", "2008-10-17"), listed("KOWALSKI", "1")]
    kept = holdings([(1, 20, 100)], [(1, 20, 900), (20, None, 9900)])
    kept.capital = [(1, 20, 1000), (20, None, 10000)]

    assert former(sold(*rows, held=kept)) == []


@pytest.mark.parametrize(
    "held", [None, holdings([(1, 20, 300)], [(1, None, None)])], ids=["none", "unread"]
)
def test_without_the_figures_the_owners_of_today_have_to_hold_the_whole(held):
    rows = [listed(GMINA, "1", "20", "2014-03-07"), listed("KOWALSKI", "20")]

    assert former(sold(*rows, held=held)) == []
    assert former(sold(*rows, held=held, wholly_listed=[TERMINALE])) == [
        ("2261011", "2014-03-07")
    ]


def test_a_gmina_told_only_by_its_powiat_is_left_out():
    """Two gminy called Kołobrzeg, in one powiat: the name says it is one of
    them, and the powiat owned nothing."""
    rows = [
        listed("GMINA KOŁOBRZEG", "1", "20", "2014-03-07"),
        listed("KOWALSKI", "20"),
    ]

    assert former(sold(*rows)) == []


def test_two_ministers_of_the_treasury_are_one_owner_until_the_last_left():
    pipeline = sold(
        listed("SKARB PAŃSTWA - MINISTER GOSPODARKI", "1", "9", "2003-12-01"),
        listed("MINISTERSTWO SKARBU PAŃSTWA", "9", "31", "2012-01-09"),
        listed("KOWALSKI", "31"),
    )

    assert former(pipeline) == [(SKARB_PANSTWA, "2012-01-09")]


def test_companies_come_off_the_feeds_the_first_to_leave_first():
    pipeline = sold(
        listed("GRUPA LOTOS SPÓŁKA AKCYJNA", "1", "108", "2022-10-19"),
        listed("POLSKI KONCERN NAFTOWY ORLEN", "108", "111", "2023-06-01"),
        listed("UNIMOT INVESTMENTS", "111"),
        feeds=[held_until(ORLEN, "2023-06-01"), held_until(GRUPA_LOTOS, "2022-10-19")],
    )

    assert former(pipeline) == [
        (GRUPA_LOTOS, "2022-10-19"),
        (ORLEN, "2023-06-01"),
    ]


def test_the_next_sole_shareholder_bears_out_the_one_before():
    """UNIMOT TERMINALE's odpis has no row of Grupa Lotos's."""
    pipeline = sold(
        listed(
            "POLSKI KONCERN NAFTOWY ORLEN",
            "108",
            "111",
            "2023-06-01",
            role="jedyny_akcjonariusz",
            since="2022-10-19",
        ),
        listed("UNIMOT INVESTMENTS", "111", role="jedyny_akcjonariusz"),
        feeds=[held_until(ORLEN, "2023-06-01"), held_until(GRUPA_LOTOS, "2022-10-19")],
    )

    assert former(pipeline) == [
        (GRUPA_LOTOS, "2022-10-19"),
        (ORLEN, "2023-06-01"),
    ]


def test_an_owner_that_changed_its_legal_form_has_not_left():
    """Hyperion became an S.A., under a KRS number of its own."""
    pipeline = sold(
        listed(
            "ORLEN SPÓŁKA Z OGRANICZONĄ ODPOWIEDZIALNOŚCIĄ", "1", "12", "2006-08-24"
        ),
        listed("ORLEN SPÓŁKA AKCYJNA", "12", "21", "2009-09-30"),
        listed("KOWALSKI", "21"),
        feeds=[held_until(ORLEN, "2006-08-24")],
    )

    assert former(pipeline) == []


def test_a_feed_the_odpis_does_not_bear_out_names_nobody():
    """Neither the day nor, for a private owner, the interest is there."""
    rows = [
        listed("POLSKI KONCERN NAFTOWY ORLEN", "1", "111", "2023-06-01"),
        listed("UNIMOT INVESTMENTS", "111"),
    ]

    assert former(sold(*rows, feeds=[held_until(ORLEN, "2020-01-01")])) == []
    assert former(sold(*rows, feeds=[held_until(BUYER, "2023-06-01")])) == []


def test_an_owner_whose_last_departure_is_unclear_is_left_out():
    """It came back after the day the odpis bears out."""
    pipeline = sold(
        listed("ORLEN", "1", "20", "2014-03-07"),
        listed("KOWALSKI", "20"),
        feeds=[held_until(ORLEN, "2014-03-07"), held_until(ORLEN, "2020-05-05")],
    )

    assert former(pipeline) == []


@pytest.mark.parametrize(
    ("successor", "expected"),
    [
        # Handed over in one entry.
        (listed("ORLEN", "8", role="jedyny_akcjonariusz"), [("2261011", "2010-05-04")]),
        # No longer the only shareholder, which may leave it with most of them.
        (listed("KOWALSKI", "20", role="jedyny_akcjonariusz"), []),
    ],
)
def test_a_sole_shareholder_has_to_hand_over_to_another(successor, expected):
    pipeline = sold(
        listed(GMINA, "1", "8", "2010-05-04", role="jedyny_akcjonariusz"), successor
    )

    assert former(pipeline) == expected


@pytest.mark.parametrize(
    "rows",
    [
        # Still listed.
        [listed(GMINA, "1"), listed("KOWALSKI", "20")],
        # Nobody after it: the odpis does not say the company was sold.
        [listed(GMINA, "1", "20", "2014-03-07")],
        # An entry the odpis gives no day for.
        [listed(GMINA, "1", "20", None), listed("KOWALSKI", "20")],
    ],
)
def test_an_owner_the_odpis_does_not_say_left_is_not_a_former_one(rows):
    assert former(sold(*rows)) == []


#: The gmina had it to entry 20, somebody else from then on, and to entry 30
#: where the test has a third.
PASSED_ON = [(1, 20, 1000)], [(20, None, 1000)]


@pytest.mark.parametrize("then", [(), (listed("NOWAK", "30"),)], ids=["last", "later"])
@pytest.mark.parametrize(
    ("holder", "expected"),
    [
        ("WOJEWÓDZTWO POMORSKIE", []),
        ("KRAJOWY OŚRODEK WSPARCIA ROLNICTWA", []),
        # ORLEN, as `org` names it. The feeds do not say it had the company.
        (f'"SPÓŁKA {ORLEN}" SPÓŁKA AKCYJNA', []),
        ("KOWALSKI", [("2261011", "2014-03-07")]),
    ],
)
def test_a_company_a_public_holder_had_next_was_not_sold(holder, expected, then):
    """PKS w Biłgoraju went from the Treasury to the voivodeship."""
    pipeline = sold(
        listed(GMINA, "1", "20", "2014-03-07"),
        listed(holder, "20", "30", "2019-05-31"),
        *then,
        # Nothing says that whoever left by entry 30 had sold.
        held=holdings([(1, 20, 1000)], [(20, 30, 1000)], [(30, None, None)]),
    )

    assert former(pipeline) == expected


@pytest.mark.parametrize(
    ("holder", "expected"),
    [
        ("WOJEWÓDZTWO POMORSKIE", []),
        # One of two gminy of its powiat called so, and a public body.
        ("GMINA KOŁOBRZEG", []),
        ("BANK GOSPODARSTWA KRAJOWEGO", []),
        # A company, told by the feed below.
        ("ORLEN", []),
        ("NOWAK", [("2261011", "2014-06-05")]),
    ],
)
def test_a_public_owner_that_kept_its_shares_may_be_there_still(holder, expected):
    """GRABINEX: Spółka Restrukturyzacji Kopalń fell under 10% in 2004, as ARP
    paid in, and still has its shares. ARP sold its own in 2014."""
    held = holdings([(1, 10, 900), (10, 20, 1900)], [(1, 10, 100)], [(20, None, 1900)])
    held.capital = [(1, 10, 1000), (10, None, 2000)]
    pipeline = sold(
        listed(GMINA, "1", "20", "2014-06-05"),
        listed(holder, "1", "10", "2004-08-09"),
        listed("KOWALSKI", "20"),
        feeds=[held_until(ORLEN, "2004-08-09")] if holder == "ORLEN" else (),
        held=held,
    )

    assert former(pipeline) == expected


@pytest.mark.parametrize(
    ("number", "expected"),
    [(ORLEN, 0), (BUYER, 1), *[(own, 0) for own in sorted(GROUPS_OWN)]],
)
def test_the_number_on_the_odpis_tells_the_next_holder(number, expected):
    """Not its name: another public company may be called the same."""
    pipeline = sold(
        listed(GMINA, "1", "20", "2014-03-07"),
        listed(f"SPÓŁKA {GRUPA_LOTOS}", "20"),
        held=holdings(*PASSED_ON, krs=[None, number]),
    )

    assert len(former(pipeline)) == expected


@pytest.mark.parametrize(
    ("came", "public_until", "expected"),
    [
        # UNIMOT BITUMEN went to Lotos's terminals, ORLEN's for half a year more.
        ("2014-03-07", "2015-06-01", []),
        ("2014-03-07", "2013-01-01", [("2261011", "2014-03-07")]),
        # ISD HUTA CZĘSTOCHOWA's later owners were privatised after it was, and
        # before they came.
        ("2016-06-12", "2015-06-01", [("2261011", "2014-03-07")]),
    ],
)
def test_a_holder_still_public_when_it_came_only_took_the_company_over(
    came, public_until, expected
):
    pipeline = sold(
        listed(GMINA, "1", "20", "2014-03-07"),
        listed("KOWALSKI", "20", "25", came),
        listed(f"SPÓŁKA {BUYER}", "25", since=came),
        feeds=[held_until(ORLEN, public_until, owned=BUYER)],
    )

    assert former(pipeline) == expected


def test_a_holder_is_told_by_a_number_it_had_before():
    """PETROTEL's TELEFONIA DIALOG, KGHM's until 2012, under another number
    from then on."""
    dialog: dict[str, Sequence[Span]] = {
        "listed": [(20, 25, True), (25, 30, True)],
        "krs": [(20, 25, BUYER), (25, 30, "0000419488")],
        "shares": [(20, 30, 1000)],
        "whole": [],
    }
    held = holdings([(1, 20, 1000)], [(30, None, 1000)])
    held.owners = [*held.owners, dialog]
    pipeline = sold(
        listed(GMINA, "1", "20", "2009-02-11"),
        listed("DIALOG", "25", "30", "2018-02-16", since="2012-06-29"),
        listed("KOWALSKI", "30"),
        feeds=[held_until(ORLEN, "2012-01-11", owned=BUYER)],
        held=held,
    )

    assert former(pipeline) == []


def test_the_last_public_owner_is_named_by_the_number_on_the_odpis():
    """SEC REGION: no feed says that Szczecin's heating company had it."""
    pipeline = sold(
        listed(GMINA, "1", "20", "2013-01-29"),
        listed("ORLEN", "20", "30", "2026-04-16"),
        listed("KOWALSKI", "30"),
        held=holdings(
            [(1, 20, 1000)], [(20, 30, 1000)], [(30, None, 1000)], krs=[None, ORLEN]
        ),
    )

    assert former(pipeline) == [("2261011", "2013-01-29"), (ORLEN, "2026-04-16")]


@pytest.mark.parametrize(("had", "expected"), [(100, 0), (101, 1)])
def test_an_owner_of_ten_per_cent_is_no_former_owner(had, expected):
    held = holdings([(1, 20, had)], [(1, 20, 1000 - had), (20, None, 1000)])
    pipeline = sold(
        listed(GMINA, "1", "20", "2014-03-07"), listed("KOWALSKI", "1"), held=held
    )

    assert len(former(pipeline)) == expected


def test_each_of_two_that_left_together_is_told_by_its_number():
    held = holdings(
        [(1, 20, 600)], [(1, 20, 50)], [(20, None, 1000)], krs=[None, ORLEN]
    )
    pipeline = sold(
        listed(GMINA, "1", "20", "2014-03-07"),
        listed("ORLEN", "1", "20", "2014-03-07"),
        listed("KOWALSKI", "20"),
        feeds=[held_until(ORLEN, "2014-03-07")],
        held=held,
    )

    assert former(pipeline) == [("2261011", "2014-03-07")]


@pytest.mark.parametrize(
    ("struck_off", "until"),
    [("2001-12-04", "2001-12-04"), ("2004-01-01", "2002-11-28")],
)
def test_an_owner_struck_off_itself_left_on_that_day_at_the_latest(struck_off, until):
    """PPKS OSTROWIEC stood on EUROTRANS's odpis a year longer than on its own."""
    pipeline = sold(
        listed("ORLEN", "1", "20", "2002-11-28"),
        listed("KOWALSKI", "20"),
        feeds=[held_until(ORLEN, "2002-11-28")],
        struck_off_on={ORLEN: struck_off},
    )

    assert former(pipeline) == [(ORLEN, until)]


def test_a_fund_that_came_in_an_owners_place_may_be_its_own():
    """PKO BP's NEPTUN, with ORLEN for PKO BP."""
    rows = [
        listed("ORLEN", "1", "20", "2015-07-23"),
        listed("NEPTUN - FUNDUSZ INWESTYCYJNY ZAMKNIĘTY", "20", "30", "2019-05-31"),
        listed("KOWALSKI", "30"),
    ]

    assert former(sold(*rows, feeds=[held_until(ORLEN, "2015-07-23")])) == []


def test_a_holder_that_turned_public_later_was_a_buyer():
    pekao = "0000014843"
    pipeline = sold(
        listed(GMINA, "1", "20", "2004-03-07"),
        listed(f"SPÓŁKA {pekao}", "20", "30", "2009-05-31"),
        public=(pekao,),
    )

    assert former(pipeline) == [("2261011", "2004-03-07")]


def test_a_company_that_is_public_has_no_former_owners():
    pipeline = sold(
        listed(GMINA, "1", "20", "2014-03-07"),
        listed("KOWALSKI", "20"),
        public=(ORLEN, GRUPA_LOTOS, TERMINALE),
    )

    assert former(pipeline) == []


def test_an_owner_private_at_the_time_is_no_public_owner_that_left():
    """Bank Pekao, which was UniCredit's until 2017."""
    pekao, since = "0000014843", FORMERLY_PRIVATE["0000014843"]
    rows = [
        listed("BANK PEKAO", "1", "20", "2007-05-07"),
        listed("KOWALSKI", "20"),
        listed("BANK PEKAO", "21", "30", "2019-05-07"),
        listed("KOWALSKI", "30"),
    ]
    assert "2007-05-07" < since < "2019-05-07"

    before = sold(*rows[:2], feeds=[held_until(pekao, "2007-05-07")], public=(pekao,))
    after = sold(*rows, feeds=[held_until(pekao, "2019-05-07")], public=(pekao,))

    assert former(before) == []
    assert former(after) == [(pekao, "2019-05-07")]
