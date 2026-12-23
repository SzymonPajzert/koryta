from dataclasses import replace
from datetime import date

from scrapers.kbw.decisions import OTHER_OFFICE
from scrapers.kbw.events import Event, decision_events, merge, row_events
from scrapers.kbw.match import Candidacy, Places, Pool, boilerplate
from scrapers.kbw.tables import table_rows
from scrapers.kbw.test.test_decisions import (
    BY_ELECTION,
    FILLED,
    JUDGEMENT,
    LETTER,
    NOT_HELD,
    OLD_LAW,
    OLD_VOTE,
    REPLACED,
    RESIGNED,
    VOTE_DAY_2018,
)
from scrapers.kbw.test.test_tables import WARSAW

PLACES = Places(
    gmina_names={
        "260101": "Busko-Zdrój",
        "266101": "Kielce",
        "146501": "Warszawa",
        "141703": "Celestynów",
    },
    powiat_names={
        "2601": "buski",
        "2604": "kielecki",
        "1465": "Warszawa",
        "1417": "otwocki",
    },
    woj_names={"14": "MAZOWIECKIE", "26": "ŚWIĘTOKRZYSKIE"},
)


def candidacy(
    name, first, last, year, teryt, office, won, committee="KKW KOALICJA OBYWATELSKA"
):
    return Candidacy(name, first, last, year, teryt, office, won, committee)


POOL = Pool(
    [
        candidacy(
            "ŚWIERSZCZ Paweł Jarosław",
            "Paweł",
            "ŚWIERSZCZ",
            2024,
            "260101",
            "Rada gminy",
            True,
        ),
        # The same man stood for burmistrz too: the decision is about the council.
        candidacy(
            "ŚWIERSZCZ Paweł Jarosław",
            "Paweł",
            "ŚWIERSZCZ",
            2024,
            "260101",
            "Burmistrz",
            False,
        ),
        candidacy(
            "KLONEK Robert Tomasz",
            "Robert",
            "KLONEK",
            2024,
            "260101",
            "Rada gminy",
            False,
        ),
        # A namesake elsewhere, whose council the decision does not name.
        candidacy(
            "KLONEK Robert", "Robert", "KLONEK", 2024, "141703", "Rada gminy", False
        ),
        candidacy(
            "Jesiotr Tomasz", "Tomasz", "Jesiotr", 2018, "140000", "Sejmik", True
        ),
        candidacy("Zawilska Ewa", "Ewa", "Zawilska", 2018, "140000", "Sejmik", False),
        candidacy(
            "KRAKOWIAK Jarosław Karol",
            "Jarosław",
            "KRAKOWIAK",
            2024,
            "140000",
            "Sejmik",
            True,
        ),
        candidacy(
            "JAWOREK Michał", "Michał", "JAWOREK", 2024, "140000", "Sejmik", False
        ),
    ]
)


def sides(events):
    return {
        (e.candidacy.pkw_name, e.candidacy.office, e.role, e.day, e.day_kind, e.reason)
        for e in events
    }


def test_an_end_names_the_council_seat_not_the_mayoral_run():
    events = decision_events(RESIGNED, "u1", "26", 2024, POOL, PLACES, frozenset())
    assert sides(events) == {
        (
            "ŚWIERSZCZ Paweł Jarosław",
            "Rada gminy",
            "ended",
            date(2024, 10, 31),
            "effective",
            "zrzeczenie się mandatu",
        )
    }


def test_a_seat_taken_over_from_the_list_by_the_named_council():
    events = decision_events(FILLED, "u2", "26", 2024, POOL, PLACES, frozenset())
    assert sides(events) == {
        (
            "KLONEK Robert Tomasz",
            "Rada gminy",
            "took_over",
            date(2024, 12, 11),
            "decided",
            None,
        )
    }


def test_both_sides_of_one_decision_in_the_genitive():
    events = decision_events(REPLACED, "u3", "14", 2018, POOL, PLACES, frozenset())
    assert sides(events) == {
        ("Jesiotr Tomasz", "Sejmik", "ended", date(2021, 2, 9), "cited", None),
        ("Zawilska Ewa", "Sejmik", "took_over", date(2021, 3, 16), "decided", None),
    }


