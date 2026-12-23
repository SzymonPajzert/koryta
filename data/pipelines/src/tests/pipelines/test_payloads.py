import json
from unittest.mock import MagicMock

import numpy as np
import pandas as pd
import pytest

from analysis.payloads import CompaniesPayloads, PeoplePayloads, RegionPayloads
from analysis.payloads.company import add_owners, split_owners
from analysis.payloads.person import _extract_elections
from entities.company import Owner
from scrapers.krs.researched_owners import seat_pay
from scrapers.map.jst import SKARB_PANSTWA
from scrapers.stores import Context, Pipeline, ProcessPolicy


class MockPipeline(Pipeline):
    filename = "mock"

    def __init__(self, data):
        super().__init__()
        self.data = pd.DataFrame(data)

    def should_refresh_with_logic(self, ctx: Context) -> bool:
        return False

    def process(self, ctx: Context) -> pd.DataFrame:
        return self.data

    def read_or_process(self, ctx: Context) -> pd.DataFrame:
        self._cached_result = self.data
        return self.data


@pytest.fixture
def mock_ctx():
    ctx = MagicMock(spec=Context)
    ctx.refresh_policy = ProcessPolicy.with_default()
    ctx.io = MagicMock()
    return ctx


def test_upload_payloads_person_shape(mock_ctx):
    pipeline = Pipeline.create(PeoplePayloads)

    # Mock dependencies
    pipeline.people = MockPipeline(
        [
            {
                "full_name": "Jan Kowalski",
                "krs_name": "Jan Kowalski",
                "pkw_name": "Jan Kowalski",
                "wiki_name": "Jan Kowalski",
                "first_name": "Jan",
                "last_name": "Kowalski",
                "rejestrio_id": ["123"],
                "employment": [],
                "elections": [
                    {
                        "election_type": "sejmu",
                        "party": "Test Party",
                        "election_year": 2023,
                        "teryt_powiat": ["1465"],
                        "teryt_wojewodztwo": ["1400"],
                    }
                ],
                "companies": [
                    {
                        "name": "Test Company Sp. z o.o.",
                        "krs": "0000123456",
                        "role": "Prezes",
                        "start": "2020-01-01",
                    }
                ],
                "articles": [{"url": "http://example.com/article1"}],
                "wikipedia": "https://pl.wikipedia.org/wiki/Jan_Kowalski",
            }
        ]
    )

    pipeline.companies = MockPipeline(
        [
            {
                "krs": "0000123456",
                "name": "Test Company Sp. z o.o.",
                "city": "Warszawa",
                "children": [],
                "teryt_code": "1465011",
            }
        ]
    )

    pipeline.regions = MockPipeline(
        [
            {
                "id": "14",
                "name": "mazowieckie",
                "type": "region",
                "level": "wojewodztwo",
                "parent_id": None,
            }
        ]
    )

    result_df = pipeline.process(mock_ctx)

    assert len(result_df) == 1  # 1 person

    payload = result_df.iloc[0]
    print(f"keys: {payload.keys()}")
    assert payload["name"] == "Jan Kowalski"
    assert payload["wikipedia"] == "https://pl.wikipedia.org/wiki/Jan_Kowalski"
    assert len(payload["companies"]) == 1
    assert payload["companies"][0]["krs"] == "0000123456"
    assert payload["companies"][0]["role"] == "Prezes"
    assert len(payload["elections"]) == 1
    assert payload["elections"][0]["committee"] == "Test Party"
    assert payload["elections"][0]["teryt"] == "1465"


def test_election_without_a_committee_sends_none(mock_ctx):
    """A candidacy the PKW listing records no committee for sends null.

    Not the string "None": the uploader drops null fields, so that would have
    reached the frontend as a committee somebody stood for.
    """
    row = pd.Series(
        {
            "elections": [
                {
                    "election_type": "sejmu",
                    "party": None,
                    "election_year": 2023,
                    "teryt_powiat": ["1465"],
                }
            ]
        }
    )

    elections = _extract_elections(row)

    assert len(elections) == 1
    assert elections[0].committee is None


