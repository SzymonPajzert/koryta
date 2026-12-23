"""The PKW candidacies of a page no register person stands for: which are the
person's, and what the night sends."""

from dataclasses import asdict
from datetime import date
from types import SimpleNamespace
from unittest.mock import patch

import duckdb
import pandas as pd
import pytest

from analysis.payloads.pages import Page, Run, own_runs, pages_pkw, unregistered_pages
from analysis.payloads.person import PeoplePayloads
from analysis.payloads.priority import ON_SITE, PUBLISHED
from analysis.payloads.site import NEW_CANDIDACY, PERSON_FIELDS, SiteSnapshot
from entities.composite import Person

BORN = date(1970, 6, 15)
LOCAL, PARLIAMENT = "local", "parliament"


def page(**fields) -> Page:
    known = {
        "id": "page",
        "name": "Jan Modrzew",
        "born": BORN,
        "middle": "",
        "politician": False,
        "places": frozenset(),
        "removed": frozenset(),
    }
    return Page(**{**known, **fields})


def local(year: int, place: str, middle: str = "", born: int = 1970) -> Run:
    """A council run, by default of somebody the page's age."""
    return Run({"office": "Rada gminy"}, year, LOCAL, place, middle, born)


def sejm(year: int, place: str, middle: str = "") -> Run:
    return Run({"office": None}, year, PARLIAMENT, place, middle, None)


# ---------------------------------------------------------------------------
# Whose a run is


def test_another_middle_name_or_age_is_somebody_else_s():
    his = [local(2010, "1465"), local(2018, "1465", "adam")]
    others = [
        local(2010, "1465", "piotr"),
        # A year older: 49 on the day of the vote, when he was 48.
        local(2018, "1465", born=1969),
    ]

    assert own_runs(page(middle="Adam"), his + others) == his


def test_a_place_the_page_lost_a_run_in_is_off_in_every_year():
    his, there = local(2010, "1465"), local(2006, "2466")
    runs = [his, there, local(2014, "2466")]

    def lost(year: str, kind: str | None) -> Page:
        return page(removed=frozenset({(year, kind, "2466")}))

    assert own_runs(lost("2014", LOCAL), runs) == [his]
    # One stored without its office is of either election of its year.
    assert own_runs(lost("2014", None), runs) == [his]
    # None of these is the run it lost, so the place is nobody's yet.
    assert own_runs(lost("2014", "european"), runs) == runs
    assert own_runs(lost("2018", LOCAL), runs) == runs


def test_the_person_s_middle_name_stays_in_a_place_lost_to_a_namesake():
    went, unnamed = sejm(2007, "14"), sejm(2011, "14")
    then, later = sejm(2007, "14", "adam"), sejm(2027, "14", "adam")
    runs = [went, unnamed, then, later]

    def lost(middle: str) -> Page:
        return page(
            middle=middle,
            places=frozenset({"14"}),
            removed=frozenset({("2007", PARLIAMENT, "14")}),
        )

    # Of the two in 2007 the one that went is the one without their name.
    assert own_runs(lost("Adam"), runs) == [then, later]
    # It bore their name: nothing is left to tell the others by.
    assert own_runs(lost("Adam"), [unnamed, then, later]) == []
    # Another middle name there is no more the person's than none.
    assert own_runs(lost(""), [went, later]) == []


def test_of_two_places_in_one_election_one_is_a_namesake_s():
    here, there = local(2010, "1465"), local(2010, "2466")
    also_there = local(2002, "2466")
    runs = [here, there, also_there]

    # The page holds a run in the one: every run in the other goes.
    assert own_runs(page(places=frozenset({"14"})), runs) == [here]
    # Or the middle name is the person's.
    named = local(2010, "1465", "adam")
    assert own_runs(page(middle="Adam"), [named, there, also_there]) == [named]
    # Which a run of his there may bear as well.
    moved = local(2018, "2466", "adam")
    assert own_runs(page(middle="Adam"), [named, there, moved]) == [named, moved]
    # Where nothing tells, the reviewers do.
    assert own_runs(page(), runs) == runs


