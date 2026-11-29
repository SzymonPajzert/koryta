"""Real declarations' date crops, one or two per kind of problem.

corpus/cases.json holds, per crop, what a person reads on it, what the cutter
made of the whole file when it was recorded, and the boxes RapidOCR read in
the field (`Ocr.read` of the piece `_read_field` cuts). The fast tests feed
those boxes to the reading rules, so a change in the rules shows up without
OCR; the `ocr_corpus` ones run RapidOCR on the PNGs again
(`pytest -m ocr_corpus src/jobs/bip_declarations`).

The crops are the cutter's own `date_png`, the picture readers see, from
public BIP documents (decision on 2026-11-29 to keep them in the repository).
"""

from __future__ import annotations

import json
from datetime import date
from pathlib import Path

import numpy as np
import pytest
from PIL import Image

from jobs.bip_declarations.cutter import Ocr, date_in_pieces
from jobs.bip_declarations.reading import any_date_in, birth_doubt

CORPUS = Path(__file__).parent / "corpus"
CASES = json.loads((CORPUS / "cases.json").read_text(encoding="utf-8"))
#: A field read without a filing date is checked as of this day, the day the
#: crops were recorded, so the rules' "too young/too old" do not drift.
RECORDED_ON = date(2026, 11, 29)
#: The cutter's own threshold: a date read with this score needs no reader.
SURE = 0.9


def _id(case: dict) -> str:
    return case["file"].removesuffix(".png")


def _reference(case: dict) -> date:
    on = case["outcome"]["filed_on"] or case["as_of"]
    return date.fromisoformat(on) if on else RECORDED_ON


def _pieces(case: dict) -> list[tuple[str, float]]:
    return [(text, score) for text, score in case["pieces"]]


READ = [c for c in CASES if c["pieces"] is not None]


def field_piece(
    image: Image.Image, field: list[int], printed: list[list[int]]
) -> Image.Image:
    """The piece of a date crop `_read_field` gives OCR: the printed small
    print blanked out, cut to the field."""
    grey = np.array(image.convert("L"))
    for x0, y0, x1, y1 in printed:
        grey[max(0, y0) : max(0, y1), max(0, x0) : max(0, x1)] = 255
    return Image.fromarray(grey).crop((field[0], field[1], field[2], field[3]))


@pytest.mark.parametrize("case", READ, ids=_id)
def test_the_recorded_ocr_of_a_field_still_reads_the_same_date(case):
    found, score, _ = date_in_pieces(_pieces(case), _reference(case))

    assert (found, score) == (case["read"]["date"], case["read"]["score"])


@pytest.mark.parametrize("case", READ, ids=_id)
def test_only_a_date_read_with_a_sure_score_skips_the_readers(case):
    outcome = case["outcome"]
    found, score, _ = date_in_pieces(_pieces(case), _reference(case))
    sure = bool(found) and score >= SURE

    assert (outcome["sort"] == "ocr") == (sure and outcome["sort"] != "redacted")
    if outcome["sort"] == "ocr":
        assert outcome["birth_date"] == found


@pytest.mark.parametrize("case", CASES, ids=_id)
def test_a_date_taken_without_readers_is_the_one_a_person_reads(case):
    outcome = case["outcome"]
    if outcome["birth_date"]:
        assert outcome["birth_date"] == case["expected"]


def test_a_birth_date_after_the_filing_is_flagged_not_taken():
    [case] = [c for c in CASES if c["number"] == 29]
    filed = _reference(case)
    found, _, said = date_in_pieces(_pieces(case), filed)
    stray = any_date_in(said)

    assert found == ""
    assert stray == date(2025, 6, 25)
    assert birth_doubt(stray, filed) == "filing_date"
    assert "birth looks like the filing date" in case["outcome"]["notes"]


@pytest.mark.parametrize("case", CASES, ids=_id)
def test_each_corpus_crop_is_a_small_greyscale_png(case):
    path = CORPUS / case["file"]
    with Image.open(path) as image:
        assert (image.format, image.mode) == ("PNG", "L")
    assert path.stat().st_size <= 30_000


@pytest.fixture(scope="module")
def ocr():
    return Ocr(threads=2)


@pytest.mark.ocr_corpus
@pytest.mark.parametrize("case", [c for c in READ if c["field"]], ids=_id)
def test_rapidocr_still_reads_each_corpus_crop_as_recorded(case, ocr):
    with Image.open(CORPUS / case["file"]) as image:
        piece = field_piece(image, case["field"], case["printed"])
    pieces = ocr.read(piece)
    found, score, _ = date_in_pieces(pieces, _reference(case))

    assert (found, score >= SURE) == (
        case["read"]["date"],
        case["read"]["score"] >= SURE,
    ), pieces