def test_a_shouted_register_name_is_capitalised(mock_ctx):
    """A name a register records in capitals is not what the node is called.

    The columns the name is taken from disagree on case - the PKW-merged one
    shouts the surname by convention, and some of what the company register
    returns is in full capitals - and the payload's `name` is what the ingest
    names the node, so a shouted spelling used to reach the site verbatim and
    sit next to properly capitalised namesakes.
    """
    pipeline = Pipeline.create(PeoplePayloads)
    pipeline.people = MockPipeline(
        [
            {
                "full_name": "MAŁGORZATA MAKIETUK",
                "krs_name": "MAŁGORZATA MAKIETUK",
                "rejestrio_id": ["123"],
                "employment": [],
                "elections": [],
            },
            {
                "full_name": "Piotr van der Nibylok",
                "krs_name": "Piotr van der Nibylok",
                "rejestrio_id": ["456"],
                "employment": [],
                "elections": [],
            },
        ]
    )

    result_df = pipeline.process(mock_ctx)

    # The particle stays lowercase: it is part of the surname, and this is a
    # capitalisation rather than a `str.title()`.
    assert list(result_df["name"]) == ["Małgorzata Makietuk", "Piotr van der Nibylok"]


@pytest.mark.parametrize(
    ("stored", "expected"),
    [
        ("TRUE", True),
        ("FALSE", False),
        (True, True),
        (False, False),
        (None, None),
        (float("nan"), None),
        ("", None),
        ("Tak", None),
    ],
)
def test_a_candidacy_carries_whether_it_won(stored, expected, mock_ctx):
    """`candidacy_success` reaches the payload, and a loss is not a win.

    Every case here is one the shortcut gets wrong. `parse_yes_no` stores the
    flag as the *string* "TRUE" or "FALSE", so truthiness reads a recorded
    defeat as a victory; a payload read back from jsonl turns a missing value
    into a float NaN, which is truthy as well. Both have to come out as what
    PKW actually said, and "it said nothing" has to stay distinct from "it said
    no" - the register is silent for three quarters of its rows and all of them
    before 2010.
    """
    row = pd.Series(
        {
            "elections": [
                {
                    "election_type": "samorządu",
                    "party": "KW Testowy",
                    "election_year": 2024,
                    "teryt_powiat": ["1465"],
                    "candidacy_success": stored,
                }
            ]
        }
    )

    elections = _extract_elections(row)

    assert len(elections) == 1
    assert elections[0].elected is expected


def test_a_candidacy_nobody_recorded_a_result_for_says_nothing(mock_ctx):
    """A row with no `candidacy_success` key at all is silent, not a loss.

    The column is absent from whole elections rather than blank within them -
    1994, 1998, 2006 and 2014 record no result for anybody - so this is the
    ordinary case, not an edge one.
    """
    row = pd.Series(
        {
            "elections": [
                {
                    "election_type": "samorządu",
                    "party": "KW Testowy",
                    "election_year": 1998,
                    "teryt_powiat": ["1465"],
                }
            ]
        }
    )

    assert _extract_elections(row)[0].elected is None


@pytest.mark.parametrize(
    ("election_type", "office", "sent"),
    [
        # The seat, where `person_pkw` knows it.
        ("samorządu", "Rada miasta", "Rada miasta"),
        ("samorządu", "Prezydent", "Prezydent"),
        # Where it does not - or a `person_pkw` built before the column - the
        # payload says what it always has.
        ("samorządu", None, "Samorząd"),
        ("samorządu", float("nan"), "Samorząd"),
        ("samorządu", "Kandydat", "Samorząd"),
        # A national election is named by its kind, whatever the row says.
        ("sejmu", "Prezydent", "Sejm"),
    ],
)
def test_a_local_candidacy_is_sent_as_the_seat_it_was_for(
    mock_ctx, election_type, office, sent
):
    """Marcin Witko's council seat and mayoral race in 2010 were one row each
    of „Samorząd” in one town for one committee: indistinguishable, and two
    copies of one candidacy on his page."""
    row = pd.Series(
        {
            "elections": [
                {
                    "election_type": election_type,
                    "party": "KW Testowy",
                    "election_year": 2010,
                    "teryt_powiat": ["1016"],
                    "office": office,
                }
            ]
        }
    )

    assert _extract_elections(row)[0].election_type == sent


