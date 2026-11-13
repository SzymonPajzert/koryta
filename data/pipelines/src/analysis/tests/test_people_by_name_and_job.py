"""A page made before the register reached its person, found by an agreeing name
and a job it holds.

The cases mirror the suite "a page with a middle name that holds one of the
payload's jobs" in `frontend/tests/server/api/ingest/person.test.ts`.
"""

from dataclasses import asdict, replace

import pandas as pd
import pytest

from analysis.payloads.person import matching_one_page, missing_from_koryta
from analysis.payloads.site import (
    BY_NAME,
    BY_NAME_AND_DATE,
    BY_NAME_AND_JOB,
    HELD_JOB,
    NOT_ON_SITE,
    PERSON_FIELDS,
    SiteSnapshot,
)
from entities.composite import Company, Person

ENTRY = "https://rejestr.io/osoby/123"
BORN = "1950-02-03"
POWER, MINE = "0000011111", "0000022222"


def page(node_id: str, name: str = "Wit Jan Żarkonicz", **fields) -> dict:
    """A page made before the register reached its person: published, with the
    middle name, and no register link or birth date."""
    return {"id": node_id, "type": "person", "name": name, "published": True, **fields}


def power_seat(source: str, **fields) -> dict:
    """The seat as a page shows it."""
    return {
        "id": f"{source}-power",
        "type": "employed",
        "name": "Rada Nadzorcza",
        "source": source,
        "target": "power",
        "start_date": "2010-03-03",
        "end_date": "2012-06-25",
        **fields,
    }


def snapshot(pages: list[dict], edges: list[dict]) -> SiteSnapshot:
    companies = [
        {"id": "power", "type": "place", "name": "ENERGIA TESTOWA", "krsNumber": POWER},
        {"id": "mine", "type": "place", "name": "KOPALNIA TESTOWA", "krsNumber": MINE},
    ]
    return SiteSnapshot(
        pd.DataFrame.from_records([*pages, *companies]),
        pd.DataFrame.from_records(edges),
    )


def person(
    name: str = "Wit Żarkonicz",
    register: str | None = ENTRY,
    born: str | None = BORN,
    companies: list[Company] | None = None,
) -> Person:
    """A register entry's payload with two jobs: the seat the page shows, and
    one it does not have."""
    if companies is None:
        companies = [
            Company(
                krs=POWER, role="Rada Nadzorcza", start="2010-03-03", end="2012-06-25"
            ),
            Company(
                krs=MINE,
                role="Rada Nadzorcza",
                start="2001-03-26",
                end="2002-06-14",
            ),
        ]
    return Person(
        name=name,
        companies=companies,
        elections=[],
        sources=[],
        rejestrIo=register,
        birthDate=born,
    )


def resolve(site: SiteSnapshot, one: Person) -> tuple[str | None, str]:
    found = site.resolve(asdict(one))
    return (found.page or {}).get("id"), found.how


def test_lands_on_the_published_page_that_already_shows_one_of_its_jobs():
    """No page has the entry, the date or the exact name, so the night made a
    draft beside this one."""
    site = snapshot([page("wit")], [power_seat("wit")])

    assert resolve(site, person()) == ("wit", BY_NAME_AND_JOB)


def test_lands_there_for_a_payload_without_a_birth_date_too():
    site = snapshot([page("wit")], [power_seat("wit")])

    assert resolve(site, person(born=None)) == ("wit", BY_NAME_AND_JOB)


def test_takes_a_page_past_a_page_of_its_exact_name_that_links_another_entry():
    """A page of the exact name linking a namesake's entry is somebody else's,
    and the payload goes on to the page that holds its job."""
    site = snapshot(
        [
            page("namesake", "Wit Żarkonicz", rejestrIo="https://rejestr.io/osoby/777"),
            page("wit"),
        ],
        [power_seat("wit")],
    )

    assert resolve(site, person()) == ("wit", BY_NAME_AND_JOB)


@pytest.mark.parametrize(
    "link",
    [
        pytest.param({}, id="linking no entry"),
        pytest.param(
            {"rejestrIo": "https://rejestr.io/osoby/777"}, id="linking another entry"
        ),
    ],
)
def test_takes_a_page_past_a_page_of_its_exact_name_that_stores_another_birth_date(
    link,
):
    """The date is read before the link, and turns the payload away from the
    namesake's page."""
    site = snapshot(
        [
            page("namesake", "Wit Żarkonicz", birthDate="1965-01-01", **link),
            page("wit"),
        ],
        [power_seat("wit")],
    )

    assert resolve(site, person()) == ("wit", BY_NAME_AND_JOB)


def test_takes_the_page_of_its_exact_name_first_as_before():
    site = snapshot([page("exact", "Wit Żarkonicz"), page("wit")], [power_seat("wit")])

    assert resolve(site, person()) == ("exact", BY_NAME)


def test_follows_a_merged_page_to_the_page_it_was_merged_into():
    """The page it was merged into goes by a name the payload's does not agree
    with, so only the merge leads there."""
    site = snapshot(
        [
            page("wit", merged_into="survivor", deleted=True, published=False),
            page("survivor", "Wit Żarkonicz-Nowak"),
        ],
        [power_seat("survivor")],
    )

    assert resolve(site, person()) == ("survivor", BY_NAME_AND_JOB)