def left(name, council="Rady Miejskiej w Busku-Zdroju", term=""):
    """A komisarz's decision of April 2024 that states one end."""
    return f"""POSTANOWIENIE NR 1/2024 KOMISARZA WYBORCZEGO W KIELCACH II
z dnia 24 kwietnia 2024 r. w sprawie stwierdzenia wygaśnięcia mandatu radnego {council}
§ 1. Stwierdza się wygaśnięcie z dniem 23 kwietnia 2024 r. mandatu radnego wybranego do
{council} w okręgu wyborczym nr 2 z listy nr 14 - KWW NASZ ZDRÓJ{term}, z powodu
pisemnego zrzeczenia się mandatu. Radnym, którego mandat wygasł jest {name}.
§ 2. Postanowienie przekazuje się Zainteresowanemu, Wojewodzie Świętokrzyskiemu
oraz Przewodniczącemu {council}."""


def councillor(name, year=2024, office="Rada gminy", won=True):
    """A made-up candidate of Busko-Zdrój, or of its powiat, as PKW writes one."""
    last, first = name.split()[:2]
    teryt = "260100" if office == "Rada powiatu" else "260101"
    return candidacy(name, first, last, year, teryt, office, won)


def changed(text, *people, section=2024):
    """Whose seat one paper changes, of the people who stood."""
    found = decision_events(text, "u", "26", section, Pool(people), PLACES, frozenset())
    return [
        (c.candidacy.pkw_name, c.candidacy.election_year, c.role, c.day)
        for c in merge(found)
    ]


def ended(name, year=2024):
    """What `left` changes for whoever left."""
    return [(name, year, "ended", date(2024, 4, 23))]


def test_a_middle_name_calls_nobody():
    day = date(2024, 4, 23)
    rafal, ryszard = councillor("GŁUSZEC Rafał Ryszard"), councillor("GŁUSZEC Ryszard")
    for name in ("Rafał Ryszard GŁUSZEC", "GŁUSZEC Rafał Ryszard"):
        assert changed(left(name), rafal, ryszard) == [
            ("GŁUSZEC Rafał Ryszard", 2024, "ended", day)
        ]
    # Some people's two names stand the other way round in PKW's files.
    swapped, other = councillor("GŁUSZEC Ryszard Rafał"), councillor("KORMORAN Rafał")
    assert changed(left("Rafał Ryszard GŁUSZEC"), swapped, other) == [
        ("GŁUSZEC Ryszard Rafał", 2024, "ended", day)
    ]


def test_a_namesake_in_another_kind_of_council_keeps_the_seat():
    town = councillor("GŁUSZEC Rafał")
    powiat = councillor("GŁUSZEC Rafał Jan", office="Rada powiatu")
    day = date(2024, 4, 23)
    assert changed(left("Rafał GŁUSZEC"), town, powiat) == [
        ("GŁUSZEC Rafał", 2024, "ended", day)
    ]
    assert changed(left("Rafał GŁUSZEC"), powiat) == []
    assert changed(left("Rafał GŁUSZEC", "Rady Powiatu Buskiego"), town, powiat) == [
        ("GŁUSZEC Rafał Jan", 2024, "ended", day)
    ]


def test_a_namesake_from_the_komisarzs_town_keeps_the_seat():
    # „KOMISARZA WYBORCZEGO W KIELCACH” is not „Rady Miejskiej w …”.
    here = councillor("GŁUSZEC Rafał Jan")
    there = replace(councillor("GŁUSZEC Rafał", office="Rada miasta"), teryt="266101")
    assert changed(left("Rafał GŁUSZEC"), here, there) == ended("GŁUSZEC Rafał Jan")


def test_a_powiats_council_that_sits_outside_it():
    rafal = councillor("GŁUSZEC Rafał", office="Rada powiatu")
    kielecki = replace(rafal, teryt="260400")
    text = left("Rafał GŁUSZEC", "Rady Powiatu w Kielcach")
    assert changed(text, rafal, kielecki) == ended("GŁUSZEC Rafał")
    assert changed(text, rafal) == []


