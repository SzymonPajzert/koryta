"""What `--only-changed` knows of a stored page once it has been through the export.

`SiteSnapshot` is built from `KorytaNodes` and `KorytaEdges`: the export cut
down to `NODE_FIELDS` and `EDGE_FIELDS`, written as jsonl and read back with
their dtypes, as the nightly people step reads them. A field the comparison
reads and the cut drops arrives as one the page lacks, so every page holding it
looks like a page the payload would change. `birthDate` and a candidacy's
`elected` did: on 2026-10-08 they put 1,167 pages into the plan that an upload
would have left as they were, 4 of them among the 100 the night sent.
"""

import dataclasses
import typing

import pandas as pd
import pytest

from analysis.payloads.company import CompaniesPayloads
from analysis.payloads.site import (
    COMPANY_FIELDS,
    COMPANY_UNAPPROVED,
    EDGE_SEMANTICS,
    ENDED_EMPLOYMENT,
    ENRICHED_CANDIDACY,
    NEW_SEAT,
    OWNER_STAKE,
    SiteSnapshot,
    describing,
)
from entities.composite import Person
from scrapers.koryta.download import KorytaEdges, KorytaExport, KorytaNodes
from scrapers.stores import Context, Pipeline

PERSON = {
    "id": "person-1",
    "type": "person",
    "name": "Jan Kowalski",
    "rejestrIo": "https://rejestr.io/osoby/123",
}
REGION = {"id": "teryt1465", "type": "region", "name": "Warszawa", "teryt": "1465"}

#: A value of each field a person payload states about the node itself.
NODE_FACTS = {
    "content": "Prezes zarządu.",
    "parties": ["PiS"],
    "mainParty": "PiS",
    "wikipedia": "https://pl.wikipedia.org/wiki/Jan_Kowalski",
    "rejestrIo": "https://rejestr.io/osoby/123",
    "birthDate": "1967-09-20",
}

#: The payload's fields that are not facts about the node: the name, which an
#: upload never rewrites, the page's id, and the edges.
NOT_NODE_FACTS = {"name", "korytaId", "companies", "elections", "sources"}

STORED_CANDIDACY = {
    "id": "edge-election-1",
    "type": "election",
    "source": "person-1",
    "target": "teryt1465",
    "name": "kandydatura",
    "position": "Samorząd",
    "start_date": "2024-01-01",
}
#: An edge with no result, so the column holds a NaN as a real export's does.
OTHER_EDGE = {"id": "edge-other", "type": "mentions", "source": "a", "target": "b"}

WON = {
    "election_type": "Samorząd",
    "election_year": "2024",
    "teryt": "1465",
    "elected": True,
}


def payload(**fields) -> dict:
    """What `PeoplePayloads` sends for the stored person, plus `fields`."""
    return {
        "name": "Jan Kowalski",
        "companies": [],
        "elections": [],
        "sources": [],
        "parties": [],
        "rejestrIo": "https://rejestr.io/osoby/123",
        **fields,
    }


def through_the_export(
    rows: list[dict], pipeline: type[KorytaExport], tmp_path
) -> pd.DataFrame:
    """`rows` as the people step reads them: cut to the pipeline's columns,
    written as `write_dataframe` writes and read back as `FromPath` reads."""
    path = tmp_path / f"{pipeline.collection_name}.jsonl"
    frame = pd.DataFrame.from_records(rows).reindex(columns=pipeline.fields)
    frame.to_json(path, orient="records", lines=True)
    return pd.read_json(path, lines=True, dtype=pipeline.dtype)


def test_every_node_fact_a_payload_states_is_listed_here():
    """So that a field the payload learns to state is tested below, too."""
    stated = {field.name for field in dataclasses.fields(Person)} - NOT_NODE_FACTS

    assert stated == set(NODE_FACTS)


@pytest.mark.parametrize("name", sorted(NODE_FACTS))
def test_a_page_already_saying_what_the_payload_says_is_not_news(tmp_path, name):
    stored = through_the_export(
        [dict(PERSON, **{name: NODE_FACTS[name]}), REGION], KorytaNodes, tmp_path
    )
    snapshot = SiteSnapshot(stored, pd.DataFrame())

    assert snapshot.changes(payload(**{name: NODE_FACTS[name]})) == []