def test_upload_payloads_region_shape(mock_ctx):
    pipeline = Pipeline.create(RegionPayloads)

    pipeline.people = MockPipeline(
        {
            "full_name": [],
            "elections": [],
            "companies": [],
            "articles": [],
            "wikipedia": [],
        }
    )
    pipeline.companies = MockPipeline(
        {"krs": [], "name": [], "city": [], "children": [], "teryt_code": []}
    )
    pipeline.regions = MockPipeline(
        [
            {
                "id": "14",
                "name": "mazowieckie",
                "type": "region",
                "level": "wojewodztwo",
                "parent_id": None,
            },
            {
                "id": "1465",
                "name": "m. st. warszawa",
                "type": "region",
                "level": "powiat",
                "parent_id": "14",
            },
        ]
    )

    result_df = pipeline.process(mock_ctx)
    assert len(result_df) == 2

    # Wojewodztwo
    woj_row = result_df[result_df["entity_id"] == "14"].iloc[0]
    woj_payload = json.loads(woj_row["payload"])
    assert woj_payload["teryt"] == "14"
    assert woj_payload["type"] == "region"
    assert woj_payload["name"] == "Województwo mazowieckie"
    assert "edge" not in woj_payload

    # Powiat
    powiat_row = result_df[result_df["entity_id"] == "1465"].iloc[0]
    powiat_payload = json.loads(powiat_row["payload"])
    assert powiat_payload["teryt"] == "1465"
    assert powiat_payload["type"] == "region"
    assert powiat_payload["name"] == "Powiat m. st. warszawa"

    edge = powiat_payload["edge"]
    assert edge["source"] == "teryt14"
    assert edge["target"] == "teryt1465"
    assert edge["type"] == "owns"


def test_every_gmina_is_a_region_named_by_its_kind_only_where_a_name_is_shared(
    mock_ctx,
):
    """Every gmina and dzielnica, whether anything points at it or not; the
    parts of a gmina only when the register names one as an owner."""
    pipeline = Pipeline.create(RegionPayloads)
    pipeline.companies = MockPipeline(
        {"krs": ["1"], "name": ["Wodociągi"], "parents": [[{"teryt": "1406114"}]]}
    )

    def row(code: str, name: str, parent: str | None) -> dict:
        return {"id": code, "name": name, "type": "region", "parent_id": parent}

    pipeline.regions = MockPipeline(
        [
            row("22", "POMORSKIE", None),
            row("2215", "wejherowski", "22"),
            row("2215011", "Reda", "2215"),
            # A town and the villages around it, one name, one powiat.
            row("2215031", "Wejherowo", "2215"),
            row("2215102", "Wejherowo", "2215"),
            row("1406113", "Warka", "1406"),
            row("1406114", "Warka", "1406"),
            row("1406115", "Warka", "1406"),
            row("1465058", "Mokotów", "1465"),
            row("0264029", "Wrocław-Fabryczna", "0264"),
        ]
    )

    result_df = pipeline.process(mock_ctx)
    payloads = {
        payload["teryt"]: payload
        for payload in (json.loads(text) for text in result_df["payload"])
    }

    assert {code: payload["name"] for code, payload in payloads.items()} == {
        "22": "Województwo POMORSKIE",
        "2215": "Powiat wejherowski",
        "2215011": "Gmina Reda",
        "2215031": "Gmina miejska Wejherowo",
        "2215102": "Gmina wiejska Wejherowo",
        "1406113": "Gmina Warka",
        # A company names the town as its owner; nothing names the villages.
        "1406114": "Miasto Warka",
        "1465058": "Mokotów (Warszawa)",
    }
    # The two Wejherowo take over the name they shared, and nothing else does.
    assert payloads["2215031"]["replaces"] == ["Gmina Wejherowo"]
    assert payloads["2215102"]["replaces"] == ["Gmina Wejherowo"]
    assert "replaces" not in payloads["2215011"]
    assert payloads["2215102"]["edge"] == {
        "edge_id": "edge_teryt2215_teryt2215102_owns",
        "source": "teryt2215",
        "target": "teryt2215102",
        "type": "owns",
    }


