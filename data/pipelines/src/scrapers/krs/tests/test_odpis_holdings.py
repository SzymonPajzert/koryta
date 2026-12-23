"""Whether an owner the register struck out had sold, read off its odpis pełny."""

import pytest

from scrapers.krs import odpis_files, odpis_history, odpis_pdf
from scrapers.krs.odpis_holdings import (
    Holdings,
    Span,
    holdings_of,
    nobody_unlisted,
    read_holdings,
    worth,
)
from scrapers.krs.tests.test_odpis_history import FakeContext, as_text


def owner(*shares: Span, whole: tuple[Span, ...] = ()) -> dict[str, list[Span]]:
    """An owner listed for as long as it is given shares."""
    listed = (shares[0][0], shares[-1][1], True)
    return {"listed": [listed], "krs": [], "shares": [*shares], "whole": [*whole]}


def company(capital: float | list[Span], *owners: dict) -> Holdings:
    spans = capital if isinstance(capital, list) else [(1, None, capital)]
    return Holdings("0000063936", spans, owners)


@pytest.mark.parametrize(
    ("held", "entry"),
    [
        # One buyer takes the whole.
        (company(6e5, owner((1, 9, 6e5)), owner((9, None, 6e5))), 9),
        # POLONIT: the other listed owner took ARP's shares, and the small ones,
        # whom nobody lists, have what they had.
        (
            company(
                10677700,
                owner((1, 5, 2568100)),
                owner((1, 5, 5338000), (5, None, 7906100)),
            ),
            5,
        ),
        # PREFABET: the buyer had 11,400 PLN before, too little to be listed.
        (company(6.8e5, owner((1, 24, 546750)), owner((24, None, 558150))), 24),
        # A couple bought it together, and each is listed with all the shares.
        (
            company(
                9773000, owner((1, 23, 9773000)), *[owner((23, None, 9773000))] * 2
            ),
            23,
        ),
        # UZDROWISKO USTKA: 7.22% went to people nobody lists, and the buyer has
        # had the whole since entry 53.
        (
            company(
                6750000,
                owner((1, 19, 6750000)),
                owner((19, 53, 6262500), (53, None, 6750000)),
            ),
            19,
        ),
        # The register says the first owner had it all, and gives no figure.
        (
            company(
                6e5,
                owner((1, 9, None), whole=((1, 9, True),)),
                owner((9, 12, 5.8e5), (12, None, 6e5)),
            ),
            9,
        ),
    ],
)
def test_an_owner_had_sold_where_its_shares_went_to_listed_ones(held, entry):
    assert held.sold(entry) is True


@pytest.mark.parametrize(
    ("held", "entry"),
    [
        # DALKIA JAROCIN: Praterm paid in 5,000,000 PLN of new capital, and the
        # gmina's 1,636 shares were no longer 10%. Praterm got them at entry 35.
        (
            company(
                [(1, 25, 8178000), (25, 32, 13178000), (32, None, 23356000)],
                owner((23, 25, 818000)),
                owner((23, 25, 7360000), (25, 32, 12360000), (32, 35, 22538000))
                | {"listed": [(23, None, True)]},
            ),
            25,
        ),
        # KOFAMA: of the Treasury's whole, 5.2% went to nobody the register lists.
        (
            company(
                [(1, 23, 5430000), (23, None, 6430000)],
                owner((1, 23, 5430000)),
                owner((23, None, 4810500)),
                owner((23, None, 1285000)),
            ),
            23,
        ),
        # A lone owner struck out, and nobody listed since.
        (company(5e4, owner((1, 4, 5e4))), 4),
    ],
)
def test_an_owner_that_may_have_kept_its_shares_had_not(held, entry):
    assert held.sold(entry) is False


def test_a_figure_that_does_not_read_says_nothing():
    unread = company(6e5, owner((1, 9, 3e5)), owner((1, None, None)))

    assert unread.sold(9) is None


def test_an_entry_says_whom_it_struck_out_and_what_part_each_had():
    first = owner((1, 9, 1.5e5)) | {"krs": [(1, 9, "0000000001")]}
    second = owner((1, 9, 6e4))
    unread = owner((1, 9, None))
    stays = owner((1, None, 6e5)) | {"krs": [(1, None, "0000000002")]}

    held = company(6e5, first, second, unread, stays)

    assert held.gone(9) == [("0000000001", 25), (None, 10), (None, None)]
    assert held.gone(5) == []


def test_an_owner_is_told_by_every_number_it_ever_had():
    dialog = owner((17, 30, 6e5), (30, 50, 6e5)) | {
        "listed": [(17, 30, True), (30, 50, True)],
        "krs": [(17, 30, "0000003850"), (30, 50, "0000419488")],
    }
    netia = owner((50, None, 6e5)) | {"krs": [(50, None, "0000041649")]}

    held = company(6e5, dialog, netia, owner((50, 60, 6e5)))

    assert held.numbers(30, 50) == {"0000003850": 17, "0000419488": 30}
    assert held.numbers(50, float("inf")) == {"0000041649": 50}
    assert held.numbers(50, 60) == {}


