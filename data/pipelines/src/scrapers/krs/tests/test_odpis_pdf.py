"""That the odpis parser still reads the shapes the register actually uses.

The fixture below is assembled from real documents (KRS 0000006301 and
0000002414), with each of the traps that cost a wrong answer while this was
being written kept in deliberately:

* the board and the supervisory board spell their person fields differently;
* the supervisory board has no funkcja field at all;
* a page footer splits over two lines and interrupts a person mid-block;
* one label carries several versions of its value;
* ``Prokurenci`` and ``Dane jedynego akcjonariusza`` hold their people with no
  ``Podrubryka`` around them;
* a rodzaj prokury names *another* person by PESEL, inside its free text;
* the rubryka separator is a soft hyphen.

Every PESEL here is synthetic -- constructed to pass its own check digit so the
decode path runs, and belonging to nobody.
"""

import re

import pytest

from scrapers.krs.odpis_pdf import (
    RegisterEntry,
    entry_dates,
    parse_entries,
    parse_people,
    role_of,
    stated_on,
    unread_person_rubryki,
)
from util import pesel as pesel_util


def pesel(first_ten: str) -> str:
    weights = (1, 3, 7, 9, 1, 3, 7, 9, 1, 3)
    total = sum(int(d) * w for d, w in zip(first_ten, weights))
    return first_ten + str((10 - total % 10) % 10)


#: 1953-08-10, male; 1948-05-16, female; 1970-02-08, male; 1965-03-04, female.
BOARD_FORMER = pesel("5308101231")
BOARD_CURRENT = pesel("7002082345")
SUPERVISOR = pesel("4805162340")
PROXY = pesel("6503042341")
#: 1988-06-22, female -- a third board member, so person 2's funkcja really
#: is followed by an L.p. counter the way a stowarzyszenie's zarzad is.
THIRD = pesel("8806224566")
SHAREHOLDER_REGON = "000524832"

ODPIS = f"""
Dział 1
Rubryka 1 ­ Dane podmiotu
Numer i nazwa pola
Nr wpisu
Zawartość
wprow
.
wykr.
1.Oznaczenie formy prawnej
1
-
SPÓŁKA AKCYJNA
2.Numer REGON/NIP
2
-
REGON: 000524832, NIP: 6791862817
3.Firma, pod którą spółka działa
1
-
TESTOWY HOLDING SPÓŁKA AKCYJNA
Rubryka 7 ­ Dane jedynego akcjonariusza
L.p.
Numer i nazwa pola
Nr wpisu
Zawartość
1
1.Nazwisko / Nazwa lub Firma
1
-
GMINA MIEJSKA TESTOWA
2.Imiona
-
-
3.Numer PESEL/REGON lub data
urodzenia
1
-
------, {SHAREHOLDER_REGON}
4.Czy akcjonariusz posiada
całość akcji spółki?
1
-
TAK
Dział 2
Rubryka 1 ­ Organ uprawniony do reprezentacji podmiotu
L.p.
Numer i nazwa pola
Nr wpisu
Zawartość
wprow
.
wykr.
1
1.Nazwa organu uprawnionego do
reprezentowania podmiotu
1
-
ZARZĄD
2.Sposób reprezentacji podmiotu
1
3
SAMODZIELNIE - ZARZĄD JEDNOOSOBOWY
3
-
DWAJ CZŁONKOWIE ZARZĄDU DZIAŁAJĄCY ŁĄCZNIE
Podrubryka 1
Dane osób wchodzących w skład organu
L.p.
Numer i nazwa pola
Nr wpisu
Zawartość
wprow
.
wykr.
1
1.Nazwisko / Nazwa lub Firma
1
20
KOWALSKI
2.Imiona
1
20
TADEUSZ WAWRZYNIEC
3.Numer PESEL/REGON lub data
urodzenia
1
20
{BOARD_FORMER}, ------
4.Numer KRS
-
-
*****
5.Funkcja w organie
reprezentującym
1
12
WICEPREZES ZARZĄDU
12
20
PREZES ZARZĄDU
6.Czy osoba wchodząca w skład
zarządu została zawieszona w
czynnościach?
1
20
NIE
2
1.Nazwisko / Nazwa lub Firma
20
-
NOWAK
Strona 43 z
60

2.Imiona
20
-
GRZEGORZ PIOTR
3.Numer PESEL/REGON lub data
urodzenia
20
-
{BOARD_CURRENT}, ------
5.Funkcja w organie
reprezentującym
20
-
PREZES ZARZĄDU
3
1.Nazwisko / Nazwa lub Firma
20
-
LEWANDOWSKA
2.Imiona
20
-
EWA
3.Numer PESEL/REGON lub data
urodzenia
20
-
{THIRD}, ------
5.Funkcja w organie
reprezentującym
20
-
CZŁONEK ZARZĄDU
Rubryka 2 ­ Organ nadzoru
L.p.
Numer i nazwa pola
Nr wpisu
Zawartość
wprow
.
wykr.
1
1.Nazwa organu
1
-
RADA SPOŁECZNA
Podrubryka 1
Dane osób wchodzących w skład organu
L.p.
Numer i nazwa pola
Nr wpisu
Zawartość
wprow
.
wykr.
1
1.Nazwisko
1
-
WIŚNIEWSKA
2.Imiona
1
-
HALINA
3.Numer PESEL lub data urodzenia
1
-
{SUPERVISOR}, ------
Rubryka 3 ­ Prokurenci
L.p.
Numer i nazwa pola
Nr wpisu
Zawartość
1
1.Nazwisko
1
-
ZIELIŃSKA
2.Imiona
1
-
ANNA MARIA
3.Numer PESEL
1
-
{PROXY}
4.Rodzaj prokury
1
-
PROKURA ODDZIAŁOWA ŁĄCZNA, DO DZIAŁANIA Z PROKURENTEM GRZEGORZ PIOTR NOWAK (PESEL: {BOARD_CURRENT})
Dział 3
Rubryka 1 ­ Przedmiot działalności
1.Przedmiot przeważającej
działalności przedsiębiorcy
1
-
35, 11, Z
"""


