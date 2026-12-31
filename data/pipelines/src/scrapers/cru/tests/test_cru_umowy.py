"""The JSONL pipeline: one record per contract out of the crawler's log."""

import copy
import dataclasses
import json
from types import SimpleNamespace

import pandas as pd
import pytest

from entities.cru import CruUmowa
from scrapers.cru.register import (
    CHANGED,
    PUBLISHED,
    STATUS_FAILED,
    STATUS_NOT_FOUND,
    STATUS_OK,
    DetailRead,
)
from scrapers.cru.umowy import CruUmowy
from scrapers.stores import iterate_pipeline

DAY1, DAY2 = "2026-12-29T03:10:00+01:00", "2026-12-30T03:10:00+01:00"


@pytest.fixture
def build(log, monkeypatch):
    """Runs the pipeline over the log and returns what it wrote, by id."""

    def run() -> dict[str, CruUmowa]:
        pipeline = CruUmowy()
        monkeypatch.setattr(pipeline, "prepare_temp_output", lambda: None)
        written: list[CruUmowa] = []
        io = SimpleNamespace(**vars(log.io), output_entity=written.append)
        # Rows returned here would be written a second time, by pandas.
        assert pipeline.process(SimpleNamespace(io=io)).empty  # type: ignore[arg-type]
        assert len({r.id_umowy for r in written}) == len(written)
        return {r.id_umowy: r for r in written}

    return run


def read(body: dict, at: str, status: str = STATUS_OK) -> DetailRead:
    kept = body if status == STATUS_OK else None
    return DetailRead(body["idUmowy"], at, status, body=kept)


def test_the_newest_answer_about_a_contract_counts(log, contract, row, build):
    ended = copy.deepcopy(contract)
    log.listing(PUBLISHED, "2026-12-28", "run-1", row)
    ended["podstawoweDane"]["statusUmowy"] = "Zakończona"
    log.details("run-1", read(contract, DAY1))
    log.details("run-2", read(ended, DAY2))
    # Asked once more since, and nothing came: that says nothing about it.
    log.details("run-3", read(contract, DAY2, STATUS_FAILED))

    [record] = build().values()

    assert (record.status_umowy, record.zaimportowano) == ("Zakończona", DAY2)


def test_a_contract_no_listing_names_is_not_in_the_register(log, contract, build):
    """Read in September, and withdrawn before its day was listed."""
    log.details("mirror", read(contract, DAY1))
    log.listing(PUBLISHED, "2026-07-24", "run-1")

    assert build() == {}


def test_a_contract_withdrawn_from_the_register_has_no_record(
    log, contract, row, build
):
    log.listing(PUBLISHED, "2026-12-28", "run-1", row)
    log.details("run-1", read(contract, DAY1))
    log.details("run-2", read(contract, DAY2, STATUS_NOT_FOUND))

    assert build() == {}


def test_a_contract_only_listed_so_far_has_what_the_listing_says(
    log, contract, row, build
):
    waiting = {**row, "idUmowy": "waiting"}
    log.listing(PUBLISHED, "2026-12-27", "run-1", row, waiting)
    log.listing(CHANGED, "2026-12-28", "run-1", {**waiting, "statusUmowy": "Aktywna"})
    log.listing(
        CHANGED, "2026-12-29", "run-1", {**waiting, "statusUmowy": "Nieaktywna"}
    )
    log.details("run-1", read(contract, DAY1))

    records = build()

    assert {
        id_umowy: (r.zrodlo, r.status_umowy) for id_umowy, r in records.items()
    } == {
        contract["idUmowy"]: ("umowa", "Nieaktywna"),
        # As the last listing has it.
        "waiting": ("wynik", "Nieaktywna"),
    }


def test_records_survive_the_jsonl_round_trip(log, contract, row, build, tmp_path):
    """What is written must read back as the same dataclass, with REGON
    "000524832" still a string: pandas makes the integer 524832 of it unless
    `CruUmowy.dtype` says otherwise."""
    log.listing(PUBLISHED, "2026-12-28", "run-1", row)
    log.details("run-1", read(contract, DAY1))
    [record] = build().values()
    output = tmp_path / "cru_umowy.jsonl"
    line = json.dumps(dataclasses.asdict(record), ensure_ascii=False)
    output.write_text(line + "\n", encoding="utf-8")

    df = pd.read_json(output, lines=True, dtype=dict.fromkeys(CruUmowy.dtype, str))
    [restored] = iterate_pipeline(df, CruUmowa)

    assert restored.zamawiajacy_regon == "000524832"
    assert restored.strony == record.strony
    naive = pd.read_json(output, lines=True)
    assert str(naive["zamawiajacy_regon"].iloc[0]) != "000524832"


def test_the_output_stays_off_the_shared_cache():
    assert CruUmowy.backup_to_shared_cache is False
    assert CruUmowy().output_path() == "cru_umowy/cru_umowy.jsonl"
