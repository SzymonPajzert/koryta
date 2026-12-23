"""`CompaniesPayloads --public-without-page`: a page for each public company
the site has none for, people or not (decision on 2026-12-09)."""

from types import SimpleNamespace
from unittest.mock import MagicMock

import pandas as pd
import pytest

from analysis.payloads import CompaniesPayloads
from analysis.payloads.company import (
    company_payload,
    live_krss,
    owners_first,
    struck_off_by_odpis,
)
from entities.company_categories import SPZOZ
from scrapers.stores import Context, Pipeline, ProcessPolicy

SPOLKA = "SPÓŁKA Z OGRANICZONĄ ODPOWIEDZIALNOŚCIĄ"

NEW = "0000000101"
ON_SITE = "0000000102"
ON_SITE_WITH_A_SPACE = "0000000103"
PRIVATE = "0000000104"
STRUCK_OFF = "0000000105"
NOT_CRAWLED = "0000000106"
CLINIC = "0000000107"
NAMELESS = "0000000108"
INSTITUTE = "0000000109"
SUBSIDIARY = "0000000110"
PARENT = "0000000111"
STRUCK_OFF_BY_ODPIS = "0000000112"
MOVED_REGISTER = "0000000113"


class Fixed(Pipeline):
    filename = "mock"

    def __init__(self, data):
        super().__init__()
        self.data = pd.DataFrame(data)

    def process(self, ctx: Context) -> pd.DataFrame:
        return self.data

    def read_or_process(self, ctx: Context) -> pd.DataFrame:
        return self.data


def company(krs: str, name: str | None = "Wodociągi Testowe", **extra) -> dict:
    row = {
        "krs": krs,
        "name": name,
        "city": "Testowo",
        "form": SPOLKA,
        "activity": ["36.00.Z"],
        "is_public": True,
        "parents": [],
        "teryt_code": "1465",
    }
    row.update(extra)
    return row


COMPANIES = [
    company(NEW),
    company(ON_SITE),
    company(ON_SITE_WITH_A_SPACE),
    company(PRIVATE, is_public=False),
    company(STRUCK_OFF),
    company(NOT_CRAWLED),
    company(CLINIC, name="Przychodnia Testowa", form=SPZOZ),
    company(NAMELESS, name=None),
    company(INSTITUTE, name="Instytut Testowy", form="INSTYTUT BADAWCZY"),
    company(SUBSIDIARY, name="Spółka Córka", parents=[{"krs": PARENT, "teryt": None}]),
    company(PARENT, name="Spółka Matka"),
    company(STRUCK_OFF_BY_ODPIS),
    company(MOVED_REGISTER, name="Fundacja Testowa", form="FUNDACJA"),
]

#: `CompaniesKRS`, for whether the register has struck a company off.
REGISTER = [
    {"krs": krs, "struck_off": krs == STRUCK_OFF}
    for krs in [row["krs"] for row in COMPANIES]
    if krs != NOT_CRAWLED
]

#: `KrsOdpisEntries`, which says the same of one company `REGISTER` does not.
ENTRIES = [
    {"krs": krs, "entry_date": "2026-10-09", "description": description}
    for krs, description in [
        (NEW, "ZMIANA DANYCH W REJESTRZE"),
        (STRUCK_OFF_BY_ODPIS, "WYKREŚLENIE Z KRAJOWEGO REJESTRU SĄDOWEGO"),
        (MOVED_REGISTER, "WYKREŚLENIE Z REJESTRU PRZEDSIĘBIORCÓW"),
    ]
]

#: The place nodes of the export, as `KorytaCompanies` reads them.
SITE = [{"krs": ON_SITE}, {"krs": f" {ON_SITE_WITH_A_SPACE}"}]


@pytest.fixture
def ctx():
    ctx = MagicMock(spec=Context)
    ctx.refresh_policy = ProcessPolicy.with_default()
    ctx.io = MagicMock()
    return ctx