def test_two_namesakes_in_one_council():
    jan = councillor("GŁUSZEC Rafał Jan")
    piotr = councillor("GŁUSZEC Rafał Piotr")
    text = left("Rafał Piotr GŁUSZEC")
    assert changed(text, jan, piotr) == ended("GŁUSZEC Rafał Piotr")
    # Without the second name, by the vote: a mandate that ended was won.
    text = left("Rafał GŁUSZEC")
    assert changed(text, jan, replace(piotr, won=False)) == ended("GŁUSZEC Rafał Jan")
    assert changed(text, jan, piotr) == []


def test_half_of_a_double_surname_is_somebody_else():
    maria, half = councillor("KWIATEK-RÓŻA Maria"), councillor("KWIATEK Maria")
    text = left("Maria KWIATEK-RÓŻA")
    assert changed(text, maria, half) == ended("KWIATEK-RÓŻA Maria")
    # A surname added since the vote.
    assert changed(text, half) == ended("KWIATEK Maria")


def test_a_name_a_scan_joined():
    text = left("RafałGŁUSZEC").replace("jest Rafał", "jestRafał")
    assert changed(text, councillor("GŁUSZEC Rafał")) == ended("GŁUSZEC Rafał")


def test_a_committees_founder_keeps_the_seat():
    who_left = councillor("KORMORAN Jan Marian", 2018, "Rada powiatu")
    founder = councillor("SZUWAREK Adam", 2018)
    assert changed(VOTE_DAY_2018, who_left, founder, section=2018) == [
        ("KORMORAN Jan Marian", 2018, "ended", date(2018, 10, 31))
    ]
    rafal, adam = councillor("GŁUSZEC Rafał"), councillor("SZUWAREK Adam")
    for committee in (
        "KWW RAZEM Z ADAMEM SZUWARKIEM",
        "KWWADAMA SZUWARKA",
        'KWW ,,NASZ ZDRÓJ" Adama Szuwarka',
        "KomitetWyborczyWyborców Adama Szuwarka",
    ):
        text = left("Rafał GŁUSZEC").replace("KWW NASZ ZDRÓJ", committee)
        assert changed(text, rafal, adam) == ended("GŁUSZEC Rafał")
    # After its name a comma or „Pan” begins somebody's own.
    for words in ("KWW NASZ ZDRÓJ, Adama Szuwarka", "KWW ZDRÓJ Pana Adama Szuwarka"):
        text = left("").replace("KWW NASZ ZDRÓJ", words)
        assert changed(text, adam) == ended("SZUWAREK Adam")


def test_an_end_in_april_2024_goes_to_the_term_the_decision_names():
    old, new = councillor("GŁUSZEC Rafał", 2018), councillor("GŁUSZEC Rafał", 2024)
    old_term = left(
        "Rafał GŁUSZEC", term=" w kadencji upływającej w dniu 30 kwietnia 2024 r."
    )
    day = date(2024, 4, 23)
    assert changed(old_term, old, new) == [("GŁUSZEC Rafał", 2018, "ended", day)]
    assert changed(left("Rafał GŁUSZEC"), old, new) == [
        ("GŁUSZEC Rafał", 2024, "ended", day)
    ]
    # Where it does not say, to the term the delegatura keeps it with.
    assert changed(left("Rafał GŁUSZEC"), old, new, section=2018) == [
        ("GŁUSZEC Rafał", 2018, "ended", day)
    ]


def test_a_paper_that_ends_no_mandate_changes_nothing():
    for text, office, year in (
        (BY_ELECTION, "Rada gminy", 2018),
        (LETTER, "Rada powiatu", 2014),
        (OLD_LAW, "Rada gminy", 2014),
        (JUDGEMENT, "Rada gminy", 2018),
        (NOT_HELD, "Rada gminy", 2014),
        (OLD_VOTE, "Rada gminy", 2014),
    ):
        for won in (True, False):
            adam = councillor("SZUWAREK Adam", year, office, won)
            assert changed(text, adam, section=year) == []


