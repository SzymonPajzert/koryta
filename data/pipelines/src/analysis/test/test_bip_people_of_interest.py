import duckdb
import pandas as pd
import pytest

from analysis.bip_people_of_interest import (
    BipPeopleOfInterest,
    candidacy_key,
    names_a_supervisory_seat,
    pages_with_a_public_post,
    people_of_interest,
    priority,
    unit_level,
)
from analysis.people import PeopleMerged
from entities.bip import BipPersonOfInterest
from scrapers.bip.units import terc_index
from scrapers.koryta.download import KorytaEdges, KorytaNodes, KorytaPeople
from scrapers.pkw.process import PeoplePKW
from scrapers.stores import _annotated_classes, iterate_pipeline


def election(year, office, powiat, success="TRUE", kind="samorządu"):
    return {
        "election_year": year,
        "election_type": kind,
        "office": office,
        "teryt_candidacy_powiat": powiat,
        "candidacy_success": success,
    }


def merged(
    koryta_id, rejestrio, first, last, born, birth_date, elections, krs_year=None
):
    return {
        "koryta_id": koryta_id,
        "rejestrio_id": rejestrio,
        "base_first_name": first,
        "base_last_name": last,
        "pkw_birth_year": born,
        "birth_year": krs_year if krs_year is not None else born,
        "birth_date": birth_date,
        "elections": elections,
    }


def pkw(first, middle, last, year, teryt, office, born, success="TRUE", age=None):
    return {
        "first_name": first,
        "middle_name": middle,
        "last_name": last,
        "election_year": str(year),
        "election_type": "samorządu",
        "candidacy_success": success,
        "teryt_candidacy": teryt,
        "office": office,
        "birth_year": born,
        "age": str(age if age is not None else year - born),
    }


@pytest.fixture
def frames():
    people = pd.DataFrame(
        [
            # on the site and published; KRS knows the birth date
            merged(
                "k1",
                ["111"],
                "jan",
                "kowalski",
                1960,
                "1960-05-01",
                [
                    election(2024, "Rada gminy", "1201"),
                    election(2018, "Rada gminy", "1201"),
                    election(2014, "Rada gminy", "1201"),  # before `since`
                    election(2024, "Wójt", "1201", success="FALSE"),
                ],
            ),
            # not on the site, no birth date; a powiat seat (Łódź's diacritics folded)
            merged(
                None,
                ["222"],
                "łukasz",
                "żyrafiak",
                1975,
                None,
                [
                    election(2024, "Rada powiatu", "1003"),
                ],
            ),
            # the same human under a second register entry: one candidacy, two entries
            merged(
                None,
                ["333"],
                "jan",
                "kowalski",
                1961,
                None,
                [
                    election(2024, "Rada gminy", "1201"),
                ],
            ),
            # a draft page without a birth date whose PKW row is missing: no tuple
            merged(
                "k2",
                ["444"],
                "anna",
                "nowak",
                1970,
                None,
                [
                    election(2024, "Rada miasta", "1261"),
                ],
            ),
        ]
    )
    person_pkw = pd.DataFrame(
        [
            pkw("Jan", "Maria", "Kowalski", 2024, "120105", "Rada gminy", 1960),
            pkw("Jan", "Maria", "Kowalski", 2018, "120105", "Rada gminy", 1960),
            pkw("Jan", "Maria", "Kowalski", 2014, "120105", "Rada gminy", 1960),
            pkw(
                "Jan",
                "Maria",
                "Kowalski",
                2024,
                "120105",
                "Wójt",
                1960,
                success="FALSE",
            ),
            # a namesake on the same council, twenty years younger
            pkw("Jan", None, "Kowalski", 2024, "120105", "Rada gminy", 1980),
            pkw("Łukasz", None, "Żyrafiak", 2024, "100300", "Rada powiatu", 1975),
        ]
    )
    koryta = pd.DataFrame(
        [
            {
                "id": "k1",
                "is_public": True,
                "birth_date": None,
                "merged_into": None,
            },  # page shows none
            {"id": "k2", "is_public": False, "birth_date": None, "merged_into": None},
            {"id": "k9", "is_public": True, "birth_date": None, "merged_into": "k1"},
        ]
    )
    return people, person_pkw, koryta