def test_a_main_party_comes_through_the_export(tmp_path):
    """Cut by the export, every page with a main party would read as a page
    the payload's main party is news to, and be sent every night."""
    stored = through_the_export(
        [
            dict(
                PERSON,
                parties=["PSL", "PiS"],
                mainParty="PSL",
                connectedParties=["PO"],
            ),
            REGION,
        ],
        KorytaNodes,
        tmp_path,
    )
    snapshot = SiteSnapshot(stored, pd.DataFrame())

    assert snapshot.changes(payload(parties=["PSL"], mainParty="PSL")) == []
    assert snapshot.changes(payload(parties=["PSL"], mainParty="PiS")) != []


def test_every_edge_field_the_comparison_reads_is_exported():
    read = {
        name
        for edge_type, rules in EDGE_SEMANTICS.items()
        for name in (*rules.discriminators, *describing(edge_type))
    }

    assert read <= set(KorytaEdges.fields)


@pytest.mark.parametrize(
    ("elected", "expected"),
    [
        # Stored as won: the payload saying so is not news.
        (True, []),
        # An edit form's unticked box, which the ingest reads as a blank and
        # fills in - not a recorded defeat the win would contradict.
        (False, [ENRICHED_CANDIDACY]),
        (None, [ENRICHED_CANDIDACY]),
    ],
)
def test_a_stored_result_is_read_as_the_ingest_reads_it(tmp_path, elected, expected):
    """Back off disk the flag is 1.0, 0.0 or NaN rather than a boolean."""
    candidacy = dict(STORED_CANDIDACY)
    if elected is not None:
        candidacy["elected"] = elected
    stored = through_the_export([candidacy, OTHER_EDGE], KorytaEdges, tmp_path)
    nodes = through_the_export([PERSON, REGION], KorytaNodes, tmp_path)

    snapshot = SiteSnapshot(nodes, stored)

    assert snapshot.changes(payload(elections=[WON])) == expected


STATED = {
    "party_member": "członek partii politycznej: Polskie Stronnictwo Ludowe",
    "member_parties": ["PSL"],
    "supported_by": "Polskie Stronnictwo Ludowe, Polska 2050 Szymona Hołowni",
    "backing_parties": ["PSL", "Polska 2050"],
}


@pytest.mark.parametrize(
    ("stored", "expected"),
    [
        (STATED, []),
        ({}, [ENRICHED_CANDIDACY]),
        # Another reading of PKW's words, which replaces the stored one.
        (dict(STATED, backing_parties=["PSL"]), [ENRICHED_CANDIDACY]),
    ],
)
def test_pkw_s_statements_are_read_as_the_ingest_reads_them(tmp_path, stored, expected):
    """The lists among them have to come back as lists, not as their text."""
    edges = through_the_export(
        [dict(STORED_CANDIDACY, **stored), OTHER_EDGE], KorytaEdges, tmp_path
    )
    nodes = through_the_export([PERSON, REGION], KorytaNodes, tmp_path)
    snapshot = SiteSnapshot(nodes, edges)

    candidacy = {k: v for k, v in WON.items() if k != "elected"}
    assert snapshot.changes(payload(elections=[candidacy | STATED])) == expected


COMPANY = {"id": "place-1", "type": "place", "name": "KARR", "krsNumber": "0000073772"}
STORED_SEAT = {
    "id": "edge-seat-1",
    "type": "seat",
    "source": "teryt1261",
    "target": "place-1",
}


@pytest.mark.parametrize(
    ("stored", "expected"),
    [
        # In another region: the ingest leaves it, so the register's is no news.
        ({}, []),
        # Removed: no competing claim, and `deleted` reads back 1.0.
        ({"deleted": True}, [NEW_SEAT]),
        # Another company's, which says nothing about this one.
        ({"target": "place-2"}, [NEW_SEAT]),
    ],
)
def test_a_stored_seat_is_read_as_the_ingest_reads_it(tmp_path, stored, expected):
    edges = through_the_export(
        [dict(STORED_SEAT, **stored), OTHER_EDGE], KorytaEdges, tmp_path
    )
    company = dict(COMPANY, revision_id="rev-1")
    nodes = through_the_export([company, REGION], KorytaNodes, tmp_path)

    snapshot = SiteSnapshot(nodes, edges)

    seated = {"krs": "0000073772", "name": "KARR", "teryt_code": "1465"}
    assert snapshot.company_changes(seated) == expected