def test_a_region_and_a_town_in_it_are_one_place():
    runs = [local(2010, "1465"), local(2010, "14")]

    assert own_runs(page(places=frozenset({"14"})), runs) == runs


def test_a_run_with_no_age_needs_a_person_known_to_stand():
    run = sejm(2015, "14")

    assert own_runs(page(), [run]) == []
    assert own_runs(page(politician=True), [run]) == [run]
    assert own_runs(page(places=frozenset({"24"})), [run]) == [run]
    council = local(2010, "2466")
    assert own_runs(page(), [council, run]) == [council, run]


def test_beside_a_namesake_a_run_with_no_age_needs_a_name_or_a_region():
    namesake = local(2018, "3064", "piotr", born=1955)
    stands = page(middle="Adam", places=frozenset({"14"}))
    near, far = sejm(2015, "14"), sejm(2019, "24")
    named = sejm(2011, "24", "adam")

    assert own_runs(stands, [near, far]) == [near, far]
    assert own_runs(stands, [namesake, near, far]) == [near]
    # A run bearing the person's middle name says they stood there too.
    assert own_runs(stands, [namesake, near, far, named]) == [near, named, far]
    # Podlaskie votes to the European Parliament in one district with Olsztyn's.
    in_podlaskie = page(places=frozenset({"20"}))
    european = Run({"office": None}, 2014, "european", "28", "", None)
    assert own_runs(in_podlaskie, [namesake, european]) == [european]
    assert own_runs(in_podlaskie, [namesake, sejm(2015, "28")]) == []
    # One bearing the namesake's is theirs, where the page gives no middle name.
    theirs = sejm(2015, "14", "piotr")
    assert own_runs(page(places=frozenset({"14"})), [namesake, theirs]) == []


# ---------------------------------------------------------------------------
# Which pages


def frames(*people: dict, edges=(), removed=(), register=(), articles=()) -> list:
    return [
        pd.DataFrame([{"type": "person", **person} for person in people]).reindex(
            columns=[
                *("id", "type", "name", "birthDate", "wikipedia", "rejestrIo"),
                *("deleted", "merged_into"),
            ]
        ),
        pd.DataFrame(edges, columns=["source", "target", "type", "deleted"]),
        pd.DataFrame(removed, columns=["koryta_id", "teryt", "year", "kind"]),
        pd.DataFrame(register, columns=["rejestrio_id", "full_name", "birth_date"]),
        pd.DataFrame(
            articles, columns=["source", "birth_date", "second_name", "is_polityk"]
        ),
    ]


DATED = {"id": "page", "name": "Jan Modrzew", "birthDate": "1970-06-15"}
ENTRY = "https://rejestr.io/osoby/7/jan-modrzew"


@pytest.mark.parametrize(
    ("fields", "register", "kept"),
    [
        ({}, [], True),
        ({"birthDate": "1970"}, [], False),
        ({"birthDate": None}, [], False),
        ({"name": "Modrzew"}, [], False),
        ({"deleted": True}, [], False),
        ({"merged_into": "other"}, [], False),
        # Somebody of the register: by the entry, or the name and the day.
        ({"rejestrIo": ENTRY}, [(["7"], ["Jan Modrzew"], "1980-01-01")], False),
        ({"rejestrIo": ENTRY}, [(["8"], ["Jan Modrzew"], "1980-01-01")], True),
        ({}, [([], ["Jan Adam Modrzew"], "1970-06-15")], False),
        ({}, [([], ["Jan Modrzew"], "1970-06-16")], True),
    ],
)
def test_only_a_dated_page_nobody_of_the_register_stands_for(fields, register, kept):
    pages = unregistered_pages(*frames({**DATED, **fields}, register=register))

    assert [page.id for page in pages] == (["page"] if kept else [])