@pytest.fixture
def people():
    return parse_people(ODPIS, krs="0000000001")


def find(people, surname):
    return next(person for person in people if person.surname == surname)


def test_finds_everybody_in_every_rubryka(people):
    assert {p.surname for p in people} == {
        "KOWALSKI",
        "NOWAK",
        "LEWANDOWSKA",
        "WIŚNIEWSKA",
        "ZIELIŃSKA",
        "GMINA MIEJSKA TESTOWA",
    }


def test_a_rubryka_without_a_podrubryka_still_yields_its_people(people):
    """Prokurenci and the sole shareholder hold people directly.

    Collecting only inside a Podrubryka is what lost the sole shareholder of
    KRS 0000006301 until the JSON cross-check reported 1 against 0.
    """
    assert find(people, "ZIELIŃSKA").role == "prokurent"
    assert find(people, "GMINA MIEJSKA TESTOWA").role == "jedyny_akcjonariusz"


def test_the_struck_out_column_separates_former_from_sitting(people):
    former, sitting = find(people, "KOWALSKI"), find(people, "NOWAK")
    assert former.entry_added == "1"
    assert former.entry_removed == "20"
    assert not former.current
    assert sitting.entry_added == "20"
    assert sitting.entry_removed is None
    assert sitting.current


def test_the_board_and_the_supervisory_board_are_read_from_different_labels(people):
    board, supervisory = find(people, "NOWAK"), find(people, "WIŚNIEWSKA")
    assert board.role == "reprezentacja"
    assert board.organ_name == "ZARZĄD"
    assert supervisory.role == "nadzor"
    assert supervisory.organ_name == "RADA SPOŁECZNA"
    assert supervisory.given_names == "HALINA"
    assert supervisory.surname == "WIŚNIEWSKA"


def test_a_supervisory_organ_is_classified_and_a_board_is_not(people):
    """`organ_kind` answers "which supervisory organ", so only asking it there.

    A rada społeczna is unpaid by statute where a rada nadzorcza is as a rule
    paid, which is the distinction worth carrying; running the same function
    over "ZARZĄD" returns "inny" and reads as a fact about the company.
    """
    assert find(people, "WIŚNIEWSKA").organ == "rada_spoleczna"
    assert find(people, "NOWAK").organ is None


def test_the_supervisory_board_carries_no_funkcja(people):
    assert find(people, "WIŚNIEWSKA").funkcja is None
    assert find(people, "NOWAK").funkcja == "PREZES ZARZĄDU"