def test_a_gmina_renamed_since_the_teryt_edition_goes_by_its_new_name(mock_ctx):
    # Both were „Nowe Miasto Lubawskie”: the town shares its name no more.
    pipeline = Pipeline.create(RegionPayloads)
    pipeline.companies = MockPipeline({"krs": [], "parents": []})
    pipeline.regions = MockPipeline(
        [
            {"id": code, "name": "Nowe Miasto Lubawskie", "parent_id": "2812"}
            for code in ("2812011", "2812052")
        ]
    )

    result_df = pipeline.process(mock_ctx)

    town, villages = (json.loads(text) for text in result_df["payload"])
    assert town["name"] == "Gmina Nowe Miasto Lubawskie"
    assert "replaces" not in town
    assert villages["name"] == "Gmina Bratian"


def test_upload_payloads_company_shape(mock_ctx, monkeypatch):
    """A company payload carries the categories the site stores.

    They used to be derived on the site from the `activity` codes below, which
    is why this asserts on the payload rather than on the mapping: the mapping
    has its own tests in `entities/tests/test_company_categories.py`, and what
    matters here is that the answer actually reaches the ingest endpoint.
    """
    pipeline = Pipeline.create(CompaniesPayloads)
    pipeline.companies = MockPipeline(
        [
            {
                # PKP SKM w Trojmiescie: only a PKD 2025 rail code
                "krs": "0000076705",
                "name": "PKP Szybka Kolej Miejska w Trojmiescie",
                "city": "Gdynia",
                "activity": ["49.12.Z", "49.31.Z", "52.21.B"],
                "is_public": True,
                "teryt_code": "2262",
            },
            {
                # Instytut Badawczy Drog i Mostow: carries 42.12 among ten
                # construction codes, and is not a railway
                "krs": "0000158240",
                "name": "Instytut Badawczy Drog i Mostow",
                "city": "Warszawa",
                "activity": ["72.19.Z", "42.11.Z", "42.12.Z"],
                "is_public": True,
            },
            {
                "krs": "0000999999",
                "name": "Szpital Powiatowy",
                "city": "Wolow",
                "activity": ["86.10.Z"],
                "is_public": True,
            },
        ]
    )
    monkeypatch.setattr(
        "analysis.payloads.company.KorytaCompanies",
        lambda *args, **kwargs: MockPipeline(
            [{"krs": krs} for krs in ("0000076705", "0000158240", "0000999999")]
        ),
    )

    result_df = pipeline.process(mock_ctx)
    by_krs = {row["krs"]: row for row in result_df.to_dict(orient="records")}
    assert set(by_krs) == {"0000076705", "0000158240", "0000999999"}

    assert by_krs["0000076705"]["categories"] == ["koleje"]
    assert by_krs["0000076705"]["teryt_code"] == "2262"
    # The raw codes still travel too - the site stores both
    assert by_krs["0000076705"]["activity"] == ["49.12.Z", "49.31.Z", "52.21.B"]

    assert by_krs["0000158240"]["categories"] == []
    assert by_krs["0000999999"]["categories"] == ["szpitale"]


def test_a_company_is_called_private_only_over_an_odpis(mock_ctx, monkeypatch):
    """`is_public: false` is an answer only where the register was read.

    Without an odpis - struck off, so api-krs answers 204, or never asked -
    nothing could have named a public owner, and the false is a default. The
    ingest writes `is_public` over anything not set by hand, so sending it
    turned a public company private; it is left out instead. `true` is
    evidence wherever it came from, and is always sent."""
    odpis = {"source": "api-krs", "source_krs": "api-krs.ms.gov.pl"}
    rejestr_io = {"source": "rejestr-io", "source_krs": "rejestr.io"}
    pipeline = Pipeline.create(CompaniesPayloads)
    pipeline.companies = MockPipeline(
        [
            {
                # MAZOWIECKI REGIONALNY FUNDUSZ POŻYCZKOWY: struck off.
                "krs": "0000224180",
                "name": "MAZOWIECKI REGIONALNY FUNDUSZ POŻYCZKOWY",
                "is_public": False,
                "sources": [rejestr_io],
            },
            {
                "krs": "0000000001",
                "name": "PRYWATNA",
                "is_public": False,
                "sources": [odpis, rejestr_io],
            },
            {
                # Public by REGON's code, with no odpis read.
                "krs": "0000000111",
                "name": "WIELKOPOLSKA SPÓŁKA GAZOWNICTWA",
                "is_public": True,
                "sources": [rejestr_io],
            },
        ]
    )
    monkeypatch.setattr(
        "analysis.payloads.company.KorytaCompanies",
        lambda *args, **kwargs: MockPipeline(
            [{"krs": krs} for krs in ("0000224180", "0000000001", "0000000111")]
        ),
    )

    by_krs = {
        row["krs"]: row for row in pipeline.process(mock_ctx).to_dict(orient="records")
    }

    assert pd.isna(by_krs["0000224180"]["is_public"])
    assert by_krs["0000000001"]["is_public"] is False
    assert by_krs["0000000111"]["is_public"] is True