@pytest.mark.parametrize(
    ("shares", "value"),
    [
        ("1636 UDZIAŁÓW O ŁĄCZNEJ WYSOKOŚCI 818.000,00 ZŁ", 818000),
        ("2215 UDZIAŁÓW PO 50,00 ZŁ = 110.750,00 ZŁ", 110750),
        ("ILOŚĆ UDZIAŁÓW 255182 ŁĄCZNA WYSOKOŚĆ UDZIAŁÓW 12.759.100,00 ZŁ", 12759100),
        ("1 UDZIAŁ O WYSOKOŚCI 27.086.942,52 ZŁ", 27086942.52),
        ("32980 UDZIAŁÓW O ŁĄCZNEJ WYSOKOŚCI 3.298.000.00ZŁ", 3298000),
        ("46-27600 ZŁ", 27600),
        ("JEDEN UDZIAŁ O WARTOŚCI 5.000,00 ZŁ", 5000),
        # PHW in Puławy, with a comma for the thousands.
        ("20707 UDZIAŁÓW O ŁĄCZNEJ WARTOŚCI 10 353,500 ZŁ", None),
        ("118873 JEDENAŚCIE MILIONÓW OSIEMSET OSIEMDZIESIĄT SIEDEM TYSIĘCY", None),
        ("", None),
    ],
)
def test_the_total_is_the_largest_figure_the_register_prints(shares, value):
    assert worth(shares) == value


def aktualny(capital: str, *owners: dict) -> dict:
    dzial1 = {
        "wspolnicySpzoo": list(owners),
        "kapital": {"wysokoscKapitaluZakladowego": {"wartosc": capital}},
    }
    return {"odpis": {"dane": {"dzial1": dzial1}}}


HALF = {"posiadaneUdzialy": "100 UDZIAŁÓW O ŁĄCZNEJ WARTOŚCI 5.000,00 ZŁ"}


@pytest.mark.parametrize(
    ("odpis", "expected"),
    [
        (aktualny("10000,00", HALF, HALF), True),
        (aktualny("10000,00", {"czyPosiadaCaloscUdzialow": True}), True),
        (aktualny("10000,00", HALF), False),
        (aktualny("10000,00", HALF, {}), False),
        (aktualny("10000,00"), False),
        ({}, False),
    ],
)
def test_the_owners_listed_today_hold_the_whole_or_not(odpis, expected):
    assert nobody_unlisted(odpis) is expected


#: DALKIA JAROCIN's owners, cut to a few entries.
ODPIS = """
Dział 1
Rubryka 7 \xad Dane wspólników
1
1.Nazwisko / Nazwa lub firma
1
25
GMINA JAROCIN
4.Numer KRS
-
-
\xad\xad\xad\xad
5.Posiadane przez wspólnika udziały
1
23
16.356 UDZIAŁÓW O ŁĄCZNEJ WYSOKOŚCI 8.178.000,00 ZŁ
23
25
1.636 UDZIAŁÓW O ŁĄCZNEJ WYSOKOŚCI 818.000,00 ZŁ
6.Czy wspólnik posiada całość
udziałów spółki?
1
23
TAK
23
25
NIE
2
1.Nazwisko / Nazwa lub firma
23
28
PRATERM SPÓŁKA AKCYJNA
28
-
DALKIA TERM SPÓŁKA AKCYJNA
4.Numer KRS
23
-
0000056743
5.Posiadane przez wspólnika udziały
23
-
14.720 UDZIAŁÓW O ŁĄCZNEJ WYSOKOŚCI 7.360.000,00 ZŁ
Rubryka 8 \xad Kapitał spółki
1.Wysokość kapitału zakładowego
1
25
8 178 000,00 ZŁ
25
-
13 178 000,00 ZŁ
"""


@pytest.fixture
def text_documents(monkeypatch):
    monkeypatch.setattr(odpis_pdf, "extract_text", as_text)
    monkeypatch.setattr(odpis_history, "WORKERS", 1)


def test_an_odpis_gives_the_capital_and_the_shares_entry_by_entry(text_documents):
    document = odpis_history.Document("0000063936", "P", ODPIS.encode())

    [row], problem = holdings_of(document)

    assert problem is None
    assert row == {
        "krs": "0000063936",
        "capital": [(1, 25, 8178000), (25, None, 13178000)],
        "owners": [
            {
                "listed": [(1, 25, True)],
                "krs": [],
                "shares": [(1, 23, 8178000), (23, 25, 818000)],
                "whole": [(1, 23, True), (23, 25, False)],
            },
            # Renamed in its row: one owner all along.
            {
                "listed": [(23, 28, True), (28, None, True)],
                "krs": [(23, None, "0000056743")],
                "shares": [(23, None, 7360000)],
                "whole": [],
            },
        ],
    }


def test_a_second_krs_number_of_an_owner_leaves_the_first_readable(text_documents):
    """TELEFONIA DIALOG on PETROTEL's odpis, renamed in its row."""
    numbers = "4.Numer KRS\n23\n28\n0000003850\n28\n-\n0000419488\n"
    renumbered = ODPIS.replace("4.Numer KRS\n23\n-\n0000056743\n", numbers)

    [row], _ = holdings_of(
        odpis_history.Document("0000063936", "P", renumbered.encode())
    )

    assert row["owners"][1]["krs"] == [
        (23, 28, "0000003850"),
        (28, None, "0000419488"),
    ]


def test_only_the_companies_asked_about_are_read_and_once(text_documents, capsys):
    documents = {
        odpis_files.blob_name(krs, "P", "2026-10-07"): content
        for krs, content in (("63936", ODPIS.encode()), ("1", b"x"), ("2", b"corrupt"))
    }
    ctx = FakeContext(documents)
    asked = ["0000063936", "0000000002", "0000000003"]

    read = read_holdings(ctx, asked)  # type: ignore[arg-type]
    again = read_holdings(ctx, asked)  # type: ignore[arg-type]

    # As a memo gives them back, lists for tuples.
    assert [*read] == [*again] == ["0000063936"]
    assert read["0000063936"].sold(25) is again["0000063936"].sold(25) is False
    said = capsys.readouterr().out
    assert "0000000002: ValueError: not a PDF" in said
    assert "2 odpisy parsed before, 0 to parse" in said
