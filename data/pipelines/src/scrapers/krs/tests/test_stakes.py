"""What part of a company an owner holds, read off the register's free text and
off what somebody printed in per cent."""

import io

import pandas as pd
import pytest

from scrapers.krs.stakes import amount, owner_share, percent, register_stakes


@pytest.mark.parametrize(
    ("text", "value"),
    [
        ("23.247.602,00", 23247602),
        ("25673465,00", 25673465),
        # PKS w Raciborzu, with the grosze after a dot.
        ("19.343.000.00", 19343000),
        ("33.000", 33000),
        ("ZŁ", None),
        ("", None),
    ],
)
def test_an_amount_reads_as_the_register_writes_it(text, value):
    assert amount(text) == value


def test_a_share_given_as_one_shares_value_is_not_taken_for_the_total():
    """GPEC: the city is 0.171, Stadtwerke Leipzig the other 0.829."""
    leipzig = {
        "shares": "171.003 (STO SIEDEMDZIESIĄT JEDEN TYSIĘCY TRZY) UDZIAŁY O "
        "ŁĄCZNEJ WARTOŚCI 171.003.000,00 ZŁ (STO SIEDEMDZIESIĄT JEDEN MILIONÓW "
        "TRZY TYSIĄCE ZŁ)"
    }
    gdansk = {"shares": "35.370 UDZIAŁÓW O ŁĄCZNEJ WARTOŚCI 35.370.000,00 ZŁ"}

    assert owner_share(leipzig, 206373000.0) == 0.8286
    assert owner_share(gdansk, 206373000.0) == 0.1714


def test_a_total_is_read_however_the_register_words_it():
    """Zabrzańska Agencja Realizacji Inwestycji, PAZIM and three more ways."""
    zabrze = {"shares": "293.479 UDZIAŁÓW O ŁĄCZNEJ WARTOŚCI 14.673.950,00 ZŁ"}
    pzm = {
        "shares": "34338 (TRZYDZIEŚCI CZTERY TYSIĄCE TRZYSTA TRZYDZIEŚCI OSIEM) "
        "UDZIAŁÓW O ŁĄCZNEJ WYSOKOŚCI 70135365,00 (SIEDEMDZIESIĄT MILIONÓW) ZŁ"
    }
    joined = {"shares": "40701 UDZIAŁÓW OŁĄCZNEJ WYSOKOŚCI 83131792,50ZŁ"}
    kwota = {"shares": "95 UDZIAŁÓW NA ŁACZNĄ KWOTĘ 95.000 ZŁ"}
    wysokosc = {"shares": "100 UDZIAŁÓW, ŁĄCZNA WYSOKOŚĆ 50.000,00 ZŁ."}
    kwocie = {"shares": "500 UDZIAŁÓW W ŁĄCZNEJ KWOCIE 750.000,00 ZŁ"}

    assert owner_share(zabrze, 14678950.0) == 0.9997
    assert owner_share(pzm, 153267157.5) == 0.4576
    assert owner_share(joined, 153267157.5) == 0.5424
    assert owner_share(kwota, 880000.0) == 0.108
    assert owner_share(wysokosc, 100000.0) == 0.5
    assert owner_share(kwocie, 2295000.0) == 0.3268


def test_a_sole_owner_is_the_whole_company_whatever_the_text():
    assert owner_share({"shares": None, "whole": True}, None) == 1.0
    assert owner_share({"shares": "100 UDZIAŁÓW"}, 5000.0) is None


def held(shares: str, whole: bool = False) -> dict:
    return {"posiadaneUdzialy": shares, "czyPosiadaCaloscUdzialow": whole}


def test_each_owner_the_register_lists_has_its_stake_in_per_cent():
    """Agencja Rozwoju Gminy Krośnice's kind: a gmina, and a small co-owner."""
    rows = [
        held("950 UDZIAŁÓW O ŁĄCZNEJ WARTOŚCI 475.000,00 ZŁ"),
        held("50 UDZIAŁÓW O ŁĄCZNEJ WARTOŚCI 25.000,00 ZŁ"),
    ]

    assert register_stakes(rows, 500000.0) == [95.0, 5.0]


def test_a_sole_owner_holds_it_all_with_no_figures():
    assert register_stakes([{"czyPosiadaCaloscAkcji": True}], None) == [100.0]