def test_the_treasury_travels_as_a_flag_not_as_an_owner(mock_ctx, monkeypatch):
    """The Treasury is neither a company nor a territory.

    It has no KRS number - it is not in the register - so it cannot ride in
    `owners`, where the ingest would look it up with `findCompanyByKRS` and 404.
    It is not a territory either, so it must not ride in `owner_teryts`, where a
    lookup would either find nothing or, worse, let it compete with real regions
    for the company's seat. `owner_skarb_panstwa` is what carries it.
    """
    pipeline = Pipeline.create(CompaniesPayloads)
    pipeline.companies = MockPipeline(
        [
            {
                "krs": "0000322757",
                "name": "Polska Grupa Zbrojeniowa",
                "city": "Radom",
                "activity": [],
                "is_public": True,
                "parents": [
                    {"krs": None, "teryt": SKARB_PANSTWA},
                    {"krs": None, "teryt": "1465"},
                    {"krs": "0000019193", "teryt": None},
                ],
            },
            {
                "krs": "0000076705",
                "name": "PKP Szybka Kolej Miejska w Trojmiescie",
                "city": "Gdynia",
                "activity": [],
                "is_public": True,
                "parents": [{"krs": None, "teryt": "2261011"}],
            },
        ]
    )
    monkeypatch.setattr(
        "analysis.payloads.company.KorytaCompanies",
        lambda *args, **kwargs: MockPipeline(
            [{"krs": krs} for krs in ("0000322757", "0000076705")]
        ),
    )

    by_krs = {
        row["krs"]: row for row in pipeline.process(mock_ctx).to_dict(orient="records")
    }

    treasury = by_krs["0000322757"]
    assert treasury["owner_skarb_panstwa"] is True
    # ...and it is in neither of the lists the ingest resolves by lookup.
    assert treasury["owner_teryts"] == ["1465"]
    assert treasury["owners"] == ["0000019193"]

    # A company the Treasury does not own says so, rather than saying nothing.
    assert by_krs["0000076705"]["owner_skarb_panstwa"] is False


def test_split_owners_reads_every_shape_an_output_gives_back():
    entries = [
        {"krs": "37957", "teryt": None},
        Owner(krs=None, teryt="1261011"),
        {"krs": None, "teryt": SKARB_PANSTWA},
        "not an owner",
    ]
    expected = (["0000037957"], ["1261011"], True)
    assert split_owners(entries) == expected
    assert split_owners(np.array(entries, dtype=object)) == expected
    assert split_owners(None) == ([], [], False)
    assert split_owners(float("nan")) == ([], [], False)


def test_each_owner_s_stake_goes_beside_it_under_the_same_name():
    payload: dict = {}
    add_owners(
        payload,
        [
            Owner("0000028860", None, share=51.0),
            Owner(None, "1261011", source="wiki", share=9.09),
            Owner(None, SKARB_PANSTWA, share=1.48105e-05),
            Owner(None, "KOWR", share=0.5),
            # Nobody says how much.
            Owner(None, "22"),
        ],
        None,
    )

    assert payload == {
        "owners": ["0000028860"],
        "owner_teryts": ["1261011", "22"],
        "owner_skarb_panstwa": True,
        "owner_bodies": ["KOWR"],
        "owner_shares": {
            "0000028860": 51.0,
            "1261011": 9.09,
            SKARB_PANSTWA: 1.48105e-05,
            "KOWR": 0.5,
        },
    }


