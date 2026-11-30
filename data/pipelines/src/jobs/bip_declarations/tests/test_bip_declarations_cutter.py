"""The cutter on made-up declarations, through RapidOCR as it runs on predator.

The pages are drawn, not scanned, so these check that the label, the bands
and the reading find what they should, not how well OCR reads handwriting:
the prototype's 145 real crops measured that (README of
~/.cache/koryta/bip-birthdates-2026-10-23, "Crops (2026-10-29)").
"""

from __future__ import annotations

import io
import random
import shutil
import zipfile

import pytest
from PIL import Image

from jobs.bip_declarations import cutter
from jobs.bip_declarations.cutter import (
    MAX_PNG_BYTES,
    Ocr,
    cut_file,
    kind_of,
    orientation,
    png,
)
from jobs.bip_declarations.tests.synthetic_declarations import (
    scan_page,
    scanned_pdf,
    typed_pdf,
)

URL = "https://bip.gmina-testowa.example/oswiadczenie.pdf"


@pytest.fixture(scope="module")
def ocr():
    return Ocr(threads=4)


def test_a_typed_declaration_is_read_from_its_text_layer(ocr):
    result = cut_file(typed_pdf("Jan Testowy", "12.03.1965"), URL, ocr)

    assert (result.status, result.kind, result.pages) == ("cut", "pdf", 1)
    [crop] = result.crops
    assert (crop.page, crop.sort, crop.birth_date) == (0, "text_layer", "1965-03-12")
    assert crop.name == "Jan Testowy"
    assert crop.declaration_year == 2023
    assert crop.date_png.startswith(b"\x89PNG") and len(crop.date_png) <= MAX_PNG_BYTES


def test_a_councils_file_gives_a_crop_per_declaration(ocr):
    data = scanned_pdf(
        scan_page("Jan Testowy", "12.03.1965"),
        scan_page("Ewa Probna", "", place=""),
    )

    result = cut_file(data, URL, ocr, council=True)

    assert result.status == "cut"
    assert [(c.page, c.sort) for c in result.crops] == [(0, "ocr"), (1, "blank")]
    first, second = result.crops
    assert first.birth_date == "1965-03-12"
    assert "Testowy" in first.name
    assert "Probna" in second.name
    assert second.birth_date == ""
    assert first.name_png.startswith(b"\x89PNG")


def test_the_day_a_declaration_was_filed_is_read_off_its_page(ocr):
    typed = cut_file(
        typed_pdf("Jan Testowy", "12.03.1965", filed="29.04.2024"), URL, ocr
    )
    scanned = cut_file(
        scanned_pdf(scan_page("Jan Testowy", "12.03.1965", filed="29.04.2024")),
        URL,
        ocr,
    )

    assert typed.crops[0].filed_on == "2024-04-29"
    assert scanned.crops[0].filed_on == "2024-04-29"


def test_the_file_name_gives_the_filing_day_the_form_does_not(ocr):
    named = "https://bip.gmina-testowa.example/testowy_jan_20240429.pdf"

    [crop] = cut_file(typed_pdf("Jan Testowy", "12.03.1965"), named, ocr).crops

    assert crop.filed_on == "2024-04-29"
    assert "filing date from the file name" in crop.notes


def test_the_forms_filing_day_wins_over_the_file_names(ocr):
    pdf = typed_pdf("Jan Testowy", "12.03.1965", filed="29.04.2024")
    same = "https://bip.gmina-testowa.example/testowy_jan_20240429.pdf"
    other = "https://bip.gmina-testowa.example/testowy_jan_20240521.pdf"

    [agrees] = cut_file(pdf, same, ocr).crops
    [differs] = cut_file(pdf, other, ocr).crops

    assert agrees.filed_on == differs.filed_on == "2024-04-29"
    assert not [n for n in agrees.notes if "file name" in n]
    assert "file name says 2024-05-21" in differs.notes


def test_a_filing_date_in_the_birth_field_is_no_birth_date(ocr):
    page = scan_page("Jan Testowy", "23.02.2024", filed="29.02.2024")

    [crop] = cut_file(scanned_pdf(page), URL, ocr).crops

    assert crop.filed_on == "2024-02-29"
    assert (crop.birth_date, crop.sort) == ("", "handwritten")
    assert "birth looks like the filing date" in crop.notes


def test_a_year_with_a_digit_typed_twice_is_kept_as_a_suggestion(ocr):
    [crop] = cut_file(typed_pdf("Jan Testowy", "23.07.19777"), URL, ocr).crops

    assert crop.birth_date == ""
    assert crop.year_typo == "1977-07-23"


def test_a_blacked_out_field_is_redacted_and_not_read(ocr):
    page = scan_page("Jan Testowy", "12.03.1965", redacted=True)

    [crop] = cut_file(scanned_pdf(page), URL, ocr).crops

    assert (crop.sort, crop.birth_date) == ("redacted", "")
    assert "Testowy" in crop.name  # whose it is still shows


def test_a_whited_out_field_is_redacted_and_not_read(ocr):
    # No date drawn: this page's date runs over the "w", which then is not found.
    page = scan_page("Jan Testowy", "", whited_out=True)

    [crop] = cut_file(scanned_pdf(page), URL, ocr).crops

    assert (crop.sort, crop.birth_date) == ("redacted", "")
    assert "white box over the field" in crop.notes


def test_an_empty_field_is_not_taken_for_a_white_box(ocr):
    [crop] = cut_file(scanned_pdf(scan_page("Jan Testowy", "")), URL, ocr).crops
    assert crop.sort != "redacted"


