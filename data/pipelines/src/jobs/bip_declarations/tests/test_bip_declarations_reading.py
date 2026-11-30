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
    filed_on_in_name,
    in_windows,
    name_in_text,
    name_matches,
    parse_date,
    year_typo_date,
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


@pytest.mark.parametrize(
    ("text", "born"),
    [
        # Corpus 1 (Dąbrowa Górnicza), 3 (Ożarowice), 8 (Małopolska 2702307),
        # 9 (Żnin) of local_artifacts' 2026-11-28 corpus, as OCR gives them.
        ("11 marca 1972r. w Bedzinie", date(1972, 3, 11)),
        ("01. V. 1979", date(1979, 5, 1)),
        ("01, V, 1979", date(1979, 5, 1)),  # commas for dots
        ("01.Vl.1979", date(1979, 6, 1)),  # l for I
        ("11. X. 1951", date(1951, 10, 11)),
        ("01 XII 1979", date(1979, 12, 1)),
        ("2 sierpnia 1978r.", date(1978, 8, 2)),
        ("1 grudnia 1975", date(1975, 12, 1)),
        ("15 lutego 1979", date(1979, 2, 15)),
        ("1 grudz. 1975", date(1975, 12, 1)),
        ("15 lis 1979", date(1979, 11, 15)),
        ("15 paź 1979", date(1979, 10, 15)),
        ("15 wrz 1979", date(1979, 9, 15)),
        ("15 sty 1979", date(1979, 1, 15)),
        ("15 kwi. 1979", date(1979, 4, 15)),
        ("15 czerwiec 1979", date(1979, 6, 15)),
        # Month first, where only that reading makes a day.
        ("01-23-1970", date(1970, 1, 23)),
        ("03-04-1970", date(1970, 4, 3)),  # day first, as Polish forms are
        ("styczeń 23 1970", date(1970, 1, 23)),
        ("stycznia 23, 1970", date(1970, 1, 23)),
        ("23 STYCZNIA 1970 R.", date(1970, 1, 23)),
        ("23 września 1970", date(1970, 9, 23)),  # folded diacritics
        ("23 wrzesnia 1970", date(1970, 9, 23)),
        # Spaces for dots, and no separator at all.
        ("23 10 1962", date(1962, 10, 23)),
        ("23101962", date(1962, 10, 23)),
        ("23,10,1962", date(1962, 10, 23)),
        ("23 stycz. 1970", date(1970, 1, 23)),
        ("23 PAŹDZIERNIKA 1962", date(1962, 10, 23)),
        ("23 pazdziernika 1962", date(1962, 10, 23)),
        ("231062", date(1962, 10, 23)),  # a two-digit year, filed in 2024
        # Corpus 16: written on the dotted line, its dots and the guide's merged.
        ("03101950", date(1950, 10, 3)),
        ("0.3.1.0.1.9.5.0", date(1950, 10, 3)),
        ("0 . 3 . 1 . 0 . 1 . 9 . 5 . 0", date(1950, 10, 3)),
        # Corpus 16 as RapidOCR reads it: a handwritten 0 read as q.
        ("Q31Q1950...", date(1950, 10, 3)),
        ("1q.03.1965", date(1965, 3, 19)),  # q as 9 first, where it makes a date
        # Corpus 22: one glyph of the year no digit; one digit in its place
        # makes an adult's birth date, so it is read.
        ("31.12.1(76", date(1976, 12, 31)),
        ("31.12.1C76", date(1976, 12, 31)),
        ("31.12.19(6", None),  # 1926 to 1996 all fit: for readers
        (".1.9.49", None),  # Ożarowice's "01. V. 1979" as RapidOCR read it
        ("230106", date(2006, 1, 23)),  # 2006 is 18 years, 1906 is 118
        ("302202", None),  # Sokółka's 23.02.2024 as RapidOCR read it
        ("32101962", None),  # no such day
        # Corpus 15 (Zawadzkie): "II" printed so that it reads "ll".
        ("6 II 1961 roku", date(1961, 2, 6)),
        ("6 ll 1961 roku", date(1961, 2, 6)),
        # A place pulled into the window where the month is unreadable only
        # starts like a month: none of these is one.
        ("8 lipno 1962", None),
        ("12 grudziadz 1970", None),
        ("3 sierpc 1958", None),
        ("5 majdan 1966", None),
        ("9 czerwionka 1971", None),
        # No year: for readers (corpus 2).
        ("1 grudnia", None),
    ],
)
def test_months_by_their_names_and_in_roman(text, born):
    assert date_in(text, reference=date(2024, 4, 30)) == born