def test_a_former_owner_goes_apart_from_the_owners():
    """A site that does not know the field yet then draws none as an owner."""
    payload: dict = {}
    add_owners(
        payload,
        [{"krs": "386590", "teryt": None, "share": float("nan")}],
        np.array(
            [
                {"krs": "0000028860", "teryt": None, "until": "2023-06-01"},
                {"krs": None, "teryt": "2261011", "until": "2014-03-07"},
                {"krs": None, "teryt": SKARB_PANSTWA, "until": "2012-01-09"},
                # Whoever cannot say when is left out.
                {"krs": None, "teryt": "22", "until": None},
            ],
            dtype=object,
        ),
    )

    assert payload == {
        "owners": ["0000386590"],
        "owner_teryts": [],
        "owner_skarb_panstwa": False,
        "former_owners": [
            {"krs": "0000028860", "until": "2023-06-01"},
            {"teryt": "2261011", "until": "2014-03-07"},
            {"body": SKARB_PANSTWA, "until": "2012-01-09"},
        ],
    }


def test_a_public_founder_travels_in_the_owners_three_shapes(mock_ctx, monkeypatch):
    """Who set a foundation up, split the way its owners are.

    A company by KRS number, a gmina by TERYT code, the Treasury as a flag - and
    in fields of their own, because the ingest marks these edges as the
    founder's: a foundation holds no shares.
    """
    pipeline = Pipeline.create(CompaniesPayloads)
    pipeline.companies = MockPipeline(
        [
            {
                "krs": "0000042901",
                "name": "Fundacja Centrum Dokumentacji Czynu Niepodleglosciowego",
                "city": "Krakow",
                "activity": [],
                "is_public": True,
                "parents": [],
                "founded_by": [
                    {"krs": None, "teryt": "1261011"},
                    {"krs": None, "teryt": SKARB_PANSTWA},
                ],
            },
            {
                "krs": "0000765394",
                "name": "Fundacja Agencji Rozwoju Przemyslu",
                "city": "Warszawa",
                "activity": [],
                "is_public": True,
                "founded_by": [{"krs": "37957", "teryt": None}],
            },
        ]
    )
    monkeypatch.setattr(
        "analysis.payloads.company.KorytaCompanies",
        lambda *args, **kwargs: MockPipeline(
            [{"krs": krs} for krs in ("0000042901", "0000765394")]
        ),
    )

    by_krs = {
        row["krs"]: row for row in pipeline.process(mock_ctx).to_dict(orient="records")
    }

    cdcn = by_krs["0000042901"]
    assert cdcn["founder_teryts"] == ["1261011"]
    assert cdcn["founder_skarb_panstwa"] is True
    assert cdcn["founders"] == []
    # None of it is taken for a shareholder.
    assert cdcn["owners"] == []
    assert cdcn["owner_teryts"] == []
    assert cdcn["owner_skarb_panstwa"] is False

    assert by_krs["0000765394"]["founders"] == ["0000037957"]


def test_upload_payloads_carry_the_supervisory_body(mock_ctx, monkeypatch):
    """An SPZOZ payload says its supervisory organ is a rada spoleczna.

    The whole reason the field exists is that the site cannot work this out: it
    follows from `formaPrawna`, which never reaches a node. Asserted on the
    payload rather than on `supervisory_body()` - that has its own tests in
    `entities/tests/test_company_bodies.py` - because what matters here is that
    the answer travels.
    """
    pipeline = Pipeline.create(CompaniesPayloads)
    pipeline.companies = MockPipeline(
        [
            {
                # SP ZOZ Szpital Specjalistyczny nr I w Bytomiu: in the
                # associations register, so no PKD code at all.
                "krs": "0000079907",
                "name": "SP ZOZ Szpital Specjalistyczny nr I",
                "city": "Bytom",
                "activity": [],
                "form": "SAMODZIELNY PUBLICZNY ZAKŁAD OPIEKI ZDROWOTNEJ",
                "is_public": True,
            },
            {
                "krs": "0000076705",
                "name": "PKP Szybka Kolej Miejska w Trojmiescie",
                "city": "Gdynia",
                "activity": ["49.12.Z"],
                "form": "SPÓŁKA AKCYJNA",
                "is_public": True,
            },
            {
                # Struck off, so with no form: its odpis pełny names the organ.
                "krs": "0000004686",
                "name": "SZPITAL WOJEWÓDZKI WE WŁOCŁAWKU",
                "city": "Włocławek",
                "activity": [],
                "form": None,
                "is_public": True,
                "supervisory_organ": "rada_spoleczna",
            },
        ]
    )
    monkeypatch.setattr(
        "analysis.payloads.company.KorytaCompanies",
        lambda *args, **kwargs: MockPipeline(
            [{"krs": krs} for krs in ("0000079907", "0000076705", "0000004686")]
        ),
    )

    by_krs = {
        row["krs"]: row for row in pipeline.process(mock_ctx).to_dict(orient="records")
    }

    assert by_krs["0000079907"]["supervisory_body"] == "rada-spoleczna"
    # ...and the same form is the only thing that can file it under szpitale.
    assert by_krs["0000079907"]["categories"] == ["szpitale"]
    # Public and unpaid together, or its council would read as paid posts.
    assert by_krs["0000004686"]["supervisory_body"] == "rada-spoleczna"
    assert by_krs["0000004686"]["is_public"] is True
    # The empty string, not a missing key: it is what clears a stored value.
    assert by_krs["0000076705"]["supervisory_body"] == ""


