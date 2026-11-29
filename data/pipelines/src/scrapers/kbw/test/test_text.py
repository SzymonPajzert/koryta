from datetime import date

import pytest

from scrapers.kbw.text import dates_in, first_date, fold, same_word


@pytest.mark.parametrize(
    ("one", "other"),
    [
        ("rog", "roga"),  # Róg, Roga
        ("kozera", "kozery"),
        ("lisiecka", "lisieckiej"),
        ("mazowieckie", "mazowieckiego"),
        ("pawel", "pawla"),  # a vowel lost before the ending
        ("marek", "marka"),
        ("koziol", "kozla"),
        ("ewa", "ewy"),
        ("jesiotr", "jesiotra"),
        ("kowalski", "kowalskiego"),
        ("pietrucha", "pietruchy"),
        ("busko", "busku"),
        ("gorne", "gornych"),
    ],
)
def test_one_word_in_two_cases(one, other):
    assert same_word(one, other)
    assert same_word(other, one)


@pytest.mark.parametrize(
    ("one", "other"),
    [
        ("rog", "rogalski"),
        ("przy", "przybyl"),  # the word, not Przybył
        ("do", "dorota"),
        ("rady", "rafal"),
        ("marek", "marcin"),  # a komisarz's signature, not a candidate
        ("ewa", "ewelina"),
        ("jan", "janusz"),
        ("nowak", "nowakowski"),
    ],
)
def test_two_words(one, other):
    assert not same_word(one, other)


def test_fold_drops_case_and_diacritics():
    assert fold("Świerszcz Łukasz, KKW") == "swierszcz lukasz kkw"
    assert fold("nr 13\u2014KWW „Nasz Zdrój”") == "nr 13 kww nasz zdroj"


def test_dates_in_every_spelling_the_decisions_use():
    text = "z dnia 8 listopada 2024 r. … 2024-0916 … 08.11.2024 r. … 31 lutego 2024"
    assert [day for _, day in dates_in(text)] == [
        date(2024, 11, 8),
        date(2024, 9, 16),
        date(2024, 11, 8),
    ]


def test_dates_a_scan_joined_or_misread():
    text = "z dnia8listopada2024r. … z dniem I sierpnia 2022 r. … Sala III maja 2022"
    assert [day for _, day in dates_in(text)] == [date(2024, 11, 8), date(2022, 8, 1)]


def test_first_date_is_none_without_one():
    assert first_date("uchwała Rady Dzielnicy") is None