def test_a_page_is_told_by_its_article_and_the_runs_it_holds_and_lost():
    link = "https://pl.wikipedia.org/wiki/Jan_Modrz%C3%B3w"
    article = ("https://pl.wikipedia.org/wiki/Jan_Modrzów", None, "adam", "Polityk")

    def told(born: str | None, article_born: str | None) -> list[Page]:
        return unregistered_pages(
            *frames(
                {**DATED, "birthDate": born, "wikipedia": link},
                edges=[
                    ("page", "teryt14", "election", None),
                    ("page", "teryt2466", "election", True),
                    ("page", "place", "employed", None),
                ],
                removed=[("page", "2466", "2010", LOCAL)],
                articles=[(article[0], article_born, *article[2:])],
            )
        )

    [page] = told(None, "1970-06-15")
    assert (page.born, page.middle, page.politician) == (BORN, "adam", True)
    assert page.places == {"14"} and page.removed == {("2010", LOCAL, "2466")}
    # One that gives only the year still says the rest.
    [page] = told("1970-06-15", None)
    assert (page.born, page.middle, page.politician) == (BORN, "adam", True)
    # An article of somebody born on another day says nothing.
    [page] = told("1970-06-15", "1970-06-16")
    assert (page.middle, page.politician) == ("", False)


# ---------------------------------------------------------------------------
# What is sent


def pkw_row(year: str, kind: str, teryt: str, **fields) -> dict:
    return {
        "pkw_name": "MODRZEW Jan",
        "first_name": "Jan",
        "middle_name": None,
        "last_name": "Modrzew",
        "election_year": year,
        "election_type": kind,
        "teryt_candidacy": teryt,
        "teryt_living": None,
        "birth_year": 1970,
        "candidacy_success": "FALSE",
        "party": "KW JEDEN",
        "office": "Rada gminy",
        **fields,
    }


@pytest.fixture
def con():
    return duckdb.connect()


def test_the_runs_go_up_as_any_person_s_by_the_page_s_id(con):
    found = pages_pkw(
        SimpleNamespace(con=con),  # type: ignore[arg-type]
        [page(places=frozenset({"1465"}))],
        pd.DataFrame(
            [
                pkw_row("2010", "samorządu", "146501", office="Wójt"),
                # The run-off of the same race.
                pkw_row(
                    *("2010", "samorządu", "146501"),
                    office="Wójt",
                    candidacy_success="TRUE",
                ),
                # The sejmik's region is no other place than the town in it.
                pkw_row("2018", "samorządu", "146501"),
                pkw_row("2018", "samorządu", "140000", office="Sejmik"),
                pkw_row(
                    *("2019", "sejmu", "14"),
                    birth_year=None,
                    office=None,
                    party="Komitet Wyborczy Platforma Obywatelska RP",
                ),
                pkw_row("1994", "samorządu", "146501", office=None),
                pkw_row("2010", "samorządu", "146501", first_name="Anna"),
            ]
        ),
        None,
    )
    site = SiteSnapshot(
        pd.DataFrame(
            [
                {
                    **{"id": "page", "type": "person", "name": "Jan Modrzew"},
                    "parties": ["PO", "PSL"],
                },
                *(
                    {"id": f"teryt{code}", "type": "region", "teryt": code}
                    for code in ("14", "1465")
                ),
            ]
        ),
        pd.DataFrame(),
    )
    pipeline = PeoplePayloads()
    pipeline.pages = SimpleNamespace(read_or_process=lambda ctx: found)  # type: ignore[assignment]

    [payload] = pipeline.page_payloads(None, site, [])  # type: ignore[arg-type]

    assert [
        (run.election_year, run.election_type, run.teryt, run.elected)
        for run in payload.elections
    ] == [
        ("2010", "Wójt", "1465", True),
        ("2018", "Sejmik", "14", False),
        ("2018", "Rada gminy", "1465", False),
        ("2019", "Sejm", "14", False),
    ]
    assert payload.korytaId == "page"
    # Which of the page's own parties is the main one, but no party of a run
    # nobody has looked at.
    assert (payload.parties, payload.mainParty) == (None, "PO")
    assert set(site.changes(asdict(payload))) == {NEW_CANDIDACY, PERSON_FIELDS}
    # Not twice, and not for a page the export lacks.
    reached = Person("Jan Modrzew", [], [], [], korytaId="page")
    assert pipeline.page_payloads(None, site, [reached]) == []  # type: ignore[arg-type]
    empty = SiteSnapshot(pd.DataFrame(), pd.DataFrame())
    assert pipeline.page_payloads(None, empty, []) == []  # type: ignore[arg-type]