def test_a_multi_version_field_takes_the_version_that_still_stands(people):
    """The funkcja changed from wiceprezes to prezes under one label.

    Concatenating the versions yields "WICEPREZES ZARZĄDU PREZES ZARZĄDU".
    """
    assert find(people, "KOWALSKI").funkcja == "PREZES ZARZĄDU"


def test_a_page_footer_interrupting_a_person_is_not_read_as_data(people):
    """"Strona 43 z" / "60" falls between NOWAK's surname and given names.

    Dropping only the first line leaves the page count as a bare number, which
    is indistinguishable from an entry cell: it landed in the value as
    "MAREK ATRAPEK 60" on a real document.
    """
    sitting = find(people, "NOWAK")
    assert sitting.surname == "NOWAK"
    assert sitting.given_names == "GRZEGORZ PIOTR"
    assert "60" not in sitting.full_name


def test_the_next_persons_lp_counter_is_not_glued_to_the_funkcja(people):
    """A person's last field is followed by the next person's `L.p.` number.

    It is a lone bare number with no second entry cell after it, so the triple
    walk does not stop on it and it lands at the end of the value: "CZŁONEK
    ZARZĄDU 2", "WICEPREZES 4", "SEKRETARZ 5". Those read as plausible
    functions, which is what made it survive a first pass over real documents
    -- 533 of 1,782 people carried one.
    """
    for person in people:
        assert not re.search(r"\s\d+$", person.funkcja or ""), person.funkcja
        assert not re.search(r"\s\d+$", person.surname), person.surname
        assert not re.search(r"\s\d+$", person.given_names), person.given_names

    # NOWAK's funkcja is the last field of their block and is followed
    # directly by "3", LEWANDOWSKA's L.p. counter.
    assert find(people, "NOWAK").funkcja == "PREZES ZARZĄDU"
    assert find(people, "LEWANDOWSKA").funkcja == "CZŁONEK ZARZĄDU"


def test_a_value_that_is_only_a_number_survives(people):
    """`3.Numer PESEL` under Prokurenci is eleven digits and nothing else.

    So the trailing-number strip has to be guarded on the value having
    something else in it, or every prokurent loses their identifier.
    """
    proxy = find(people, "ZIELIŃSKA")
    assert proxy.birth_date == "1965-03-04"
    assert proxy.has_pesel


def test_the_pesel_becomes_a_birth_date_and_sex(people):
    sitting = find(people, "NOWAK")
    assert sitting.birth_date == "1970-02-08"
    assert sitting.sex == "M"
    assert sitting.has_pesel
    assert not sitting.is_company

    supervisory = find(people, "WIŚNIEWSKA")
    assert supervisory.birth_date == "1948-05-16"
    assert supervisory.sex == "F"


def test_a_seat_held_by_a_body_has_a_regon_and_no_birth_date(people):
    shareholder = find(people, "GMINA MIEJSKA TESTOWA")
    assert not shareholder.has_pesel
    assert shareholder.is_company
    assert shareholder.birth_date is None
    assert shareholder.sex is None


def foreign_board(
    identifier: str, given: str = "ZLATINA", surname: str = "NIBYTER ATRALO"
) -> str:
    """A board of one, whose identifier field reads `identifier`."""
    return f"""
Dział 2
Rubryka 1 ­ Organ uprawniony do reprezentacji podmiotu
1
1.Nazwa organu uprawnionego do
reprezentowania podmiotu
1
-
ZARZĄD
Podrubryka 1
Dane osób wchodzących w skład organu
1
1.Nazwisko / Nazwa lub Firma
4
-
{surname}
2.Imiona
4
-
{given}
3.Numer PESEL/REGON lub data
urodzenia
4
-
{identifier}
5.Funkcja w organie
reprezentującym
4
-
PREZES ZARZĄDU
"""


def test_without_a_pesel_the_register_prints_the_birth_date_in_its_place():
    """The label says so: "Numer PESEL lub data urodzenia". A foreign director
    has no PESEL, and the date is all there is to tell two of them apart."""
    [person] = parse_people(foreign_board("------, 05.11.1967"), krs="1", salt="s")
    assert person.birth_date == "1967-11-05"
    assert not person.has_pesel
    assert not person.is_company
    assert person.sex is None
    assert person.pesel_fingerprint is None