def test_one_row_per_won_candidacy_since(frames):
    out = people_of_interest(duckdb.connect(), *frames, since=2018)
    got = {(r.last_name, r.election_year, r.office, r.teryt) for r in out.itertuples()}
    assert got == {
        ("Kowalski", 2024, "Rada gminy", "120105"),
        ("Kowalski", 2018, "Rada gminy", "120105"),
        ("Żyrafiak", 2024, "Rada powiatu", "100300"),
    }


def test_rows_carry_the_unit_people_and_priority(frames):
    out = people_of_interest(duckdb.connect(), *frames, since=2018).set_index(
        ["last_name", "election_year"]
    )
    jan = out.loc[("Kowalski", 2024)]
    assert jan.full_name == "Jan Maria Kowalski"
    assert jan.unit_level == "gmina"
    assert list(jan.koryta_ids) == ["k1"]
    assert list(jan.rejestrio_ids) == ["111", "333"]
    assert not jan.page_has_birth_date
    assert jan.on_site and jan.published
    assert jan.priority == 3  # published: verified already, so last
    assert jan.namesakes == 1  # the younger Jan Kowalski on the same council
    zyrafiak = out.loc[("Żyrafiak", 2024)]
    assert zyrafiak.unit_level == "powiat" and not zyrafiak.on_site
    assert zyrafiak.priority == 2  # no page yet
    assert zyrafiak.pkw_age == 49


def test_younger_namesake_is_not_joined_to_the_older_person(frames):
    people, person_pkw, koryta = frames
    out = people_of_interest(duckdb.connect(), people, person_pkw, koryta, since=2024)
    births = {(r.last_name, r.pkw_birth_year) for r in out.itertuples()}
    assert ("Kowalski", 1980) not in births


def test_key_is_stable_and_names_the_candidacy(frames):
    first = people_of_interest(duckdb.connect(), *frames, since=2018)
    again = people_of_interest(duckdb.connect(), *frames, since=2018)
    assert list(first.key) == list(again.key)
    assert first.key.is_unique
    row = first.iloc[0]
    assert row.key == candidacy_key(
        row.teryt,
        row.office,
        row.election_year,
        row.first_name,
        row.middle_name,
        row.last_name,
        row.pkw_birth_year,
    )


def test_output_reads_back_as_dataclasses(frames):
    out = people_of_interest(duckdb.connect(), *frames, since=2018)
    rows = list(iterate_pipeline(out, BipPersonOfInterest))
    assert all(isinstance(r, BipPersonOfInterest) for r in rows)
    assert {r.teryt for r in rows} == {"120105", "100300"}


def test_refuses_a_pkw_output_without_offices(frames):
    people, person_pkw, koryta = frames
    with pytest.raises(ValueError, match="office"):
        people_of_interest(
            duckdb.connect(), people, person_pkw.drop(columns=["office"]), koryta
        )


def test_priority_puts_drafts_first_and_published_pages_last():
    # Szymon, 10-29: drafts are what nobody has verified yet
    assert priority(published=False, on_site=True, page_has_birth_date=False) == 0
    assert priority(published=False, on_site=True, page_has_birth_date=True) == 1
    assert priority(published=False, on_site=False, page_has_birth_date=False) == 2
    assert priority(published=True, on_site=True, page_has_birth_date=False) == 3
    assert priority(published=True, on_site=True, page_has_birth_date=True) == 3


def test_whether_the_page_shows_a_birth_date(frames):
    people, person_pkw, koryta = frames
    koryta.loc[koryta.id == "k1", "birth_date"] = "1960-05-01T00:00:00"
    out = people_of_interest(duckdb.connect(), people, person_pkw, koryta, since=2024)
    jan = out[out.last_name == "Kowalski"].iloc[0]
    assert jan.page_has_birth_date and jan.priority == 3  # published


def test_unit_level():
    assert unit_level("120000") == "wojewodztwo"
    assert unit_level("120100") == "powiat"
    assert unit_level("120105") == "gmina"
    assert unit_level("146502") == "gmina"


