import pandas as pd

from analysis.payloads.person import _extract_elections
from analysis.people_pkw_merged import with_mandate_changes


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


def test_an_undated_change_says_nothing():
    changes = pd.DataFrame([change("ended", None, "zrzeczenie się mandatu")])
    [row] = with_mandate_changes(pkw(), changes).to_dict("records")
    assert pd.isna(row["mandate_end"]) and pd.isna(row["end_reason"])


def test_another_committees_candidacy_is_not_touched():
    changes = pd.DataFrame(
        [change("ended", "2024-05-31", party="KW PRAWO I SPRAWIEDLIWOŚĆ")]
    )
    [row] = with_mandate_changes(pkw(), changes).to_dict("records")
    assert pd.isna(row["mandate_end"])


def test_no_changes_at_all():
    [row] = with_mandate_changes(pkw(), None).to_dict("records")
    assert row["mandate_end"] is None and row["seat_from"] is None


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


def test_a_seat_taken_over_is_sent_as_won():
    # Decision on 2026-11-29: the run of whoever took the seat over is elected.
    [election] = elections(candidacy_success="FALSE", seat_from="2024-09-16")
    assert election.elected is True
    assert election.seat_from == "2024-09-16"


def test_a_loss_stays_a_loss_without_a_seat():
    [election] = elections(candidacy_success="FALSE", seat_from=float("nan"))
    assert election.elected is False
    assert election.seat_from is None
