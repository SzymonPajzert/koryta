import pandas as pd
import pytest

from analysis.payloads.person import _extract_elections
from analysis.people_pkw_merged import researched_ends, with_mandate_changes
from entities.kbw import UNKNOWN_END_REASON
from scrapers.kbw.researched_ends import Ended


def pkw(**fields) -> pd.DataFrame:
    row = {
        "pkw_name": "MODRZEW Jan Grzegorz",
        "election_year": "2024",
        # A jsonl round trip turns a code into an int.
        "teryt_candidacy": 141700,
        "office": "Rada powiatu",
        "party": "KKW TRZECIA DROGA PSL-PL2050 SZYMONA HOŁOWNI",
    }
    return pd.DataFrame([{**row, **fields}])


def change(role: str, day: str | None, reason: str | None = None, **fields) -> dict:
    return {
        "pkw_name": "MODRZEW Jan Grzegorz",
        "election_year": 2024,
        "teryt_candidacy": "141700",
        "office": "Rada powiatu",
        "party": "KKW TRZECIA DROGA PSL-PL2050 SZYMONA HOŁOWNI",
        "role": role,
        "day": day,
        "day_kind": "effective" if day else None,
        "reason": reason,
        "sources": ["https://warszawa.kbw.gov.pl/x.pdf"],
        **fields,
    }


def test_an_end_reaches_its_candidacy_whatever_the_spelling_of_its_columns():
    changes = pd.DataFrame([change("ended", "2024-05-31", "zrzeczenie się mandatu")])
    [row] = with_mandate_changes(pkw(), changes).to_dict("records")
    assert (row["mandate_end"], row["end_reason"]) == (
        "2024-05-31",
        "zrzeczenie się mandatu",
    )
    assert pd.isna(row["seat_from"])


@pytest.mark.parametrize(
    ("reason", "said"),
    [
        ("zrzeczenie się mandatu", "zrzeczenie się mandatu"),
        (None, UNKNOWN_END_REASON),
    ],
)
def test_an_end_nothing_dates_has_its_reason_alone(reason, said):
    changes = pd.DataFrame([change("ended", None, reason)])
    [row] = with_mandate_changes(pkw(), changes).to_dict("records")
    assert pd.isna(row["mandate_end"]) and row["end_reason"] == said


def test_a_dated_end_without_a_reason_has_none():
    changes = pd.DataFrame([change("ended", "2024-05-31")])
    [row] = with_mandate_changes(pkw(), changes).to_dict("records")
    assert row["mandate_end"] == "2024-05-31" and pd.isna(row["end_reason"])


def test_a_seat_taken_over_on_an_unknown_day_says_nothing():
    changes = pd.DataFrame([change("took_over", None)])
    [row] = with_mandate_changes(pkw(), changes).to_dict("records")
    assert pd.isna(row["seat_from"]) and pd.isna(row["end_reason"])


def test_another_committees_candidacy_is_not_touched():
    changes = pd.DataFrame(
        [change("ended", "2024-05-31", party="KW PRAWO I SPRAWIEDLIWOŚĆ")]
    )
    [row] = with_mandate_changes(pkw(), changes).to_dict("records")
    assert pd.isna(row["mandate_end"])


def test_no_changes_at_all():
    [row] = with_mandate_changes(pkw(), None).to_dict("records")
    assert row["mandate_end"] is None and row["seat_from"] is None


def run(name: str, kind: str, year: int, result: str = "TRUE", **fields) -> dict:
    last, first = name.split()[:2]
    return {
        "pkw_name": name,
        "first_name": first,
        "last_name": last,
        "election_type": kind,
        "election_year": str(year),
        "teryt_candidacy": None,
        "office": None,
        "party": "KOMITET WYBORCZY PRAWO I SPRAWIEDLIWOŚĆ",
        "candidacy_success": result,
        **fields,
    }


def ends_after(runs: list[dict], seats, *kbw: dict) -> list[tuple]:
    """What each run is told of its end, the hand-kept ends before KBW's."""
    pkw = pd.DataFrame(runs)
    changes = pd.concat([researched_ends(pkw, seats), pd.DataFrame(kbw)])
    rows = with_mandate_changes(pkw, changes).to_dict("records")
    return [(row["mandate_end"], row["end_reason"]) for row in rows]