def test_sources_are_declared_so_the_runner_builds_them():
    # A string annotation (from __future__ import annotations) is not a class,
    # and the runner would leave the pipeline without its sources.
    sources = dict(_annotated_classes(BipPeopleOfInterest))
    assert sources["people"] is PeopleMerged
    assert sources["pkw"] is PeoplePKW
    assert sources["koryta"] is KorytaPeople
    assert sources["nodes"] is KorytaNodes
    assert sources["edges"] is KorytaEdges


def test_double_surname_joins_whatever_the_separator(frames):
    people, person_pkw, koryta = frames
    people = pd.concat(
        [
            people,
            pd.DataFrame(
                [
                    merged(
                        None,
                        ["555"],
                        "ewa",
                        "razik trziszka",
                        1970,
                        None,
                        [election(2024, "Rada gminy", "1201")],
                    )
                ]
            ),
        ],
        ignore_index=True,
    )
    person_pkw = pd.concat(
        [
            person_pkw,
            pd.DataFrame(
                [pkw("Ewa", None, "RAZIK-TRZISZKA", 2024, "120105", "Rada gminy", 1970)]
            ),
        ],
        ignore_index=True,
    )
    out = people_of_interest(duckdb.connect(), people, person_pkw, koryta, since=2024)
    assert "RAZIK-TRZISZKA" in set(out.last_name)


def test_no_register_birth_date_goes_in_or_out(frames):
    people, person_pkw, koryta = frames
    people["birth_date"] = "1111-11-11"  # the register's, sentinel
    people["birth_year"] = 1111
    out = people_of_interest(duckdb.connect(), people, person_pkw, koryta, since=2018)
    assert "1111" not in out.to_json()
    assert not {c for c in out.columns if "birth_date" in c} - {"page_has_birth_date"}
    # and the register's columns are not needed at all
    bare = people.drop(columns=["birth_date", "birth_year"])
    again = people_of_interest(duckdb.connect(), bare, person_pkw, koryta, since=2018)
    assert list(again.key) == list(out.key)


def test_pkw_rows_of_one_person_two_years_apart_join(frames):
    people, person_pkw, koryta = frames
    # PeopleMerged attached the 1958 record; the 2024 row says 1960 (wiek is
    # counted on different days in different elections).
    people.loc[0, "pkw_birth_year"] = 1958
    out = people_of_interest(duckdb.connect(), people, person_pkw, koryta, since=2024)
    assert ("Kowalski", 1960) in {
        (r.last_name, r.pkw_birth_year) for r in out.itertuples()
    }


def test_a_mayor_who_also_won_a_council_seat_is_one_person(frames):
    people, person_pkw, koryta = frames
    person_pkw = pd.concat(
        [
            person_pkw,
            pd.DataFrame(
                [pkw("Łukasz", None, "Żyrafiak", 2024, "100300", "Wójt", 1975)]
            ),
        ],
        ignore_index=True,
    )
    out = people_of_interest(duckdb.connect(), people, person_pkw, koryta, since=2024)
    assert out[out.last_name == "Żyrafiak"].namesakes.max() == 0


def test_a_candidacy_with_an_undated_page_counts_as_undated(frames):
    people, person_pkw, koryta = frames
    people.loc[2, "koryta_id"] = (
        "k3"  # the second register entry of Jan, on its own page
    )
    koryta = pd.concat(
        [
            koryta,
            pd.DataFrame(
                [
                    {
                        "id": "k3",
                        "is_public": False,
                        "birth_date": "1960-05-01",
                        "merged_into": None,
                    }
                ]
            ),
        ],
        ignore_index=True,
    )
    out = people_of_interest(duckdb.connect(), people, person_pkw, koryta, since=2024)
    jan = out[out.last_name == "Kowalski"].iloc[0]
    assert sorted(jan.koryta_ids) == ["k1", "k3"]
    assert not jan.page_has_birth_date and jan.priority == 3  # k1 is published


def test_rows_name_their_unit_for_people(frames):
    terc = terc_index(
        pd.DataFrame(
            [
                ("12", "", "", "", "MAŁOPOLSKIE"),
                ("12", "01", "", "", "bocheński"),
                ("12", "01", "05", "3", "Nowy Wiśnicz"),
                ("10", "", "", "", "ŁÓDZKIE"),
                ("10", "03", "", "", "kutnowski"),
            ],
            columns=["WOJ", "POW", "GMI", "RODZ", "NAZWA"],
        )
    )
    out = people_of_interest(duckdb.connect(), *frames, since=2018, terc=terc)
    names = dict(zip(out.teryt, out.unit_name))
    assert names["120105"] == "Nowy Wiśnicz (gmina miejsko-wiejska)"
    assert names["100300"] == "powiat kutnowski"
    plain = people_of_interest(duckdb.connect(), *frames, since=2018)
    assert set(plain.unit_name) == {""}