def test_counts_once_a_page_reached_by_its_name_and_through_a_merged_page():
    """Not two pages holding the job, which would hold the payload back."""
    site = snapshot(
        [
            page("wit", merged_into="survivor", deleted=True, published=False),
            page("survivor"),
        ],
        [power_seat("survivor")],
    )

    assert resolve(site, person()) == ("survivor", BY_NAME_AND_JOB)


def test_holds_the_payload_back_where_two_such_pages_show_its_jobs():
    site = snapshot(
        [page("wit"), page("other", "Wit Józef Żarkonicz")],
        [power_seat("wit"), power_seat("other")],
    )

    assert resolve(site, person()) == (None, HELD_JOB)
    assert site.resolve(asdict(person())).held


@pytest.mark.parametrize(
    "seat",
    [
        pytest.param({"start_date": "2010-03-04"}, id="begun on another day"),
        pytest.param({"name": "Zarząd"}, id="another role"),
        pytest.param({"deleted": True}, id="removed by a reviewer"),
        pytest.param({"deleted": 1.0}, id="removed, as read back off disk"),
    ],
)
def test_a_job_that_is_not_one_of_its_own_leaves_the_payload_a_page_of_its_own(
    seat,
):
    site = snapshot([page("wit")], [power_seat("wit", **seat)])

    assert resolve(site, person()) == (None, NOT_ON_SITE)


@pytest.mark.parametrize(
    "fields",
    [
        pytest.param({"rejestrIo": "https://rejestr.io/osoby/777"}, id="linked"),
        pytest.param({"birthDate": "1960-01-01"}, id="born on another day"),
        pytest.param({"birthDate": "1950"}, id="a year of birth"),
        pytest.param({"deleted": True}, id="removed"),
    ],
)
def test_a_page_saying_it_is_somebody_else_is_never_taken(fields):
    site = snapshot([page("wit", **fields)], [power_seat("wit")])

    assert resolve(site, person()) == (None, NOT_ON_SITE)


def test_a_page_storing_the_payloads_birth_date_is_found_by_it_as_before():
    site = snapshot([page("wit", birthDate=BORN)], [power_seat("wit")])

    assert resolve(site, person()) == ("wit", BY_NAME_AND_DATE)


def test_a_page_with_another_middle_name_is_somebody_else():
    site = snapshot([page("wit")], [power_seat("wit")])

    assert resolve(site, person("Wit Adam Żarkonicz")) == (None, NOT_ON_SITE)


def test_misses_a_page_with_polish_letters_for_a_payload_written_without_them():
    """„zarkonicz” is no chunk of „Wit Jan Żarkonicz” in the ingest's name
    index, so the ingest gives the payload a page of its own. Planned onto the
    page, it would stop the people run."""
    site = snapshot([page("wit")], [power_seat("wit")])
    plain = person("Wit Zarkonicz")

    assert resolve(site, plain) == (None, NOT_ON_SITE)
    assert missing_from_koryta([plain], site) == [plain]


def test_finds_a_page_written_without_polish_letters_for_a_payload_with_them():
    """`namesakes` asks for the surname written plain as well."""
    site = snapshot([page("wit", "Wit Jan Zarkonicz")], [power_seat("wit")])

    assert resolve(site, person()) == ("wit", BY_NAME_AND_JOB)


def test_a_job_with_no_start_names_no_day_to_share():
    site = snapshot([page("wit")], [power_seat("wit", start_date=None)])
    undated = [Company(krs=POWER, role="Rada Nadzorcza")]

    assert resolve(site, person(companies=undated)) == (None, NOT_ON_SITE)


def test_the_planner_counts_the_payload_on_the_site_not_new():
    """The page learns the entry, the date and the jobs it lacks."""
    site = snapshot([page("wit")], [power_seat("wit")])

    assert matching_one_page([person()], site) == [person()]
    assert missing_from_koryta([person()], site) == []
    assert PERSON_FIELDS in site.changes(asdict(person()))


@pytest.mark.parametrize(
    "held, sent",
    [
        pytest.param(["PO"], (["PO", "SLD"], "SLD"), id="a party the page lacks"),
        pytest.param(["PO", "PSL"], (["PO", "PSL"], "PSL"), id="which comes first"),
    ],
)
def test_a_party_pkw_has_under_the_name_is_no_reason_to_send_it_again(held, sent):
    """The run may be a namesake's, so the ingest leaves the page's parties to
    the runs a reviewer approves and marks the page: a later night finds it by
    the entry, and would plan it every day for the party."""
    marked = page(
        "wit",
        rejestrIo=ENTRY,
        birthDate=BORN,
        parties=held,
        partiesSource="candidacies",
    )
    mine = power_seat(
        "wit",
        id="wit-mine",
        target="mine",
        start_date="2001-03-26",
        end_date="2002-06-14",
    )
    site = snapshot([marked], [power_seat("wit"), mine])
    parties, main = sent
    payload = asdict(replace(person(), parties=parties, mainParty=main))

    assert site.changes(payload) == []


def test_two_payloads_reaching_the_page_by_a_job_are_left_for_a_reviewer():
    """Two entries holding one seat: which of them the page is, the payloads
    cannot say - as for two reaching a page by a name and a birth date."""
    site = snapshot([page("wit")], [power_seat("wit")])
    payloads = [person(), person(register="https://rejestr.io/osoby/42")]

    assert matching_one_page(payloads, site) == []
    assert missing_from_koryta(payloads, site) == []