def test_upload_payloads_say_whether_a_seat_is_paid(mock_ctx, monkeypatch):
    """A union of local governments says whether its statute pays for a seat,
    and why; any other company says "", which withdraws an answer the
    pipelines gave before."""
    pipeline = Pipeline.create(CompaniesPayloads)
    pipeline.companies = MockPipeline(
        [
            {
                "krs": "0000094303",
                "name": "Związek Powiatów Polskich",
                "city": "Warszawa",
                "activity": [],
                "form": "STOWARZYSZENIE",
                "is_public": True,
            },
            {
                "krs": "0000069153",
                "name": "Związek Miast Polskich",
                "city": "Poznań",
                "activity": [],
                "form": "STOWARZYSZENIE",
                "is_public": True,
            },
            {
                "krs": "0000076705",
                "name": "PKP Szybka Kolej Miejska w Trojmiescie",
                "city": "Gdynia",
                "activity": ["49.12.Z"],
                "form": "SPÓŁKA AKCYJNA",
                "is_public": True,
            },
        ]
    )
    monkeypatch.setattr(
        "analysis.payloads.company.KorytaCompanies",
        lambda *args, **kwargs: MockPipeline(
            [{"krs": krs} for krs in ("0000094303", "0000069153", "0000076705")]
        ),
    )

    by_krs = {
        row["krs"]: row for row in pipeline.process(mock_ctx).to_dict(orient="records")
    }

    # Honorowo, by § 12 ust. 2 of its statute.
    assert by_krs["0000094303"]["paid_seats"] == "unpaid"
    assert by_krs["0000094303"]["paid_seats_reason"] == seat_pay("0000094303").reason
    # Per-diems for each meeting, which count as pay (decision on 2026-11-19).
    assert by_krs["0000069153"]["paid_seats"] == "paid"
    assert by_krs["0000076705"]["paid_seats"] == ""
    assert by_krs["0000076705"]["paid_seats_reason"] == ""


def test_upload_payloads_carry_the_organ_the_register_names(mock_ctx, monkeypatch):
    """The other supervisory field, and the one that is only ever reported.

    `supervisory_body` above is derived from the form and always has an answer.
    This one is transcribed from `dzial2.organNadzoru` by
    `scrapers.krs.organs`, so a company whose odpis was never read carries no
    key at all - and the ingest leaves the stored value alone rather than
    clearing it. `legal_form` travels beside it for the same page.
    """
    pipeline = Pipeline.create(CompaniesPayloads)
    pipeline.companies = MockPipeline(
        [
            {
                "krs": "0000079907",
                "name": "SP ZOZ Szpital Specjalistyczny nr I",
                "city": "Bytom",
                "activity": [],
                "form": "SAMODZIELNY PUBLICZNY ZAKŁAD OPIEKI ZDROWOTNEJ",
                "supervisory_organ": "rada_spoleczna",
                "is_public": True,
            },
            {
                # Never met through an api-krs odpis, so no organ was read.
                "krs": "0000076705",
                "name": "PKP Szybka Kolej Miejska w Trojmiescie",
                "city": "Gdynia",
                "activity": ["49.12.Z"],
                "form": "SPÓŁKA AKCYJNA",
                "is_public": True,
            },
        ]
    )
    monkeypatch.setattr(
        "analysis.payloads.company.KorytaCompanies",
        lambda *args, **kwargs: MockPipeline(
            [{"krs": krs} for krs in ("0000079907", "0000076705")]
        ),
    )

    by_krs = {
        row["krs"]: row for row in pipeline.process(mock_ctx).to_dict(orient="records")
    }

    assert by_krs["0000079907"]["supervisory_organ"] == "rada_spoleczna"
    assert (
        by_krs["0000079907"]["legal_form"]
        == "SAMODZIELNY PUBLICZNY ZAKŁAD OPIEKI ZDROWOTNEJ"
    )
    # No organ read means no key, which is what stops the ingest clearing one
    # an earlier run stored. NaN is how `from_records` fills a column a row
    # never set; `clean_payload` is not what drops it, `submit_payload` is.
    assert pd.isna(by_krs["0000076705"]["supervisory_organ"])