def test_a_draft_comes_before_a_person_with_no_page(frames):
    people, person_pkw, koryta = frames
    koryta.loc[koryta.id == "k1", "is_public"] = False  # Jan's page is a draft
    out = people_of_interest(duckdb.connect(), people, person_pkw, koryta, since=2024)
    order = list(out.last_name)
    assert order.index("Kowalski") < order.index("Żyrafiak")
    assert out[out.last_name == "Kowalski"].priority.iloc[0] == 0


def site_nodes():
    return pd.DataFrame(
        [
            {
                "id": "spolka",
                "type": "place",
                "isPublic": True,
                "supervisoryBody": None,
            },
            {
                "id": "prywatna",
                "type": "place",
                "isPublic": None,
                "supervisoryBody": None,
            },
            {
                "id": "nieznana",
                "type": "place",
                "isPublic": False,
                "supervisoryBody": None,
            },
            {
                "id": "szpital",
                "type": "place",
                "isPublic": True,
                "supervisoryBody": "rada-spoleczna",
            },
        ]
    )


def job(source, target, name="Prezes Zarządu", deleted=None, type="employed"):
    return {
        "source": source,
        "target": target,
        "type": type,
        "name": name,
        "deleted": deleted,
    }


def test_a_public_post_is_a_paid_one_at_a_public_company():
    edges = pd.DataFrame(
        [
            job("ended", "spolka"),  # ended posts count: no dates are read
            job("private", "prywatna"),
            job("unknown", "nieznana"),  # isPublic false: nobody knows the owner
            job("removed", "spolka", deleted=True),
            job("unpaid", "szpital", name="Członek Rady Społecznej"),
            job("director", "szpital", name="Dyrektor"),
            job("supervisor", "spolka", name="Rada Nadzorcza"),
            job("candidate", "spolka", type="election"),
        ]
    )
    assert pages_with_a_public_post(site_nodes(), edges) == {
        "ended",
        "director",
        "supervisor",
    }


def test_no_post_counts_where_the_statute_pays_nobody():
    # A union of gminas whose statute pays nobody, and a hospital whose statute
    # pays its rada społeczna: the export leaves `paidSeats` NaN elsewhere.
    nodes = pd.concat(
        [
            site_nodes(),
            pd.DataFrame(
                [
                    {
                        "id": "zwiazek",
                        "type": "place",
                        "isPublic": True,
                        "supervisoryBody": None,
                        "paidSeats": False,
                    },
                    {
                        "id": "szpital-platny",
                        "type": "place",
                        "isPublic": True,
                        "supervisoryBody": "rada-spoleczna",
                        "paidSeats": True,
                    },
                ]
            ),
        ],
        ignore_index=True,
    )
    edges = pd.DataFrame(
        [
            job("mayor", "zwiazek", name="Zarząd"),
            job("auditor", "zwiazek", name="Rada Nadzorcza"),
            job("paid-council", "szpital-platny", name="Rada Społeczna"),
            job("unpaid", "szpital", name="Członek Rady Społecznej"),
            job("ended", "spolka"),
        ]
    )
    assert pages_with_a_public_post(nodes, edges) == {"paid-council", "ended"}


def test_flags_read_off_disk_as_numbers_and_text():
    nodes = site_nodes().astype({"isPublic": object})
    nodes.loc[nodes.id == "spolka", "isPublic"] = "True"
    edges = pd.DataFrame(
        [job("a", "spolka", deleted=0.0), job("b", "spolka", deleted=1.0)]
    )
    assert pages_with_a_public_post(nodes, edges) == {"a"}


def test_a_supervisory_seat_in_any_spelling():
    assert names_a_supervisory_seat("Przewodniczący Rady Społecznej")
    assert names_a_supervisory_seat("rada nadzorcza")
    assert not names_a_supervisory_seat("Zarząd")
    assert not names_a_supervisory_seat("radny dzielnicy")
    assert not names_a_supervisory_seat(None)