def test_a_surname_of_several_words_is_looked_up_whole(con):
    found = pages_pkw(
        SimpleNamespace(con=con),  # type: ignore[arg-type]
        [page(name="Jan Adam Lipa van Dąb", middle="Adam Lipa van")],
        pd.DataFrame(
            [
                pkw_row("2014", "samorządu", "146501", last_name="Lipa van Dąb"),
                pkw_row("2018", "samorządu", "146501", last_name="LIPA-VAN DĄB"),
                pkw_row("2018", "samorządu", "146501", last_name="Lipa"),
            ]
        ),
        None,
    )

    assert [run["election_year"] for run in found["elections"][0]] == ["2014", "2018"]


@pytest.mark.parametrize(("live", "main"), [(True, None), (False, "PSL")])
def test_a_published_page_gets_no_main_party_off_a_run_nobody_has_seen(live, main):
    site = SiteSnapshot(
        pd.DataFrame(
            [
                {
                    **{"id": "page", "type": "person", "name": "Jan Modrzew"},
                    **{"parties": ["PO", "PSL"], "published": live},
                },
                {"id": "teryt14", "type": "region", "teryt": "14"},
            ]
        ),
        pd.DataFrame(),
    )
    run = {
        **{"election_year": "2019", "election_type": "sejmu"},
        "teryt_candidacy_powiat": "14",
        "party": "KOMITET WYBORCZY POLSKIE STRONNICTWO LUDOWE",
    }
    row = {"koryta_id": "page", "name": "Jan Modrzew", "elections": [run]}
    pipeline = PeoplePayloads()
    pipeline.pages = SimpleNamespace(  # type: ignore[assignment]
        read_or_process=lambda ctx: pd.DataFrame([row])
    )

    [payload] = pipeline.page_payloads(None, site, [])  # type: ignore[arg-type]

    assert (payload.parties, payload.mainParty) == (None, main)


@pytest.mark.parametrize(("live", "tier"), [(True, PUBLISHED), (False, ON_SITE)])
def test_the_night_sends_a_page_with_the_others_it_would_change(live, tier):
    row = {
        "koryta_id": "page",
        "name": "Jan Modrzew",
        "elections": [
            {
                "election_year": "2019",
                "election_type": "sejmu",
                "teryt_candidacy_powiat": "14",
                "party": "KW JEDEN",
            }
        ],
    }
    site = SiteSnapshot(
        pd.DataFrame(
            [
                {"id": "page", "type": "person", "name": "Jan Modrzew"},
                {"id": "teryt14", "type": "region", "teryt": "14"},
            ]
        ),
        pd.DataFrame(),
    )
    pipeline = PeoplePayloads()
    pipeline.pages = SimpleNamespace(  # type: ignore[assignment]
        read_or_process=lambda ctx: pd.DataFrame([row])
    )
    pipeline.people = SimpleNamespace(public_companies=lambda ctx: frozenset())  # type: ignore[assignment]
    with (
        patch.object(pipeline, "registered_people", return_value=pd.DataFrame()),
        patch.object(pipeline, "site_snapshot", return_value=site),
        patch.object(
            pipeline, "published_people", return_value={"page"} if live else set()
        ),
        patch.object(pipeline, "noted_pages", return_value={}),
    ):
        [pick] = pipeline.prioritised(None, date(2026, 12, 24), 30, ())  # type: ignore[arg-type]

    assert (pick.person.korytaId, pick.tier, pick.since) == ("page", tier, "2019-01-01")
