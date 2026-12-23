"""A hospital struck off the register is told by the organs its odpis pełny names.

It has no odpis aktualny, and with it no `formaPrawna` - see
`CompaniesKRS.add_hospitals_on_file`.
"""

import math

import pandas as pd

from entities.company import Company
from entities.company_bodies import (
    RADA_SPOLECZNA,
    SUPERVISORY_BODY_BY_ORGAN,
    supervisory_body,
)
from entities.company_categories import SPZOZ
from scrapers.krs.list import CompaniesKRS
from scrapers.krs.organs import ORGAN_KINDS, organ_kind

MANAGER = "KIEROWNIK PUBLICZNEGO ZAKŁADU OPIEKI ZDROWOTNEJ"

WLOCLAWEK = Company(krs="0000004686", name="SZPITAL WOJEWÓDZKI WE WŁOCŁAWKU")
OLECKO = Company(
    krs="0000017924",
    name="SAMODZIELNY PUBLICZNY ZAKŁAD OPIEKI ZDROWOTNEJ W OLECKU W LIKWIDACJI",
)


def seat(company: Company, role: str, organ_name: object) -> dict:
    """Somebody in an organ, as `KrsOdpisSeats` lists them: which kind of organ
    it is stands only on a supervisory one."""
    kind = organ_kind(organ_name) if role == "nadzor" else math.nan
    return {
        "krs": company.krs,
        "role": role,
        "organ_name": organ_name,
        "organ": kind,
    }


def read(companies: list[Company], *seats: dict) -> tuple[CompaniesKRS, int]:
    pipeline = CompaniesKRS()
    # Copies: the rule writes onto the company.
    pipeline.companies = {c.krs: Company(**vars(c)) for c in companies}
    return pipeline, pipeline.add_hospitals_on_file(pd.DataFrame(list(seats)))


def test_a_rada_spoleczna_makes_the_hospital_public_and_its_seats_unpaid():
    # Struck off, and neither its name nor an owner says what it was.
    pipeline, marked = read(
        [WLOCLAWEK],
        seat(WLOCLAWEK, "reprezentacja", MANAGER),
        seat(WLOCLAWEK, "nadzor", "RADA SPOŁECZNA"),
        seat(WLOCLAWEK, "nadzor", "RADA SPOŁECZNA"),
    )

    hospital = pipeline.companies[WLOCLAWEK.krs]
    assert marked == 1
    assert hospital.is_public
    assert supervisory_body(hospital.form, hospital.supervisory_organ) == RADA_SPOLECZNA


def test_a_hospital_that_lists_no_council_is_told_by_its_manager():
    pipeline, marked = read(
        [OLECKO],
        seat(OLECKO, "reprezentacja", f"{MANAGER} REPREZENTOWANIA PODMIOTU"),
        seat(OLECKO, "likwidator", math.nan),
    )

    assert marked == 1
    assert pipeline.companies[OLECKO.krs].is_public
    assert pipeline.companies[OLECKO.krs].supervisory_organ is None


def test_no_other_organ_marks_a_body():
    clinic = Company(krs="0000000901", name="PRZYCHODNIA TESTOWA")
    friends = Company(krs="0000000902", name="STOWARZYSZENIE POMOC SZPITALOWI")
    pipeline, marked = read(
        [clinic, friends],
        seat(clinic, "reprezentacja", "KIEROWNIK NIEPUBLICZNEGO ZAKŁADU OPIEKI"),
        seat(clinic, "nadzor", "RADA NADZORCZA"),
        seat(friends, "reprezentacja", "ZARZĄD"),
        seat(friends, "nadzor", "KOMISJA REWIZYJNA"),
    )

    assert marked == 0
    assert not any(c.is_public for c in pipeline.companies.values())
    assert all(c.supervisory_organ is None for c in pipeline.companies.values())


def test_a_body_with_a_current_extract_is_left_to_it():
    # Its form and organs come from there, as `company_from_api_krs` reads them.
    live = Company(
        krs="0000079907",
        name="SZPITAL TESTOWY",
        form=SPZOZ,
        supervisory_organ="brak",
        is_public=True,
    )
    pipeline, marked = read([live], seat(live, "nadzor", "RADA SPOŁECZNA"))

    assert marked == 0
    assert pipeline.companies[live.krs] == live


def test_a_body_the_crawl_does_not_describe_is_left_out():
    pipeline, marked = read([], seat(OLECKO, "reprezentacja", MANAGER))

    assert marked == 0
    assert pipeline.companies == {}


def test_the_pay_rule_names_the_organs_as_the_register_module_does():
    assert set(SUPERVISORY_BODY_BY_ORGAN) <= set(ORGAN_KINDS)