def test_rows_say_whether_a_page_has_a_public_post(frames):
    out = people_of_interest(
        duckdb.connect(), *frames, since=2018, public_posts={"k1"}
    ).set_index(["last_name", "election_year"])
    assert out.loc[("Kowalski", 2024)].public_post == True  # noqa: E712
    assert out.loc[("Żyrafiak", 2024)].public_post == False  # noqa: E712 - no page
    unasked = people_of_interest(duckdb.connect(), *frames, since=2018)
    assert unasked.public_post.isna().all()
    rows = list(iterate_pipeline(unasked, BipPersonOfInterest))
    assert {r.public_post for r in rows} == {None}


def named(person_pkw: pd.DataFrame) -> pd.DataFrame:
    """The fixture's PeoplePKW rows with the columns KBW's changes join on."""
    return person_pkw.assign(
        pkw_name=person_pkw["last_name"].str.upper() + " " + person_pkw["first_name"],
        party="KWW RAZEM",
    )


def change(person_pkw: pd.DataFrame, last: str, year: int, role: str, day: str) -> dict:
    # Two Jan Kowalskis on one council share a PKW name: a change is both rows'.
    row = named(person_pkw)[
        (person_pkw["last_name"] == last) & (person_pkw["election_year"] == str(year))
    ].to_dict("records")[0]
    return {
        "pkw_name": row["pkw_name"],
        "election_year": year,
        "teryt_candidacy": row["teryt_candidacy"],
        "office": row["office"],
        "party": "KWW RAZEM",
        "role": role,
        "day": day,
        "day_kind": "decided",
        "reason": "zrzeczenie się mandatu" if role == "ended" else None,
        "sources": ["https://warszawa.kbw.gov.pl/x.pdf"],
    }


def test_a_seat_given_up_before_any_declaration_was_due_is_not_looked_for(frames):
    people, person_pkw, koryta = frames
    changes = pd.DataFrame(
        [change(person_pkw, "Kowalski", 2024, "ended", "2024-05-31")]
    )
    out = people_of_interest(
        duckdb.connect(), people, named(person_pkw), koryta, since=2018, changes=changes
    )
    got = {(r.last_name, r.election_year) for r in out.itertuples()}
    # The 2018 seat was held for a term and has its declarations.
    assert ("Kowalski", 2018) in got and ("Kowalski", 2024) not in got


def test_a_seat_given_up_later_is_still_looked_for(frames):
    people, person_pkw, koryta = frames
    changes = pd.DataFrame(
        [change(person_pkw, "Kowalski", 2024, "ended", "2025-03-01")]
    )
    out = people_of_interest(
        duckdb.connect(), people, named(person_pkw), koryta, since=2018, changes=changes
    )
    assert ("Kowalski", 2024) in {
        (r.last_name, r.election_year) for r in out.itertuples()
    }


def test_a_seat_taken_over_from_the_list_is_looked_for_as_a_won_one():
    people = pd.DataFrame(
        [
            merged(
                None,
                ["999"],
                "marek",
                "wiklina",
                1970,
                None,
                # PeopleMerged carries the takeover from PeoplePKWMerged.
                [
                    {
                        **election(2024, "Rada powiatu", "1417", success="FALSE"),
                        "seat_from": "2024-09-16",
                    }
                ],
            )
        ]
    )
    person_pkw = pd.DataFrame(
        [
            pkw(
                "Marek",
                None,
                "Wiklina",
                2024,
                "141700",
                "Rada powiatu",
                1970,
                success="FALSE",
            )
        ]
    )
    koryta = pd.DataFrame(columns=["id", "is_public", "birth_date", "merged_into"])
    # PKW's row alone says lost: without KBW's change nothing joins it.
    assert people_of_interest(duckdb.connect(), people, named(person_pkw), koryta).empty
    changes = pd.DataFrame(
        [change(person_pkw, "Wiklina", 2024, "took_over", "2024-09-16")]
    )
    out = people_of_interest(
        duckdb.connect(), people, named(person_pkw), koryta, changes=changes
    )
    assert [(r.last_name, r.election_year, r.teryt) for r in out.itertuples()] == [
        ("Wiklina", 2024, "141700")
    ]