def payloads(monkeypatch, ctx, without_page: bool, register=REGISTER) -> list[dict]:
    pipeline = Pipeline.create(CompaniesPayloads)
    pipeline.companies = Fixed(COMPANIES)  # type: ignore[assignment]
    monkeypatch.setattr(
        "analysis.payloads.company.KorytaCompanies", lambda *a, **k: Fixed(SITE)
    )
    monkeypatch.setattr(
        "analysis.payloads.company.CompaniesKRS", lambda *a, **k: Fixed(register)
    )
    monkeypatch.setattr(
        "analysis.payloads.company.KrsOdpisEntries", lambda *a, **k: Fixed(ENTRIES)
    )
    pipeline.__dict__["args"] = SimpleNamespace(
        only_changed=False, koryta_date=None, public_without_page=without_page
    )
    return pipeline.process(ctx).to_dict(orient="records")


def test_the_flag_emits_the_live_public_companies_with_no_page(monkeypatch, ctx):
    emitted = [p["krs"] for p in payloads(monkeypatch, ctx, without_page=True)]

    # Not the pages the site has, a private company, one struck off by either
    # source or not crawled, or one with no name to give the page.
    assert sorted(emitted) == sorted(
        [NEW, CLINIC, INSTITUTE, SUBSIDIARY, PARENT, MOVED_REGISTER]
    )


def test_an_owner_goes_before_what_it_owns(monkeypatch, ctx):
    emitted = [p["krs"] for p in payloads(monkeypatch, ctx, without_page=True)]

    assert emitted.index(PARENT) < emitted.index(SUBSIDIARY)


def test_a_new_page_carries_what_an_existing_one_would(monkeypatch, ctx):
    by_krs = {p["krs"]: p for p in payloads(monkeypatch, ctx, without_page=True)}

    assert by_krs[NEW]["name"] == "Wodociągi Testowe (Testowo)"
    assert by_krs[NEW]["is_public"] is True
    assert by_krs[NEW]["teryt_code"] == "1465"
    assert by_krs[NEW]["categories"] == ["wodociagi"]
    assert by_krs[SUBSIDIARY]["owners"] == [PARENT]


def test_a_word_a_company_writes_its_own_way_is_read_by_its_number():
    heating = company_payload(company("0000187742", name="ECO KUTNO"), "0000187742")

    assert heating["name"] == "ECO Kutno (Testowo)"


def test_without_the_flag_only_the_site_s_companies_are_emitted(monkeypatch, ctx):
    emitted = [p["krs"] for p in payloads(monkeypatch, ctx, without_page=False)]

    # The page held under " 0000000103" is not matched here, as before.
    assert emitted == [ON_SITE]


def test_a_register_frame_without_struck_off_is_refused(monkeypatch, ctx):
    register = [{"krs": row["krs"]} for row in REGISTER]

    with pytest.raises(ValueError, match="struck_off"):
        payloads(monkeypatch, ctx, without_page=True, register=register)


def test_live_means_known_and_not_struck_off():
    frame = pd.DataFrame(
        {
            "krs": ["0000000001", "0000000002", "0000000003"],
            "struck_off": [False, True, None],
        }
    )

    assert live_krss(frame) == {"0000000001"}


def test_the_newest_entry_of_an_odpis_says_whether_it_is_struck_off():
    entries = pd.DataFrame(
        [
            ("0000000001", "2026-10-09", "WYKREŚLENIE Z KRAJOWEGO REJESTRU SĄDOWEGO"),
            ("0000000001", "2010-01-01", "ZMIANA DANYCH W REJESTRZE"),
            ("0000000002", "2026-10-09", "WYKREŚLENIE Z REJESTRU PRZEDSIĘBIORCÓW"),
            ("0000000003", "2020-01-01", "WYKREŚLENIE Z KRAJOWEGO REJESTRU SĄDOWEGO"),
            ("0000000003", "2021-01-01", "ZMIANA DANYCH W REJESTRZE"),
            ("0000000004", "2021-01-01", None),
        ],
        columns=["krs", "entry_date", "description"],
    )

    assert struck_off_by_odpis(entries) == {"0000000001"}


def test_an_ownership_cycle_keeps_every_payload():
    def payload(krs, *owners):
        return {"krs": krs, "owners": list(owners), "founders": []}

    ordered = owners_first(
        [payload("A", "B"), payload("B", "A"), payload("C"), payload("D", "C")]
    )

    assert [p["krs"] for p in ordered] == ["C", "D", "A", "B"]