def test_the_wrapped_label_left_in_the_value_does_not_hide_the_date():
    [person] = parse_people(foreign_board("------, 05.11.1967 urodzenia"), krs="1")
    assert person.birth_date == "1967-11-05"


@pytest.mark.parametrize("identifier", ["------", "------, 31.02.1967", ""])
def test_neither_a_pesel_nor_a_real_day_is_no_birth_date(identifier):
    [person] = parse_people(foreign_board(identifier), krs="1")
    assert person.birth_date is None
    assert not person.has_pesel


def test_no_pesel_is_ever_carried_on_the_record(people):
    """The decode happens in memory; the number must not survive it."""
    for person in people:
        assert not hasattr(person, "pesel")
        for value in (person.surname, person.given_names, person.funkcja or ""):
            for number in (BOARD_FORMER, BOARD_CURRENT, SUPERVISOR, PROXY):
                assert number not in value


@pytest.mark.parametrize(
    ("surname", "given"),
    [
        ("NIBYTER ATRALO", f"ZLATINA {BOARD_CURRENT}"),
        (f"NIBYTER ATRALO {BOARD_CURRENT}", "ZLATINA"),
    ],
    ids=["given names", "surname"],
)
def test_a_pesel_typed_into_a_name_is_taken_out_of_it(surname, given):
    """KRS 0000060753 printed a board member's given names as "<imię> <PESEL>"
    (2026-11-23). The name loses the number; the identifier still gives the
    record its fingerprint and birth date."""
    board = foreign_board(f"{BOARD_CURRENT}, ------", given=given, surname=surname)
    [person] = parse_people(board, krs="1", salt="s")
    assert person.full_name == "ZLATINA NIBYTER ATRALO"
    assert person.pesel_fingerprint == pesel_util.fingerprint(BOARD_CURRENT, "s")
    assert person.birth_date == "1970-02-08"


def test_a_pesel_written_into_a_free_text_field_is_redacted(people):
    """A prokura that names its co-proxy by number must not carry the number.

    The field belongs to ZIELIŃSKA and the PESEL in it is NOWAK's, so nothing
    about this person's own identifier stops it: it is somebody else's, in
    prose. Nine rows of ORLEN SA's entry are exactly this.
    """
    funkcja = find(people, "ZIELIŃSKA").funkcja or ""
    assert BOARD_CURRENT not in funkcja
    assert "[PESEL]" in funkcja
    assert funkcja.startswith("PROKURA ODDZIAŁOWA ŁĄCZNA")


def test_a_redacted_pesel_becomes_the_fingerprint_that_person_carries():
    """With a key, the cross-reference survives being redacted.

    Substituting the same fingerprint the referenced person's own row holds is
    what keeps "exercise this prokura with X" answerable inside the artifact,
    where a fixed marker would leave it pointing at nobody.
    """
    keyed = parse_people(ODPIS, krs="0000000001", salt="test-salt")
    nowak = find(keyed, "NOWAK")
    funkcja = find(keyed, "ZIELIŃSKA").funkcja or ""
    assert nowak.pesel_fingerprint
    assert nowak.pesel_fingerprint in funkcja
    assert BOARD_CURRENT not in funkcja


def test_the_soft_hyphen_does_not_hide_a_rubryka(people):
    """The register writes "Rubryka 2 ­ Organ nadzoru" with U+00AD."""
    assert "­" in ODPIS  # the fixture really does use it
    assert any(person.role == "nadzor" for person in people)


@pytest.mark.parametrize(
    "title, expected",
    [
        ("Organ uprawniony do reprezentacji podmiotu", "reprezentacja"),
        ("Organ nadzoru", "nadzor"),
        ("Prokurenci", "prokurent"),
        ("Dane jedynego akcjonariusza", "jedyny_akcjonariusz"),
        ("Likwidacja", "likwidator"),
        ("Informacja o postępowaniu upadłościowym", "syndyk"),
        ("Kapitał spółki", None),
        ("Przedmiot działalności", None),
        ("Dane podmiotu", None),
    ],
)
def test_role_of_reads_the_rubryka_title(title, expected):
    assert role_of(title) == expected