@pytest.mark.parametrize(
    ("sent", "expected"),
    [(1.48105e-05, []), (29.4335, [OWNER_STAKE]), (None, [])],
)
def test_a_stored_stake_is_read_as_the_ingest_reads_it(tmp_path, sent, expected):
    """RAFAKO's six digits included. On the edges without one it is a NaN."""
    owned = {"type": "owns", "source": "teryt1465", "target": "place-1"}
    edges = through_the_export(
        [
            dict(owned, id="edge-1", share=1.48105e-05 if sent != 29.4335 else 33.0),
            OTHER_EDGE,
        ],
        KorytaEdges,
        tmp_path,
    )
    company = dict(COMPANY, revision_id="rev-1")
    nodes = through_the_export([company, REGION], KorytaNodes, tmp_path)

    owner = {"krs": "0000073772", "name": "KARR", "owner_teryts": ["1465"]}
    stakes = {} if sent is None else {"owner_shares": {"1465": sent}}
    assert SiteSnapshot(nodes, edges).company_changes(owner | stakes) == expected


STORED_JOB = {
    "id": "edge-employed-1",
    "type": "employed",
    "source": "person-1",
    "target": "place-1",
    "name": "Zarząd",
    "start_date": "2025-02-13",
}
#: A job ended elsewhere, so the column holds dates as a real export's does.
ENDED_ELSEWHERE = dict(
    STORED_JOB, id="edge-employed-2", target="place-2", end_date="2013-02-25"
)
ENDED = {
    "krs": "0000073772",
    "role": "Zarząd",
    "start": "2025-02-13",
    "end": "2026-08-25",
}


@pytest.mark.parametrize(
    ("stored", "expected"),
    [
        # Stored while held: the end is news, and an open job's missing end has
        # to read back as a blank for the plan to see it.
        ({}, [ENDED_EMPLOYMENT]),
        # Stored with that end: nothing to write.
        ({"end_date": "2026-08-25"}, []),
        # Removed: the ingest leaves it as it is, and `deleted` reads back 1.0.
        ({"deleted": True}, []),
    ],
)
def test_a_stored_end_is_read_as_the_ingest_reads_it(tmp_path, stored, expected):
    edges = through_the_export(
        [dict(STORED_JOB, **stored), ENDED_ELSEWHERE, OTHER_EDGE],
        KorytaEdges,
        tmp_path,
    )
    nodes = through_the_export([PERSON, COMPANY], KorytaNodes, tmp_path)

    snapshot = SiteSnapshot(nodes, edges)

    assert snapshot.changes(payload(companies=[ENDED])) == expected


#: What a company payload states about the node itself, and what
#: `company.post.ts` stores for it.
COMPANY_FACTS: dict[str, tuple[dict, dict]] = {
    "name": ({"name": "KARR"}, {"name": "KARR"}),
    "activity": ({"activity": ["70.22.Z"]}, {"activity": ["70.22.Z"]}),
    "categories": ({"categories": ["koleje"]}, {"categories": ["koleje"]}),
    "owned publicly": ({"is_public": True}, {"isPublic": True}),
    "supervisory body": (
        {"supervisory_body": "rada-spoleczna"},
        {"supervisoryBody": "rada-spoleczna"},
    ),
    "legal form": ({"legal_form": "FUNDACJA"}, {"legalForm": "FUNDACJA"}),
    "supervisory organ": (
        {"supervisory_organ": "rada nadzorcza"},
        {"supervisoryOrgan": "rada nadzorcza"},
    ),
    "wikipedia": (
        {"wikipedia": "https://pl.wikipedia.org/wiki/KARR"},
        {"wikipedia": "https://pl.wikipedia.org/wiki/KARR"},
    ),
    "unpaid seats": (
        {"paid_seats": "unpaid", "paid_seats_reason": "Statut"},
        {"paidSeats": False, "paidSeatsReason": "Statut"},
    ),
    "paid seats": (
        {"paid_seats": "paid", "paid_seats_reason": "Statut"},
        {"paidSeats": True, "paidSeatsReason": "Statut"},
    ),
}

#: The payload's fields that are not facts about the node: the number its page
#: is found by, and the edges.
NOT_COMPANY_FACTS = {
    "krs",
    "owners",
    "owner_teryts",
    "owner_skarb_panstwa",
    "owner_bodies",
    "owner_shares",
    "former_owners",
    "founders",
    "founder_teryts",
    "founder_skarb_panstwa",
    "teryt_code",
}


def company_changes(company: dict, sent: dict, tmp_path) -> list[str]:
    """What a payload stating `sent` would write on the page `company`, as the
    company step reads that page."""
    nodes = through_the_export([company, REGION], KorytaNodes, tmp_path)
    snapshot = SiteSnapshot(nodes, pd.DataFrame())
    return snapshot.company_changes(
        {"krs": COMPANY["krsNumber"], "name": COMPANY["name"], **sent}
    )