def test_an_end_read_by_hand_goes_to_the_one_seat_won_for_its_office():
    euro = "wybór na posła do Parlamentu Europejskiego"
    seats = {("Sejm", 2019): (Ended("Jan Modrzew", "2019-11-27", euro, "M.P."),)}
    # Not to the European run of that year, another term's or somebody else's.
    runs = [
        run("MODRZEW Jan Grzegorz", "sejmu", 2019),
        run("MODRZEW Jan Grzegorz", "europarlamentu", 2019),
        run("MODRZEW Jan Grzegorz", "sejmu", 2015),
        run("MODRZEW Anna", "sejmu", 2019),
    ]
    assert ends_after(runs, seats) == [("2019-11-27", euro), *[(None, None)] * 3]


def test_an_end_read_by_hand_covers_both_rounds_and_comes_before_kbws():
    town = {"teryt_candidacy": 60101, "office": "Wójt", "party": "KWW NASZA GMINA"}
    kind = "samorządu"
    rounds = [
        run("MODRZEW Jan", kind, 2018, result, **town) for result in ("FALSE", "TRUE")
    ]
    seats = {
        ("Wójt", 2018): (Ended("Jan Modrzew", "2020-06-06", "śmierć", "x", "060101"),)
    }
    kbw = change("ended", None, pkw_name="MODRZEW Jan", **town, election_year=2018)
    assert ends_after(rounds, seats, kbw) == [("2020-06-06", "śmierć")] * 2


def test_an_end_read_by_hand_without_a_reason_has_its_day_alone():
    seats = {("Sejm", 2019): (Ended("Jan Modrzew", "2020-11-27", None, "M.P."),)}
    runs = [run("MODRZEW Jan Grzegorz", "sejmu", 2019)]
    assert ends_after(runs, seats) == [("2020-11-27", None)]


def test_an_end_read_by_hand_that_fits_no_one_seat_is_left_out(capsys):
    seats = {("Senat", 2023): (Ended("Jan Modrzew", "2024-04-22", "śmierć", "M.P."),)}
    namesakes = [
        run("MODRZEW Jan Adam", "senatu", 2023),
        run("MODRZEW Jan Grzegorz", "senatu", 2023),
    ]
    assert ends_after(namesakes, seats) == [(None, None)] * 2
    assert "Jan Modrzew, Senat 2023: 2" in capsys.readouterr().out
    assert ends_after([run("MODRZEW Jan", "senatu", 2023, "FALSE")], seats) == [
        (None, None)
    ]


def elections(**candidacy):
    base = {
        "election_type": "samorządu",
        "election_year": "2024",
        "office": "Rada powiatu",
        "party": "KKW TRZECIA DROGA PSL-PL2050 SZYMONA HOŁOWNI",
        "teryt_candidacy_powiat": "1417",
    }
    return _extract_elections(pd.Series({"elections": [{**base, **candidacy}]}))


def test_the_payload_says_when_and_why_a_mandate_ended():
    [election] = elections(
        candidacy_success="TRUE",
        mandate_end="2024-05-31",
        end_reason="zrzeczenie się mandatu",
    )
    assert election.elected is True
    assert (election.end_date, election.end_reason, election.seat_from) == (
        "2024-05-31",
        "zrzeczenie się mandatu",
        None,
    )


def test_the_payload_gives_the_reason_of_an_end_without_a_day():
    [election] = elections(candidacy_success="TRUE", end_reason=UNKNOWN_END_REASON)
    assert (election.elected, election.end_date) == (True, None)
    assert election.end_reason == UNKNOWN_END_REASON


def test_a_seat_taken_over_is_sent_as_won():
    # Decision on 2026-11-29: the run of whoever took the seat over is elected.
    [election] = elections(candidacy_success="FALSE", seat_from="2024-09-16")
    assert election.elected is True
    assert election.seat_from == "2024-09-16"


def test_a_loss_stays_a_loss_without_a_seat():
    [election] = elections(candidacy_success="FALSE", seat_from=float("nan"))
    assert election.elected is False
    assert election.seat_from is None