def test_a_person_bearing_rubryka_we_do_not_know_is_reported():
    """The guard that `people_parsing.unread_person_paths` provides for JSON.

    A rubryka the register adds later would otherwise cost us everybody in it
    with no error and no count to notice -- which is how this very check found
    "Informacja o postępowaniu upadłościowym" on a real run.
    """
    odpis = """
Dział 6
Rubryka 9 ­ Zupełnie nowa rubryka o czymś
L.p.
Numer i nazwa pola
1
1.Nazwisko
1
-
NIEZNANY
2.Imiona
1
-
KTOŚ
3.Numer PESEL lub data urodzenia
1
-
90010112345, ------
"""
    assert unread_person_rubryki(odpis) == {"Zupełnie nowa rubryka o czymś"}
    # And nothing is silently emitted for it.
    assert parse_people(odpis, krs="0000000002") == []


def test_a_known_rubryka_is_not_reported_as_unread():
    assert unread_person_rubryki(ODPIS) == set()


def test_a_partnership_representation_rubryka_has_a_role():
    """A partnership has no zarząd, so its form titles the rubryka differently.

    `unread_person_rubryki` found it on a real run: the sp. z o.o./SA prefix
    "organ uprawniony do reprezentacji" finds nobody under "Uprawnieni do
    reprezentowania spółki", which for a spółka jawna or komandytowa is the
    only place its controllers are named at all.
    """
    assert role_of("Uprawnieni do reprezentowania spółki") == "reprezentacja"
    assert role_of("Organ uprawniony do reprezentacji podmiotu") == "reprezentacja"


@pytest.mark.parametrize(
    "rubryka, role",
    [
        ("Dane komplementariuszy", "komplementariusz"),
        ("Organ uprawniony do reprezentowania zagranicznego przedsiębiorcy",
         "reprezentacja_pz"),
        ("Osoby reprezentujące zagranicznego przedsiębiorcę w oddziale", "osoba_pz"),
        ("Dane partnerów", "wspolnik_partner"),
    ],
)
def test_the_rubryki_a_wider_population_turned_up(rubryka, role):
    """All four were printed by `unread_person_rubryki` on a real run.

    They only appear once the population reaches partnerships and branches of
    foreign companies: 19 people across 6 of 1,225 stored odpisy, and "Dane
    partnerów" once the crawl reached 3,161. The two foreign ones are
    deliberately different roles -- one is the parent's board abroad, the other
    is who runs the Polish oddział -- and a partner is not a wspolnik.
    """
    assert role_of(rubryka) == role


def test_the_foreign_rubryki_do_not_collide_with_the_domestic_one():
    """`role_of` is a prefix match, and these three all start with "organ"."""
    assert role_of("Organ uprawniony do reprezentacji podmiotu") == "reprezentacja"
    assert role_of("Organ nadzoru") == "nadzor"


#: The head of the same kind of document: the register's list of its entries,
#: as KRS 0000822302's odpis prints it. The court's name wraps onto a second
#: line, an automatic entry names SYSTEM for the court and dashes for the case
#: number, and a page footer falls inside the list.
HEADER = """
Wydruk informacji pobranej w trybie art. 4 ust. 4aa ustawy z dnia 20 sierpnia 1997 r. o Krajowym Rejestrze Sądowym,
posiada moc dokumentu wydawanego przez Centralną Informację, nie wymaga podpisu i pieczęci.
CENTRALNA INFORMACJA KRAJOWEGO REJESTRU SĄDOWEGO
KRAJOWY REJESTR SĄDOWY
Stan na dzień 14.09.2026 godz. 14:30:50
Numer KRS: 0000000001
Informacja odpowiadająca odpisowi pełnemu
Z REJESTRU PRZEDSIĘBIORCÓW
Nr wpisu
1
Data dokonania wpisu
17.02.2001
Opis
REJESTRACJA W KRAJOWYM REJESTRZE SĄDOWYM
Sygnatura akt
WA.XII NS-REJ.KRS/86699/01/614
Oznaczenie sądu
SĄD REJONOWY DLA M. ST. WARSZAWY W WARSZAWIE, XII WYDZIAŁ GOSPODARCZY KRAJOWEGO
REJESTRU SĄDOWEGO
Nr wpisu
2
Data dokonania wpisu
18.12.2003
Opis
ZMIANA DANYCH W REJESTRZE
Sygnatura akt
------
Oznaczenie sądu
SYSTEM
Nr wpisu
3
Data dokonania wpisu
26.09.2005
Opis
ZMIANA DANYCH W REJESTRZE
Sygnatura akt
WA.XII NS-REJ.KRS/50126/05/195
Oznaczenie sądu
SĄD REJONOWY DLA M.ST. WARSZAWY W WARSZAWIE, XII WYDZIAŁ GOSPODARCZY KRAJOWEGO
Strona 1 z
60
REJESTRU SĄDOWEGO
"""