def test_the_acts_dates_are_left_out_only_where_an_act_is_quoted():
    assert parse_date("ustawy z dnia 8 marca 1990 r. o samorzadzie") is None
    assert parse_date("8.03.1990 r. o samorzadzie gminnym") is None
    # Somebody born on such a day is read.
    assert parse_date("05.06.1998 w gdansku") == date(1998, 6, 5)
    born, _ = born_in_text("urodzony(a) 05.06.1998 w Gdańsku (miejsce zatrudnienia")
    assert born == date(1998, 6, 5)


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
        # The guide line's dots run into the date (corpus 6 read with more contrast).
        (".10.09.50", date(2024, 4, 10), date(1950, 9, 10)),
        # Of 19yy and 20yy, the one that can be a birth date (decision on
        # 2026-11-29): 2005 is 19 years, 1905 is 119.
        ("10.09.05", date(2024, 4, 10), date(2005, 9, 10)),
        # 2024 is the filing year itself, 1924 is 99 years.
        ("10.09.24", date(2024, 4, 10), date(1924, 9, 10)),
        # 2015 is 8 years, 1915 is 108: neither, for readers. The two are 100
        # years apart, so both cannot fit the 18 to 100 years.
        ("10.09.15", date(2024, 4, 10), None),
        # A two-digit year in 2010 is 19yy whatever it is, if the age fits.
        ("10.09.70", date(2010, 4, 30), date(1970, 9, 10)),
        ("10.09.1950", date(2024, 4, 10), date(1950, 9, 10)),
    ],
)
def test_a_two_digit_year_is_read_in_the_century_that_makes_a_birth_date(
    text, filed, born
):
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


@pytest.mark.parametrize(
    ("text", "born"),
    [
        # Opoczno's typed sentence, spaces for dots (corpus #31).
        ("Urodzony 24 06 1974 w Opocznie.", date(1974, 6, 24)),
        # Grabowo's year first, dots and a trailing one (corpus #30).
        ("urodzony(a) 1959.01.02. w Grabowie", date(1959, 1, 2)),
    ],
)
def test_born_in_text_reads_spaced_and_year_first_dates(text, born):
    assert born_in_text(text, date(2025, 4, 30))[0] == born


@pytest.mark.parametrize(
    ("url", "named"),
    [
        (
            "https://fs.siteor.com/opoczno/files/Oswiadczenia/2024/kierownictwo/"
            "zieba_jan_20250430.pdf?1747833034",
            date(2025, 4, 30),
        ),
        # An upload stamp: the day before the hour.
        (
            "https://sptomaszowlubelski.bip.lubelskie.pl/upload/pliki/"
            "fila_jan_202405091004.pdf",
            date(2024, 5, 9),
        ),
        ("https://bip.example.pl/oswiadczenie_2023-04-28.pdf", date(2023, 4, 28)),
        ("https://bip.example.pl/Kowalski%2030.04.2025.pdf", date(2025, 4, 30)),
        # No date, an impossible one, one after today, a bare year.
        ("https://bip.example.pl/download/attachment/35444/om2022-kwojtal.pdf", None),
        ("https://bip.example.pl/oswiadczenie_20251340.pdf", None),
        ("https://bip.example.pl/oswiadczenie_20270101.pdf", None),
        ("https://bip.torun.pl/attachments/download/52272", None),
    ],
)
def test_filed_on_in_name(url, named):
    assert filed_on_in_name(url, date(2026, 11, 29)) == named


@pytest.mark.parametrize(
    ("text", "born"),
    [
        # Kalisz's "01.06.1979", the month's zero scribbled over (corpus #37).
        ("01-86-1979r.", date(1979, 6, 1)),
        ("01-B6-1979r.", date(1979, 6, 1)),
        ("01-%6-1979", date(1979, 6, 1)),
        # A blot before 0-2 could be 0 or 1: left to readers.
        ("01-B1-1979", None),
        ("01-81-1979", None),
    ],
)
def test_a_blotted_first_digit_of_the_month_is_zero_when_it_must_be(text, born):
    assert date_in(text, date(2024, 6, 1)) == born


@pytest.mark.parametrize(
    ("text", "born"),
    [
        # What vision models wrote on corpus 19 and 6 (2026-11-29).
        ("27:05- 1982", date(1982, 5, 27)),
        ("10. 09. - 50 r", date(1950, 9, 10)),
        ("27 :05 1982", date(1982, 5, 27)),
        # A time before the date is not read as part of it.
        ("12:30 23.10.1962", date(1962, 10, 23)),
    ],
)
def test_a_colon_or_a_run_of_separators_is_read_as_one(text, born):
    assert date_in(text, date(2024, 4, 30)) == born


@pytest.mark.parametrize(
    ("text", "suggested"),
    [
        # Powiat nyski's typed "23 lipca 19777 r." (corpus K38): either 7 out.
        ("23 lipca 19777 r. w Ziebicach", date(1977, 7, 23)),
        ("23.07.19777", date(1977, 7, 23)),
        # No digit twice in a row: nothing to take out.
        ("23.07.19785", None),
        # 1966 and 1996 both make an adult: no suggestion.
        ("10.05.19966", None),
        # A year that reads as it is needs no suggestion.
        ("23.07.1977", None),
    ],
)
def test_a_year_with_a_digit_typed_twice_suggests_the_one_year_that_fits(
    text, suggested
):
    assert year_typo_date(text, date(2025, 4, 30)) == suggested


def test_a_year_typo_is_only_a_suggestion():
    assert date_in("23 lipca 19777 r.", date(2025, 4, 30)) is None


def test_a_month_in_the_nominative_is_read_as_in_the_genitive():
    # Skarżysko-Kamienna's handwritten "3 maj 1982r" (corpus K39).
    assert date_in("3 maj 1982r", date(2026, 3, 5)) == date(1982, 5, 3)
