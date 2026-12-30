from datetime import date

from scrapers.kbw.match import ELECTION_DAYS, TERM_ENDS
from scrapers.kbw.researched_ends import ENDED_SEATS

NATIONAL = ("Sejm", "Senat")
#: The vote for the Sejm and the Senate, and the last day of the term it opened.
NATIONAL_TERMS = {
    2001: (date(2001, 9, 23), date(2005, 10, 18)),
    2005: (date(2005, 9, 25), date(2007, 11, 4)),
    2007: (date(2007, 10, 21), date(2011, 11, 7)),
    2011: (date(2011, 10, 9), date(2015, 11, 11)),
    2015: (date(2015, 10, 25), date(2019, 11, 11)),
    2019: (date(2019, 10, 13), date(2023, 11, 12)),
    2023: (date(2023, 10, 15), date.max),
}


def test_every_end_has_its_source_and_a_day_of_its_term():
    for (office, year), ends in ENDED_SEATS.items():
        vote, last_day = (
            NATIONAL_TERMS[year]
            if office in NATIONAL
            else (ELECTION_DAYS[year], TERM_ENDS.get(year, date.max))
        )
        for end in ends:
            assert vote < date.fromisoformat(end.day) <= last_day, end
            assert end.reason != "", end
            assert end.source.startswith(("M.P. ", "https://")), end
            assert (end.teryt is None) == (office in NATIONAL), end


def test_nobody_is_listed_twice_for_one_seat():
    for seat, ends in ENDED_SEATS.items():
        names = [(end.name, end.teryt) for end in ends]
        assert len(names) == len(set(names)), seat