def test_upload_payloads_carry_the_wikipedia_article(mock_ctx, monkeypatch):
    """The company's own article, and the sector it files a holding company in.

    Energa declares 70.10, holding company, and reaches no sector by its codes;
    its article is in "Przedsiebiorstwa energetyczne w Polsce". A company with
    no article carries no `wikipedia` key, so a link a reader added stays.
    """
    pipeline = Pipeline.create(CompaniesPayloads)
    pipeline.companies = MockPipeline(
        [
            {
                "krs": "0000271591",
                "name": "ENERGA",
                "city": "Gdańsk",
                "activity": ["70.10.Z"],
                "is_public": True,
                "parents": [{"krs": "0000028860", "teryt": None, "source": "wiki"}],
                "wikipedia": "https://pl.wikipedia.org/wiki/Energa",
                "wiki_categories": ["Orlen", "Przedsiębiorstwa energetyczne w Polsce"],
            },
            {
                "krs": "0000076705",
                "name": "PKP Szybka Kolej Miejska w Trojmiescie",
                "city": "Gdynia",
                "activity": ["49.12.Z"],
                "is_public": True,
                "parents": [],
                "wikipedia": None,
                "wiki_categories": [],
            },
        ]
    )
    monkeypatch.setattr(
        "analysis.payloads.company.KorytaCompanies",
        lambda *args, **kwargs: MockPipeline(
            [{"krs": krs} for krs in ("0000271591", "0000076705")]
        ),
    )

    by_krs = {
        row["krs"]: row for row in pipeline.process(mock_ctx).to_dict(orient="records")
    }

    energa = by_krs["0000271591"]
    assert energa["wikipedia"] == "https://pl.wikipedia.org/wiki/Energa"
    assert energa["categories"] == ["energetyka"]
    # An owner the article named travels as the register's would.
    assert energa["owners"] == ["0000028860"]
    assert pd.isna(by_krs["0000076705"]["wikipedia"])


def test_upload_payloads_file_the_treasury_s_companies_under_skarb_panstwa(
    mock_ctx, monkeypatch
):
    """Beside their sector: PKP S.A. is the Treasury's whole, and a railway.
    `treasury_share` comes back NaN, not None, for a company off the list."""
    pipeline = Pipeline.create(CompaniesPayloads)
    pipeline.companies = MockPipeline(
        [
            {
                "krs": "0000019193",
                "name": "POLSKIE KOLEJE PAŃSTWOWE",
                "activity": ["70.10.Z"],
                "is_public": True,
                "parents": [],
                "treasury_share": "100",
            },
            {
                "krs": "0000076705",
                "name": "PKP Szybka Kolej Miejska w Trojmiescie",
                "activity": ["49.12.Z"],
                "is_public": True,
                "parents": [],
                "treasury_share": float("nan"),
            },
        ]
    )
    monkeypatch.setattr(
        "analysis.payloads.company.KorytaCompanies",
        lambda *args, **kwargs: MockPipeline(
            [{"krs": krs} for krs in ("0000019193", "0000076705")]
        ),
    )

    by_krs = {
        row["krs"]: row for row in pipeline.process(mock_ctx).to_dict(orient="records")
    }

    assert by_krs["0000019193"]["categories"] == ["koleje", "skarb-panstwa"]
    assert by_krs["0000076705"]["categories"] == ["koleje"]