class Rows:
    """A pipeline's output, however it is read."""

    def __init__(self, *rows: dict):
        self.rows = list(rows)

    def read_or_process(self, ctx) -> pd.DataFrame:
        return pd.DataFrame.from_records(self.rows)


def test_every_fact_a_company_payload_states_is_listed_here(monkeypatch):
    """So that a field the payload learns to state is tested below, too."""
    monkeypatch.setattr("sys.argv", ["koryta"])
    monkeypatch.setattr(
        "analysis.payloads.company.KorytaCompanies",
        lambda date: Rows({"krs": COMPANY["krsNumber"]}),
    )
    pipeline = Pipeline.create(CompaniesPayloads)
    pipeline.companies = Rows(  # type: ignore[assignment]
        {
            "krs": COMPANY["krsNumber"],
            "name": "KARR",
            "is_public": True,
            "form": "FUNDACJA",
            "supervisory_organ": "rada nadzorcza",
            "wikipedia": "https://pl.wikipedia.org/wiki/KARR",
            "teryt_code": "1261",
            "parents": [{"krs": None, "teryt": "KOWR", "share": 40.0}],
            "former_parents": [{"krs": "28860", "teryt": None, "until": "2023-06-01"}],
        }
    )

    (built,) = pipeline.build(typing.cast(Context, None))

    listed = {name for sent, _ in COMPANY_FACTS.values() for name in sent}
    assert set(built) - NOT_COMPANY_FACTS == listed


@pytest.mark.parametrize("fact", COMPANY_FACTS)
def test_a_company_page_already_saying_what_the_payload_says_is_not_news(
    tmp_path, fact
):
    sent, stored = COMPANY_FACTS[fact]
    company = dict(COMPANY, revision_id="rev-1", **stored)

    assert company_changes(company, sent, tmp_path) == []


@pytest.mark.parametrize(
    ("marker", "expected"), [("manual", []), (None, [COMPANY_FIELDS])]
)
def test_the_marker_of_a_persons_answer_on_pay_is_exported(tmp_path, marker, expected):
    """The ingest leaves an answer a person gave alone, so the payload's is no
    news there."""
    company = dict(
        COMPANY,
        revision_id="rev-1",
        paidSeats=True,
        paidSeatsReason="Uchwała zjazdu",
        paidSeatsSource=marker,
    )
    sent = {"paid_seats": "unpaid", "paid_seats_reason": "Statut"}

    assert company_changes(company, sent, tmp_path) == expected


@pytest.mark.parametrize(
    ("page", "expected"),
    [
        # Live: the update is approved, which is what gives the page a revision.
        ({"published": True}, [COMPANY_UNAPPROVED]),
        # A draft's is not, so the ingest writes only what differs.
        ({"published": False}, []),
        ({}, []),
        # Removed, which outranks `published`.
        ({"published": True, "deleted": True}, []),
    ],
)
def test_no_approved_revision_is_news_only_on_a_live_page(tmp_path, page, expected):
    assert company_changes(dict(COMPANY, **page), {}, tmp_path) == expected


@pytest.mark.parametrize(
    ("duplicate", "expected"),
    [
        pytest.param({"deleted": True}, "place-1", id="removed"),
        pytest.param(
            {"deleted": True, "merged_into": "place-1"}, "place-1", id="merged away"
        ),
        pytest.param({}, "place-0", id="two live pages, the first"),
    ],
)
def test_a_retired_company_page_is_passed_over_as_the_ingest_does(
    tmp_path, duplicate, expected
):
    """`lookupCompanyByKrs` steps over a retired page that sorts first. Cut from
    the export, its `deleted` would leave every job at the company reading as
    one to file on that page, news every night."""
    retired = dict(COMPANY, id="place-0", name="Duplikat", **duplicate)
    edges = through_the_export([STORED_JOB, OTHER_EDGE], KorytaEdges, tmp_path)
    nodes = through_the_export([PERSON, retired, COMPANY], KorytaNodes, tmp_path)

    snapshot = SiteSnapshot(nodes, edges)

    assert snapshot.companies[COMPANY["krsNumber"]] == expected
    if expected == "place-1":
        job = {"krs": COMPANY["krsNumber"], "role": "Zarząd", "start": "2025-02-13"}
        assert snapshot.changes(payload(companies=[job])) == []
