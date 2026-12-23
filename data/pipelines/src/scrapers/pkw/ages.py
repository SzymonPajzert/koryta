"""When a local candidate was born, by the age („wiek”) PKW gives them.

Read off some 40,000 candidacies of people whose birth date is known, on
2026-10-23. The Sejm, Senate and European lists since 2001 give no age.
"""

from datetime import date, timedelta

from scrapers.pkw.offices import BURMISTRZ, PREZYDENT, WOJT

#: The day each local election's ages are counted on: the vote's, but for 2024,
#: whose lists PKW generated on 2025-03-17 with the ages of that day.
COUNTED_ON = {
    1998: date(1998, 10, 11),
    2002: date(2002, 10, 27),
    2006: date(2006, 11, 12),
    2010: date(2010, 11, 21),
    2014: date(2014, 11, 16),
    2018: date(2018, 10, 21),
    2024: date(2025, 3, 17),
}
#: The first list whose ages are all the exact ones of that day. The older ones
#: mix it with the year of the vote less the year of birth, and with the age
#: at registration, up to 45 days before.
EXACT_SINCE = 2014
REGISTERED_BEFORE = timedelta(days=45)
#: In 2014 the town heads' list still has both.
TOWN_HEADS = (WOJT, BURMISTRZ, PREZYDENT)


def _years_before(day: date, years: int) -> date:
    try:
        return day.replace(year=day.year - years)
    except ValueError:  # 29 February
        return day.replace(year=day.year - years, day=28)


def born_between(year: int, office: str | None, age: int) -> tuple[date, date] | None:
    """The first and the last day a candidate of this age can have been born
    on; None for an election nobody has measured the ages of."""
    counted = COUNTED_ON.get(year)
    if counted is None:
        return None
    by_year = date(year - age, 1, 1), date(year - age, 12, 31)
    if year < EXACT_SINCE:
        oldest = _years_before(counted - REGISTERED_BEFORE, age + 1)
        return oldest + timedelta(days=1), by_year[1]
    first = _years_before(counted, age + 1) + timedelta(days=1)
    last = _years_before(counted, age)
    if year == 2014 and office in TOWN_HEADS:
        return min(first, by_year[0]), max(last, by_year[1])
    return first, last


def age_fits(year: int, office: str | None, birth_year: int, born: date) -> bool:
    """Whether somebody born on this day has the age PKW gives the candidate -
    `birth_year` being `PeoplePKW`'s, the year of the vote less that age. An
    election nobody has measured is held to the year, give or take one, as
    `people_merged` holds every one."""
    between = born_between(year, office, year - birth_year)
    if between is None:
        return abs(born.year - birth_year) <= 1
    return between[0] <= born <= between[1]