def later_entry(number: int, day: str) -> str:
    """Entries 4 onwards, which differ only in their number and date."""
    return f"""Nr wpisu
{number}
Data dokonania wpisu
{day}
Opis
ZMIANA DANYCH W REJESTRZE
Sygnatura akt
WA.XII NS-REJ.KRS/{number}/10/1
Oznaczenie sądu
SĄD REJONOWY DLA M. ST. WARSZAWY W WARSZAWIE, XII WYDZIAŁ GOSPODARCZY KRAJOWEGO
REJESTRU SĄDOWEGO
"""


#: Entry 12 made KOWALSKI prezes; entry 20 struck him out and seated NOWAK.
WHOLE = (
    HEADER
    + "".join(later_entry(n, f"{n:02d}.03.2010") for n in range(4, 12))
    + later_entry(12, "05.06.2012")
    + "".join(later_entry(n, f"{n:02d}.03.2016") for n in range(13, 20))
    + later_entry(20, "30.04.2021")
    + ODPIS
)


def test_the_entry_list_numbers_and_dates_every_entry():
    entries = parse_entries(WHOLE)
    assert [e.number for e in entries] == [str(n) for n in range(1, 21)]
    assert entries[0] == RegisterEntry(
        number="1",
        date="2001-02-17",
        description="REJESTRACJA W KRAJOWYM REJESTRZE SĄDOWYM",
        case_number="WA.XII NS-REJ.KRS/86699/01/614",
        court="SĄD REJONOWY DLA M. ST. WARSZAWY W WARSZAWIE, XII WYDZIAŁ "
        "GOSPODARCZY KRAJOWEGO REJESTRU SĄDOWEGO",
    )


def test_the_column_headers_further_down_are_not_entries():
    """After Dział 1, "Nr wpisu" heads the wprow./wykr. columns: 20, not more."""
    assert len(parse_entries(WHOLE)) == 20
    assert parse_entries(ODPIS) == ()


def test_an_automatic_entry_has_no_case_number_and_names_the_system():
    second = parse_entries(WHOLE)[1]
    assert second.case_number is None
    assert second.court == "SYSTEM"


def test_a_page_footer_inside_the_list_is_not_read_as_a_value():
    third = parse_entries(WHOLE)[2]
    assert third.date == "2005-09-26"
    assert third.court == (
        "SĄD REJONOWY DLA M.ST. WARSZAWY W WARSZAWIE, XII WYDZIAŁ "
        "GOSPODARCZY KRAJOWEGO REJESTRU SĄDOWEGO"
    )


def test_an_entry_whose_date_does_not_read_is_left_out():
    broken = HEADER.replace("18.12.2003", "18.12.03")
    assert [e.number for e in parse_entries(broken)] == ["1", "3"]


def test_the_document_says_what_day_it_speaks_for():
    assert stated_on(WHOLE) == "2026-09-14"
    assert stated_on(ODPIS) is None


def test_a_seat_is_dated_by_the_entries_that_bracket_it():
    people = parse_people(WHOLE, krs="0000000001")
    former, sitting = find(people, "KOWALSKI"), find(people, "NOWAK")
    assert (former.date_added, former.date_removed) == ("2001-02-17", "2021-04-30")
    assert (sitting.date_added, sitting.date_removed) == ("2021-04-30", None)
    assert entry_dates(WHOLE)["12"] == "2012-06-05"


def test_without_the_entry_list_a_seat_keeps_its_numbers_and_no_dates(people):
    former = find(people, "KOWALSKI")
    assert (former.entry_added, former.entry_removed) == ("1", "20")
    assert (former.date_added, former.date_removed) == (None, None)