def test_a_mayor_who_left_a_council_keeps_the_town_hall():
    # A decision that names the seat and never writes „mandat radnego”.
    filled = """POSTANOWIENIE KOMISARZA WYBORCZEGO W KIELCACH
z dnia 28 listopada 2014 r. w sprawie zmiany w składzie rady.
Postanawiam: § 1. O wstąpieniu w miejsce Pana Jana
Kormorana, wybranego w okręgu wyborczym nr 1 radnym Rady Powiatu w Busku-Zdroju, Pani
Anny Grążel, kandydatki z tej samej listy"""
    seat = councillor("KORMORAN Jan", 2014, "Rada powiatu")
    town_hall = councillor("KORMORAN Jan", 2014, "Burmistrz")
    assert changed(filled, town_hall, section=2014) == []
    assert changed(filled, seat, section=2014) == [
        ("KORMORAN Jan", 2014, "ended", None)
    ]
    # She came in, though it names her after him.
    anna = councillor("GRĄŻEL Anna", 2014, "Rada powiatu", won=False)
    assert changed(filled, anna, section=2014) == [
        ("GRĄŻEL Anna", 2014, "took_over", date(2014, 11, 28))
    ]


def test_a_list_of_the_seats_filled_ends_nobodys():
    # Radom's: each line is a decision and who came in by it.
    page = """Postanowienia Komisarza Wyborczego w sprawie obsadzenia mandatu radnego
Nr 1/2019 z dnia 15 lutego 2019 r. - obsadzenie mandatu radnego Rady Miejskiej w Busku -
Jan Kormoran; Nr 2/2019 z dnia 4 marca 2019 r. - obsadzenie mandatu radnego Rady
Miejskiej w Busku - Pani Anna Grążel; Nr 3/2019 z dnia 5 marca 2019 r. w sprawie
wygaśnięcia mandatu radnego Rady Miejskiej w Busku-Zdroju - Dorota Kalandra"""
    people = [
        councillor("KORMORAN Jan", 2018),
        councillor("GRĄŻEL Anna", 2018, won=False),
        councillor("KALANDRA Dorota", 2018),
    ]
    assert changed(page, *people, section=2018) == [
        ("GRĄŻEL Anna", 2018, "took_over", None),
        ("KALANDRA Dorota", 2018, "ended", None),
    ]


def test_whoever_signed_keeps_the_seat():
    resolution = """UCHWAŁA NR I/1/2020 RADY POWIATU W BUSKU-ZDROJU
z dnia 6 listopada 2020 r. w sprawie stwierdzenia wygaśnięcia mandatu radnego
§ 1. Stwierdza się wygaśnięcie mandatu radnego Rady Powiatu w Busku-Zdroju Pani
Doroty Kalandry z powodu nieposiadania prawa wybieralności w dniu wyborów.
§ 2. Zobowiązuje się Przewodniczącego Rady Powiatu w Busku-Zdroju do przesłania
niniejszej uchwały Wojewodzie."""
    dorota = councillor("KALANDRA Dorota", 2018, "Rada powiatu")
    robert = councillor("TATARAK Robert", 2018, "Rada powiatu")
    for signature in (
        "PRZEWODNICZĄCY RADY Robert Tatarak",
        # A title the scan lost, after the act's last clause.
        "Uchwała wchodzi w życie z dniem podjęcia. PRZEWPDNICZACY RADY Robert Tatarak",
        "Podpisany Strona 1 Elektronicznie podpisany przez: Robert Tatarak",
    ):
        assert changed(f"{resolution} {signature}", dorota, robert, section=2018) == [
            ("KALANDRA Dorota", 2018, "ended", date(2020, 11, 6))
        ]


def test_who_let_the_seat_pass_is_no_third_name_of_a_list():
    filled = """POSTANOWIENIE KOMISARZA WYBORCZEGO W KIELCACH z dnia 16 marca 2015 r.
w sprawie obsadzenia mandatu radnego Rady Miejskiej w Busku-Zdroju
§ 1. W związku z wygaśnięciem mandatu radnego Jana Kormorana stwierdzonym
postanowieniem z dnia 16 lutego 2015 r., wobec zrzeczenia się pierwszeństwa do
obsadzenia mandatu przez Adama Szuwarka, na jego miejsce wstępuje Anna Grążel"""
    people = [
        councillor("KORMORAN Jan", 2014),
        councillor("SZUWAREK Adam", 2014, won=False),
        councillor("GRĄŻEL Anna", 2014, won=False),
    ]
    assert changed(filled, *people, section=2014) == [
        ("KORMORAN Jan", 2014, "ended", date(2015, 2, 16)),
        ("GRĄŻEL Anna", 2014, "took_over", date(2015, 3, 16)),
    ]


