"""Reading dates, names and PKW's windows: no OCR, no files."""

from __future__ import annotations

from datetime import date

import pytest

from jobs.bip_declarations.reading import (
    any_date_in,
    birth_doubt,
    birth_window,
    born_in_text,
    date_in,
    declaration_year,
    filed_on,
    in_windows,
    name_in_text,
    name_matches,
    parse_date,
)


@pytest.mark.parametrize(
    ("text", "born"),
    [
        ("12.03.1965", date(1965, 3, 12)),
        ("12-3-1965 r.", date(1965, 3, 12)),
        ("1965-03-12", date(1965, 3, 12)),
        ("3 wrzesnia 1971 r.", date(1971, 9, 3)),
        ("3 ix 1971", date(1971, 9, 3)),
        # The form quotes the act of 8 March 1990: not anybody's birthday.
        ("ustawy z dnia 8.03.1990 r.", None),
        # A declaration's own date is too recent to be a councillor's birth.
        ("31.12.2023", None),
    ],
)
def test_parse_date(text, born):
    assert parse_date(text) == born


def test_date_in_forgives_what_ocr_does_to_digits():
    assert date_in("urodzony 12 .03 1965 r") == date(1965, 3, 12)
    assert date_in("l2.O3.1965") == date(1965, 3, 12)
    assert date_in("nie dotyczy") is None


FILED = date(2024, 2, 29)


@pytest.mark.parametrize(
    ("born", "doubt"),
    [
        (date(2006, 3, 1), "too_young"),  # 17 years and 364 days
        (date(2006, 2, 28), None),  # 18 the day before
        (date(1924, 2, 29), None),  # 100
        (date(1923, 2, 28), "too_old"),  # 101
        (date(2024, 2, 23), "filing_date"),  # Sokółka, 2026-11-28
        (date(2023, 3, 1), "filing_date"),  # a year before
        (date(2023, 1, 1), "too_young"),
    ],
)
def test_birth_doubt_holds_a_date_against_the_filing_day(born, doubt):
    assert birth_doubt(born, FILED) == doubt


def test_a_birth_date_is_held_against_the_day_the_declaration_was_filed():
    # 16 on the day of the 2024 election: an age the fixed 2008 let through.
    assert date_in("01.01.2008", reference=date(2024, 4, 7)) is None
    assert date_in("01.01.2006", reference=date(2024, 4, 7)) == date(2006, 1, 1)
    # The filing date in the birth field is no birth date, but it is a date.
    assert date_in("23.02.2024", reference=FILED) is None
    assert any_date_in("23.02.2024") == date(2024, 2, 23)
    assert date_in("1919-05-05", reference=FILED) is None


@pytest.mark.parametrize(
    ("text", "filed", "born"),
    [
        # Małopolska, corpus 6: a year of 50 can only be 1950 for a filing in 2024.
        ("10.09.50", date(2024, 4, 10), date(1950, 9, 10)),
        ("12.05.79", date(2024, 4, 10), date(1979, 5, 12)),
        # 05 is 1905 (119 years old) or 2005 (19): either could be meant.
        ("10.09.05", date(2024, 4, 10), None),
        # A two-digit year in 2010 is 19yy whatever it is, if the age fits.
        ("10.09.70", date(2010, 4, 30), date(1970, 9, 10)),
        ("10.09.1950", date(2024, 4, 10), date(1950, 9, 10)),
    ],
)
def test_a_two_digit_year_is_read_where_the_century_is_certain(text, filed, born):
    assert date_in(text, reference=filed) == born


def test_born_in_text_reads_the_field_after_the_label():
    text = (
        "Ja, nizej podpisany(a), Jan Testowy (imiona i nazwisko)\n"
        "urodzony(a) 12.03.1965 r. w Testowie\n"
        "(miejsce zatrudnienia) ... ustawy z dnia 8 marca 1990 r."
    )
    born, field = born_in_text(text)
    assert born == date(1965, 3, 12)
    assert field.startswith("12.03.1965")


def test_born_in_text_skips_a_hiring_notice():
    born, _ = born_in_text("dla osob urodzonych 1 sierpnia 1972 r. lub pozniej")
    assert born is None


def test_name_in_text():
    text = "Ja, nizej podpisany(a), Jan Testowy\r\n(imiona i nazwisko oraz nazwisko)"
    assert name_in_text(text) == "Jan Testowy"
    assert name_in_text("Ja, nizej podpisany(a), ........ (imiona i nazwisko)") == ""


def test_birth_window_is_pkws_age_on_its_reference_day():
    # 2024's ages are as on 2025-03-17: 60 then means born 1964-03-18 to 1965-03-17.
    assert birth_window(2024, 60) == (date(1964, 3, 18), date(1965, 3, 17))
    # 2018's are as on election day, 2018-10-21.
    assert birth_window(2018, 53) == (date(1964, 10, 22), date(1965, 10, 21))
    assert birth_window(2010, 50) is None  # a mix of rules, no exact window
    assert birth_window(2024, None) is None


def test_in_windows_wants_every_window():
    born = date(1965, 3, 12)
    windows = [w for w in (birth_window(2024, 60), birth_window(2018, 53)) if w]
    assert in_windows(born, windows) == "yes"
    assert in_windows(born, [*windows, (date(1966, 1, 1), date(1966, 12, 31))]) == "no"
    assert in_windows(born, []) == "none"
    assert in_windows(None, windows) == "none"


@pytest.mark.parametrize(
    ("read", "first", "last", "matches"),
    [
        ("Jan Testowy", "Jan", "Testowy", True),
        ("TESTOWY JAN", "Jan", "Testowy", True),  # signed surname first
        ("Jan Testowv", "Jan", "Testowy", True),  # one letter misread
        ("Anna Maria Probna-Testowa", "Anna", "Probna-Testowa", True),
        ("Anna Testowa", "Anna", "Probna-Testowa", False),  # half the surname
        ("Łukasz Żółtkowy", "Lukasz", "Zoltkowy", True),
        ("Jan Przykladowy", "Jan", "Testowy", False),
        ("", "Jan", "Testowy", False),
    ],
)
def test_name_matches(read, first, last, matches):
    assert name_matches(read, first, last) is matches


@pytest.mark.parametrize(
    ("text", "filed"),
    [
        ("Testowo, dnia 23.10.2025 r.", date(2025, 10, 23)),
        ("Testowo, dnia 14.IV.2023", date(2023, 4, 14)),  # a Roman month
        ("Testowo, dnia 29.02.2024r", date(2024, 2, 29)),
        ("dnia 30 kwietnia 2025 r.", date(2025, 4, 30)),
        ("Testowo, dnia 3O.O4.2025", date(2025, 4, 30)),  # O for 0
        # The act the form quotes, and a day not come yet.
        ("ustawy z dnia 8 marca 1990 r. o samorzadzie gminnym", None),
        ("Testowo, dnia 01.01.2031", None),
        ("OSWIADCZENIE MAJATKOWE", None),
    ],
)
def test_filed_on(text, filed):
    assert filed_on(text, today=date(2026, 11, 28)) == filed


def test_declaration_year():
    assert declaration_year("wedlug stanu na dzien 31.12.2023 r.") == 2023
    assert declaration_year("według stanu na dzień 31 grudnia 2019 r.") == 2019
    assert declaration_year("OSWIADCZENIE MAJATKOWE radnego gminy") is None
