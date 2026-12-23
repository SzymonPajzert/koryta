"""Whose age PKW's is: the days a local candidate can have been born on."""

from datetime import date

import pytest

from scrapers.pkw.ages import age_fits, born_between


@pytest.mark.parametrize(
    ("year", "office", "age", "first", "last"),
    [
        # The day of the vote, to the day.
        (2018, "Rada gminy", 48, date(1969, 10, 22), date(1970, 10, 21)),
        (2014, "Rada gminy", 44, date(1969, 11, 17), date(1970, 11, 16)),
        # A town head's of 2014 may be the year of the vote less that of birth.
        (2014, "Wójt", 44, date(1969, 11, 17), date(1970, 12, 31)),
        # The 2024 lists give the ages of March 2025.
        (2024, "Wójt", 54, date(1970, 3, 18), date(1971, 3, 17)),
        # So may any older one, or it is the age at registration.
        (2010, "Rada gminy", 40, date(1969, 10, 8), date(1970, 12, 31)),
        (1998, "Rada gminy", 28, date(1969, 8, 28), date(1970, 12, 31)),
    ],
)
def test_the_days_an_age_leaves(year, office, age, first, last):
    assert born_between(year, office, age) == (first, last)


def test_an_age_off_by_a_day_is_another_person_s():
    # 48 on 21 October 2018, which `PeoplePKW` keeps as born in 1970.
    assert age_fits(2018, "Rada gminy", 1970, date(1970, 10, 21))
    assert not age_fits(2018, "Rada gminy", 1970, date(1970, 10, 22))
    assert age_fits(2018, "Rada gminy", 1970, date(1969, 10, 22))
    assert not age_fits(2018, "Rada gminy", 1970, date(1969, 10, 21))


def test_an_election_nobody_measured_is_held_to_the_year_give_or_take_one():
    assert born_between(2029, "Rada gminy", 59) is None
    assert age_fits(2029, "Rada gminy", 1970, date(1971, 12, 31))
    assert not age_fits(2029, "Rada gminy", 1970, date(1972, 1, 1))