def test_the_vote_tells_two_apart_whom_the_words_put_on_one_side():
    filled = """POSTANOWIENIE KOMISARZA WYBORCZEGO W KIELCACH z dnia 11 grudnia 2015 r.
w sprawie obsadzenia mandatu radnego Rady Miejskiej w Busku-Zdroju
§ 1. W związku z wygaśnięciem mandatu radnego Jana Kormorana na jego miejsce wstępuje
następny po kandydacie, który obsadził inny wygasły mandat - Pani Anna Grążel"""
    jan = councillor("KORMORAN Jan", 2014)
    anna = councillor("GRĄŻEL Anna", 2014, won=False)
    assert changed(filled, jan, anna, section=2014) == [
        ("KORMORAN Jan", 2014, "ended", None),
        ("GRĄŻEL Anna", 2014, "took_over", date(2015, 12, 11)),
    ]


def test_a_table_kept_as_a_pdf_dates_nobody():
    def read(table, *people):
        pool = Pool(people)
        return sides(decision_events(table, "u", "26", 2018, pool, PLACES, frozenset()))

    # Its first day is of the first row's first act.
    council = """Postanowienie w sprawie stwierdzenia wygaśnięcia mandatu radnego
Imię i nazwisko radnego, którego mandat wygasł Postanowienie w sprawie obsadzenia
1 z dnia 2 listopada 2018 r. Rada Miejska w Busku-Zdroju Jan KORMORAN śmierć
z dnia 28 listopada 2022 r. Anna GRĄŻEL"""
    jan = councillor("KORMORAN Jan", 2018)
    anna = councillor("GRĄŻEL Anna", 2018, won=False)
    assert read(council, jan, anna) == {
        ("KORMORAN Jan", "Rada gminy", "ended", None, "listed", "śmierć"),
        ("GRĄŻEL Anna", "Rada gminy", "took_over", None, "listed", None),
    }
    # Whoever lost the vote for a town hall may have left it or won an early one.
    mayors = """Wygaszenia mandatów burmistrzów Imię i nazwisko W/B/P Przyczyna
Postanowienie z dnia 19 listopada 2019 r. Busko-Zdrój Adam SZUWAREK śmierć
Anna GRĄŻEL"""
    adam = councillor("SZUWAREK Adam", 2018, "Burmistrz")
    anna = councillor("GRĄŻEL Anna", 2018, "Burmistrz", won=False)
    assert read(mayors, adam, anna) == {
        ("SZUWAREK Adam", "Burmistrz", "ended", None, "listed", "śmierć")
    }


def test_each_ones_own_reason_in_a_paper_that_ends_two_seats():
    paper = """POSTANOWIENIE KOMISARZA WYBORCZEGO W KIELCACH z dnia 3 grudnia 2014 r.
§ 1. Stwierdzić wygaśnięcie mandatu radnego Jana Kormorana, wybranego do Rady Miejskiej
w Busku-Zdroju w okręgu nr 2, z powodu śmierci. § 2. Stwierdzić wygaśnięcie mandatu
radnego Adama Szuwarka, wybranego do Rady Miejskiej w Busku-Zdroju w okręgu nr 5,
z uwagi na pisemne zrzeczenie się mandatu."""
    pool = Pool([councillor("KORMORAN Jan", 2014), councillor("SZUWAREK Adam", 2014)])
    found = decision_events(paper, "u", "26", 2014, pool, PLACES, frozenset())
    assert {e.candidacy.pkw_name: e.reason for e in found} == {
        "KORMORAN Jan": "śmierć",
        "SZUWAREK Adam": "zrzeczenie się mandatu",
    }


def test_a_first_name_in_any_case_is_no_boilerplate():
    pool = Pool([councillor("GŁUSZEC Piotr")])
    texts = ["Postanowienie o wygaśnięciu mandatu radnego Piotra Głuszca"] * 30
    common = boilerplate(texts, pool.names, pool.given)
    assert "postanowienie" in common
    assert "piotra" not in common