def test_the_whole_is_not_taken_from_one_owner_of_several():
    """Jelcz: the register files Huta Stalowa Wola as holding all the shares."""
    rows = [
        held("57966 UDZIAŁÓW O ŁĄCZNEJ WYSOKOŚCI 28.983.000,00 ZŁ", whole=True),
        held("23107 UDZIAŁÓW  O ŁĄCZNEJ WYSOKOŚCI  11.553.500,00 ZŁ"),
    ]

    assert register_stakes(rows, 40536500.0) == [71.4985, 28.5015]


@pytest.mark.parametrize(
    ("shares", "capital"),
    [
        # PHW in Puławy: 95.6%, with a comma for the thousands.
        ("20707 UDZIAŁÓW O ŁĄCZNEJ WARTOŚCI 10 353,500 ZŁ", 10825000.0),
        # Beskid-Ekosystem: 8.6%, the value of one share before the total.
        (
            "2.562 UDZIAŁY O WARTOŚCI 1.000,00 ZŁ, CO STANOWI 2.562.000,00 ZŁ",
            29687000.0,
        ),
        ("6.000 UDZIAŁÓW O ŁĄCZNEJ WARTOŚCI 600 TYSIĘCY ZŁOTYCH", 12733400.0),
        ("LICZBA UDZIAŁÓW 4050 O ŁĄCZNEJ WARTOŚCI 2 025 000,00", 5329000.0),
        ("9300 UDZIAŁÓW PO 500ZŁ", 4654000.0),
    ],
)
def test_a_figure_that_makes_a_share_worth_too_little_is_no_stake(shares, capital):
    rest = held("90 UDZIAŁÓW O ŁĄCZNEJ WARTOŚCI 90.000,00 ZŁ")

    assert register_stakes([held(shares)], capital) == [None]
    assert register_stakes([held(shares), rest], 100000.0) == [None, 90.0]


def test_a_small_stake_counts_only_where_the_stakes_come_to_the_whole():
    """Geotermia Uniejów, whose capital is entered a thousand times too high:
    the gmina holds 65%, not 0.065%."""
    rows = [
        held("4000 UDZIAŁÓW O ŁĄCZNEJ WYSOKOŚCI 4.000.000 PLN"),
        held("7519 UDZIAŁÓW O ŁĄCZNEJ WYSOKOŚCI 7.519.000,00 ZŁOTYCH"),
    ]

    assert register_stakes(rows, 11519000000.0) == [None, None]
    assert register_stakes(rows, 11519000.0) == [34.7252, 65.2748]


def test_a_large_stake_counts_on_its_own():
    """The owners under 10% are not listed, so the rest may be anybody's."""
    rows = [held("40 UDZIAŁÓW O ŁĄCZNEJ WARTOŚCI 40.000,00 ZŁ")]

    assert register_stakes(rows, 100000.0) == [40.0]


@pytest.mark.parametrize(
    ("stated", "share"),
    [
        ("9.09", 9.09),
        ("100", 100.0),
        ("99,85%", 99.85),
        ("5.1555%", 5.1555),
        ("1.4810472593570442E-5", 1.48105e-05),
        (33.4, 33.4),
        (">90%", None),
        ("over 50%", None),
        ("200 shares", None),
        ("0", None),
        ("101", None),
        (float("nan"), None),
        (None, None),
    ],
)
def test_a_printed_stake_is_read_as_a_number_or_not_at_all(stated, share):
    assert percent(stated) == share


@pytest.mark.parametrize(
    "stated",
    ["1.4810472593570442E-5", "0.7374281818", "29.433518", "3.76068E-06"],
)
def test_a_stake_is_the_same_once_a_frame_was_written_to_disk(stated):
    """`to_json` keeps ten decimals, and a stake that came back another number
    would be sent to the site every night."""
    share = percent(stated)
    frame = pd.DataFrame({"parents": [[{"share": share}]], "share": [share]})
    back = pd.read_json(
        io.StringIO(frame.to_json(orient="records", lines=True)), lines=True
    )

    assert percent(back.iloc[0]["share"]) == share
    assert percent(back.iloc[0]["parents"][0]["share"]) == share