def test_a_handwritten_date_is_not_taken_for_a_blacking_out(ocr):
    [crop] = cut_file(
        scanned_pdf(scan_page("Jan Testowy", "12.03.1965")), URL, ocr
    ).crops
    assert crop.sort != "redacted"


def test_one_persons_scan_stops_at_its_first_declaration(ocr):
    data = scanned_pdf(
        scan_page("Jan Testowy", "12.03.1965"), scan_page("Ewa Probna", "")
    )

    result = cut_file(data, URL, ocr)

    assert [c.page for c in result.crops] == [0]
    assert result.pages_read == 1


needs_tesseract = pytest.mark.skipif(
    shutil.which("tesseract") is None, reason="no tesseract on this machine"
)


@needs_tesseract
@pytest.mark.parametrize(("turned", "back"), [(90, 270), (270, 90)])
def test_a_sideways_scan_is_stood_upright_once_and_read_once(ocr, turned, back):
    page = scan_page("Jan Testowy", "12.03.1965").rotate(turned, expand=True)

    result = cut_file(scanned_pdf(page), URL, ocr)

    assert result.status == "cut"
    assert result.pages_read == 1  # no pass turned 180, 90 and 270
    [crop] = result.crops
    assert (crop.rotation, crop.sort, crop.birth_date) == (back, "ocr", "1965-03-12")
    assert f"turned {back} by OSD" in crop.notes


@needs_tesseract
def test_orientation_of_an_upright_page():
    turn, confidence = orientation(scan_page("Jan Testowy", "12.03.1965"))
    assert turn == 0
    assert confidence >= cutter.OSD_MIN_CONFIDENCE


@pytest.mark.parametrize(("turned", "back"), [(90, 270), (270, 90)])
def test_without_osd_a_sideways_scan_is_turned_a_quarter(
    ocr, monkeypatch, turned, back
):
    # RapidOCR reads a sideways page by turning its tall boxes, so the page
    # "has the label" upright or upside down; those lines are not taken.
    monkeypatch.setattr(cutter, "orientation", lambda _: None)
    page = scan_page("Jan Testowy", "12.03.1965").rotate(turned, expand=True)

    result = cut_file(scanned_pdf(page), URL, ocr)

    [crop] = result.crops
    assert (crop.rotation, crop.birth_date) == (back, "1965-03-12")


def _line(box: tuple[int, int, int, int], text: str = "urodzony(a) ....") -> dict:
    x0, y0, x1, y1 = box
    return {
        "box": [[x0, y0], [x1, y0], [x1, y1], [x0, y1]],
        "text": text,
        "score": 0.99,
        "words": None,
    }


def test_lines_running_down_the_page_are_not_read_as_its_lines():
    across = [_line((0, 10 * i, 500, 10 * i + 30), "x" * 20) for i in range(12)]
    down = [_line((40 * i, 0, 40 * i + 36, 502), "x" * 20) for i in range(12)]
    label_down = _line((0, 0, 36, 502))

    assert cutter.looks_upright(across)
    assert not cutter.looks_sideways(across)
    assert cutter.looks_sideways(down) and not cutter.looks_upright(down)
    assert not cutter.has_label([*across, label_down])
    assert cutter.has_label([*across, _line((0, 0, 502, 36))])


def test_without_tesseract_the_page_is_read_as_it_is(monkeypatch):
    monkeypatch.setattr(cutter.shutil, "which", lambda _: None)
    page = scan_page("Jan Testowy", "12.03.1965")
    assert orientation(page) is None
    assert cutter.stand_upright(page) == (page, 0, False)


def test_an_unsure_orientation_turns_nothing(monkeypatch):
    page = scan_page("Jan Testowy", "12.03.1965")
    monkeypatch.setattr(cutter, "orientation", lambda _: (90, 1.2))
    assert cutter.stand_upright(page) == (page, 0, False)


def _zip(members: dict[str, bytes]) -> bytes:
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as archive:
        for name, data in members.items():
            archive.writestr(name, data)
    return buffer.getvalue()


@pytest.mark.parametrize(
    ("data", "kind"),
    [
        (b"%PDF-1.4 ...", "pdf"),
        (_zip({"word/document.xml": b"<w/>"}), "docx"),
        (_zip({"content.xml": b"<o/>"}), "odt"),
        (_zip({"a.txt": b"a"}), "zip"),
        (b"\xd0\xcf\x11\xe0 an old .doc", "doc"),
        (b"\xff\xd8\xff\xe0 a jpeg", "image"),
        (b"  <!DOCTYPE html><html>", "html"),
        (b"what is this", "unknown"),
    ],
)
def test_kind_of(data, kind):
    assert kind_of(data) == kind


def test_files_that_are_no_declaration(ocr):
    assert cut_file(b"<!doctype html><html></html>", URL, ocr).status == "not_fetched"
    assert cut_file(b"%PDF-1.4 broken", URL, ocr).status == "unreadable"
    assert cut_file(b"what is this", URL, ocr).status == "unreadable"


def test_a_word_file_without_a_scan_is_a_blank_form(ocr):
    docx = _zip({"word/document.xml": b"<w:document/>"})

    result = cut_file(docx, "https://bip.example/wzor-oswiadczenia.docx", ocr)

    assert (result.status, result.kind, result.pages) == ("blank_form", "docx", 0)


def test_png_shrinks_a_crop_the_site_would_refuse():
    rng = random.Random(1)
    noise = Image.frombytes(
        "L", (900, 900), bytes(rng.randrange(256) for _ in range(810_000))
    )

    data = png(noise)

    assert data.startswith(b"\x89PNG")
    assert len(data) <= MAX_PNG_BYTES