def test_table_rows():
    rows = table_rows(WARSAW, "Zmiany w składach - kadencja 2024 - 2029")
    events = [
        e
        for row in rows
        for e in row_events(row, "page", "14", 2024, POOL, PLACES, frozenset())
    ]
    assert sides(events) == {
        (
            "KRAKOWIAK Jarosław Karol",
            "Sejmik",
            "ended",
            date(2024, 6, 26),
            "table",
            "wybór na posła",
        ),
        ("JAWOREK Michał", "Sejmik", "took_over", date(2024, 7, 8), "table", None),
    }


def test_a_day_outside_its_term_dates_nothing():
    (one,) = [c for c in POOL._by_key[("14", "kra")]]
    # A scan without its heading: the day is the cited act's.
    act = Event(one, "ended", date(2011, 1, 5), "decided", "śmierć", "scan")
    table = Event(one, "ended", date(2024, 6, 26), "table", None, "page")

    (undated,) = merge([act])
    assert (undated.day, undated.day_kind, undated.reason) == (None, None, "śmierć")
    (dated,) = merge([act, table])
    assert (dated.day, dated.day_kind) == (date(2024, 6, 26), "table")
    # A seat won beside a mayor's ends on the vote day; none is taken over then.
    vote_day = Event(one, "ended", date(2024, 4, 7), "effective", None, "pdf")
    assert merge([vote_day])[0].day == date(2024, 4, 7)
    (loser,) = [c for c in POOL._by_key[("14", "jaw")]]
    took_over = replace(vote_day, candidacy=loser, role="took_over")
    assert merge([took_over])[0].day is None
    # A term runs to its last day, past the vote for the next one.
    for year, day, dated in (
        (2018, date(2024, 4, 21), True),
        (2018, date(2024, 4, 30), True),
        (2018, date(2024, 5, 1), False),
        (2014, date(2018, 11, 16), True),
    ):
        earlier = replace(vote_day, candidacy=replace(one, election_year=year), day=day)
        assert merge([earlier])[0].day == (day if dated else None)


def test_a_change_goes_to_the_side_pkw_says_it_can_be():
    (winner,) = [c for c in POOL._by_key[("14", "kra")]]
    (loser,) = [c for c in POOL._by_key[("14", "jaw")]]
    left = Event(winner, "ended", date(2024, 6, 26), "decided", None, "expiry")
    filled = Event(winner, "took_over", date(2024, 7, 8), "decided", None, "filling")
    # The decision filling the seat names who left it: they took nothing over.
    assert [(c.role, c.day) for c in merge([left, filled])] == [
        ("ended", date(2024, 6, 26))
    ]
    assert merge([filled]) == []

    came_in = replace(filled, candidacy=loser)
    cited = replace(left, candidacy=loser, day_kind="cited")
    # And whoever came in did not leave before they did, or on that day.
    for day in (date(2024, 6, 26), date(2024, 7, 8)):
        assert [c.role for c in merge([came_in, replace(cited, day=day)])] == [
            "took_over"
        ]
    # They may leave later.
    gave_up = replace(cited, day=date(2025, 3, 31), day_kind="effective")
    assert [c.role for c in merge([came_in, gave_up])] == ["took_over", "ended"]


def test_merge_keeps_the_most_precise_day_and_any_reason():
    (one,) = [c for c in POOL._by_key[("14", "kra")]]
    events = [
        Event(one, "ended", date(2024, 6, 26), "table", "wybór na posła", "page"),
        Event(one, "ended", date(2024, 6, 25), "effective", None, "pdf"),
        Event(one, "ended", None, "listed", None, "list"),
    ]
    (change,) = merge(events)
    assert (change.day, change.day_kind, change.reason) == (
        date(2024, 6, 25),
        "effective",
        "wybór na posła",
    )
    assert change.sources == ("list", "page", "pdf")
    # The one that names the office, before the most precise.
    (change,) = merge([events[0], replace(events[1], reason=OTHER_OFFICE)])
    assert (change.day_kind, change.reason) == ("effective", "wybór na posła")
