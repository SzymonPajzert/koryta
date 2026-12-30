from datetime import date

import pytest

from scrapers.kbw.decisions import (
    BROKE_A_BAN,
    GRAVE,
    NO_DECLARATION,
    NO_OATH,
    NOT_ELIGIBLE,
    RECALLED,
    names_apart,
    read_decision,
    reason_of,
    role_at,
    states_changes,
)
from scrapers.kbw.text import fold

# Kielce, 2024: the template every komisarz has used since the 2024 election.
RESIGNED = """POSTANOWIENIE NR 402/2024
KOMISARZA WYBORCZEGO W KIELCACH II
z dnia 8 listopada 2024 r.
w sprawie stwierdzenia wygaśnięcia mandatu radnego Rady Miejskiej w Busku-Zdroju
w okręgu wyborczym nr 2
§ 1. Stwierdza się wygaśnięcie z dniem 31 października 2024 r. mandatu radnego
wybranego do Rady Miejskiej w Busku-Zdroju w okręgu wyborczym nr 2 z listy nr 5 -
KKW KOALICJA OBYWATELSKA, z powodu pisemnego zrzeczenia się mandatu. Radnym, którego
mandat wygasł był Paweł Jarosław ŚWIERSZCZ.
§ 2. Postanowienie przekazuje się Zainteresowanemu, Wojewodzie Świętokrzyskiemu."""

FILLED = """POSTANOWIENIE NR 410/2024 KOMISARZA WYBORCZEGO W KIELCACH II
z dnia 11 grudnia 2024 r. w sprawie obsadzenia mandatu radnego
Rady Miejskiej w Busku-Zdroju w okręgu wyborczym nr 2
§ 1. Postanawia się o wstąpieniu na wakujący mandat w okręgu wyborczym nr 2, właściwym
dla wyboru Rady Miejskiej w Busku-Zdroju; mandat obejmuje Pan Robert Tomasz KLONEK -
kandydat z listy nr 5 - KKW KOALICJA OBYWATELSKA, który w wyborach przeprowadzonych
w dniu 7 kwietnia 2024 r. uzyskał kolejno największą liczbę głosów, a nie utracił
prawa wybieralności oraz nie zrzekł się pierwszeństwa do objęcia mandatu."""

# Warsaw, 2021: one decision naming who left, by the decision that said so.
REPLACED = """POSTANOWIENIE NR 22/2021 KOMISARZA WYBORCZEGO W WARSZAWIE I
z dnia 16 marca 2021 r. w sprawie obsadzenia mandatu radnego Sejmiku Województwa
Mazowieckiego § 1 W związku z wygaśnięciem mandatu radnego Tomasza Władysława Jesiotra
w okręgu wyborczym nr 3, stwierdzonym Postanowieniem Nr 9/2021 Komisarza Wyborczego
w Warszawie I z dnia 9 lutego 2021 r. stwierdza się, że na jego miejsce wstępuje Ewa
Elżbieta Zawilska, kandydatka z tej samej listy nr 10"""

# Łódź, 2018: a heading that names every council, and a clause far below it.
VOTE_DAY_2018 = """POSTANOWIENIE NR 1/2018 KOMISARZA WYBORCZEGO W ŁODZI II
z dnia 3 listopada 2018 r. w sprawie stwierdzenia wygaśnięcia mandatu radnego
Rady Powiatu Buskiego wybranego w wyborach do rad gmin, rad powiatów, sejmików
województw i rad dzielnic m.st. Warszawy oraz w wyborach wójtów, burmistrzów i
prezydentów miast zarządzonych na dzień 21 października 2018 r.
Na podstawie art. 383 § 1 pkt 6, § 2a i § 4a ustawy z dnia 5 stycznia 2011 r. - Kodeks
wyborczy (Dz. U. z 2018 r. poz. 754, 1000 i 1349), Komisarz Wyborczy w Łodzi II
postanawia, co następuje:
§ 1. Stwierdza się wygaśnięcie z dniem 31 października 2018 r. mandatu radnego Rady
Powiatu Buskiego - Pana Jana Mariana Kormorana wybranego w okręgu wyborczym Nr 4
z listy Nr 14 - Komitet Wyborczy Wyborców Koalicja Dla Zdroju Adama Szuwarka,
wskutek wyboru na Prezydenta Miasta."""

BY_ELECTION = """OBWIESZCZENIE Komisarza Wyborczego w Kielcach z dnia 22 czerwca 2020 r.
o wynikach wyborów uzupełniających do Rady Miejskiej w Busku-Zdroju,
przeprowadzonych w dniu 21 czerwca 2020 r.
§ 2. Wyniki wyborów w okręgu wyborczym nr 11: Radnym został wybrany SZUWAREK Adam
z listy nr 1 KWW ADAMA SZUWARKA, w miejsce radnego, którego mandat wygasł."""

LETTER = """Busko-Zdrój, 08.01.2016 r. Jan Grążel
Pan Adam Szuwarek Przewodniczący Rady Powiatu Buskiego
Oświadczenie. Ja niżej podpisany oświadczam, że z dniem 08.01.2016 roku składam
rezygnację z mandatu radnego Rady Powiatu Buskiego z przyczyn zawodowych."""

# Bielsko-Biała keeps papers of the councils elected in 2002 beside those of 2014.
OLD_LAW = """OBWIESZCZENIE KOMISARZA WYBORCZEGO W BIELSKU-BIAŁEJ
z dnia 8 listopada 2005 r. w sprawie zmian w składzie Rady Miejskiej w Busku-Zdroju
Na podstawie art. 182 ustawy z dnia 16 lipca 1998 r. Ordynacja wyborcza do rad gmin,
rad powiatów i sejmików województw podaje się do publicznej wiadomości: stwierdzono
wygaśnięcie mandatu radnego Adama Szuwarka wybranego w okręgu wyborczym nr 2"""

JUDGEMENT = """Sygn. akt II SA/Ke 1/22 WYROK W IMIENIU RZECZYPOSPOLITEJ POLSKIEJ
Dnia 27 września 2022 r. Wojewódzki Sąd Administracyjny w Kielcach po rozpoznaniu
sprawy ze skargi Adama Szuwarka na uchwałę Rady Miejskiej w Busku-Zdroju z dnia
2 marca 2022 r. w przedmiocie wygaśnięcia mandatu radnego oddala skargę"""

NOT_HELD = """OBWIESZCZENIE KOMISARZA WYBORCZEGO W KIELCACH
z dnia 25 października 2017 r. w sprawie nieprzeprowadzania wyborów uzupełniających do
Rady Miejskiej w Busku-Zdroju w związku z wygaśnięciem mandatu radnego Adama Szuwarka"""

OLD_VOTE = """Sygn. akt I Ns 1/10 POSTANOWIENIE Dnia 21 grudnia 2010 r. Sąd Okręgowy
w Kielcach orzeka o nieważności wyboru radnego Adama Szuwarka do Rady Miejskiej
w Busku-Zdroju w wyborach w dniu 21.11.2010 r. i stwierdza wygaśnięcie mandatu"""

# A court ended the mandate, and the paper came four months later.
NOTICE = """OBWIESZCZENIE KOMISARZA WYBORCZEGO W KIELCACH III z dnia 15 kwietnia 2026 r.
o wygaśnięciu mandatu radnego Rady Miejskiej w Busku-Zdroju
§ 1. W związku z uprawomocnieniem się w dniu 8 grudnia 2025 r. wyroku Sądu Rejonowego
wygasł mandat radnego w okręgu wyborczym nr 3. Radnym, którego mandat wygasł był Adam
SZUWAREK."""


def test_an_end_with_its_own_day_and_reason():
    decision = read_decision(RESIGNED)
    assert decision.ended and not decision.took_over
    assert decision.decided == date(2024, 11, 8)
    assert decision.effective == date(2024, 10, 31)
    assert decision.reason == "zrzeczenie się mandatu"
    assert decision.districts == (2,)
    assert decision.lists == (5,)
    assert decision.about == "council"
    assert decision.council == {"Rada gminy", "Rada miasta"}


def test_an_end_at_the_close_of_a_day():
    text = RESIGNED.replace("z dniem 31", "z upływem dnia 31")
    assert read_decision(text).effective == date(2024, 10, 31)


def test_a_notice_gives_the_day_a_judgement_ended_the_mandate():
    decision = read_decision(NOTICE)
    assert decision.decided == date(2026, 4, 15)
    assert decision.effective == date(2025, 12, 8)
    # Which it does not give a reason for: the judgement is all it cites.
    assert decision.reason is None
    # Other notices put it before the mandate.
    text = "z dnia 9 maja 2019 r. … wyroku, w dniu 18 grudnia 2018 r. wygasł mandat"
    assert read_decision(text).effective == date(2018, 12, 18)


def test_a_seat_filled_from_the_list():
    decision = read_decision(FILLED)
    assert decision.took_over
    assert decision.decided == date(2024, 12, 11)
    assert decision.term == 2024
    # „nie utracił prawa wybieralności” and „nie zrzekł się pierwszeństwa”
    # name no reason: nothing ended here.
    assert decision.reason is None


def test_a_filling_cites_the_day_the_seat_was_stated_empty():
    decision = read_decision(REPLACED)
    assert decision.ended and decision.took_over
    assert decision.decided == date(2021, 3, 16)
    assert decision.expiry_decided == date(2021, 2, 9)


def test_a_heading_that_lists_every_council():
    decision = read_decision(VOTE_DAY_2018)
    assert decision.term == 2018
    # The council is the one in the singular, the reason the clause's.
    assert decision.council == {"Rada powiatu"}
    assert decision.reason == "wybór na prezydenta miasta"


@pytest.mark.parametrize(
    ("words", "term"),
    [
        ("wybranego w wyborach zarządzonych na dzień 21 października 2018 r.", 2018),
        ("w kadencji upływającej w dniu 30 kwietnia 2024 r.", 2018),
        ("radnego kadencji 2018-2024", 2018),
        ("radnego Rady Gminy kadencji 2014 - 2018", 2014),
        ("w wyborach przeprowadzonych w dniu 7 kwietnia 2024 r.", 2024),
        ("radnego w okręgu wyborczym nr 2", None),
    ],
)
def test_the_term_a_decision_names(words, term):
    text = f"Stwierdza się wygaśnięcie z dniem 23 kwietnia 2024 r. mandatu {words}"
    assert read_decision(text).term == term


def test_a_scan_that_joins_and_breaks_its_words():
    decision = read_decision(
        "Stwierdza sie wygasniecie mandaturadnego Rady Mi asta Busko-Zdroj"
    )
    assert decision.about == "council"
    assert decision.council == {"Rada gminy", "Rada miasta"}


def test_which_papers_state_changes():
    for text in (RESIGNED, FILLED, REPLACED, VOTE_DAY_2018):
        assert states_changes(text)
    for text in (BY_ELECTION, LETTER, JUDGEMENT, OLD_LAW, NOT_HELD):
        assert not states_changes(text)
    assert not states_changes(BY_ELECTION.replace("uzupełniających", "uzupeiniajacych"))


def test_who_stands_on_which_side():
    folded = fold(REPLACED)
    assert role_at(folded, folded.index("tomasza")) == "ended"
    assert role_at(folded, folded.index("ewa elzbieta")) == "took_over"
    filled = fold(FILLED)
    assert role_at(filled, filled.index("robert")) == "took_over"
    # Who came in is a candidate, named after the predecessor or not.
    for text in (
        "w miejsce Pana Jana Kormorana Pani Anny Marii Grążel, kandydatki",
        "na miejsce Jana Kormorana kandydatki z tej samej listy Anny Marii Grążel",
    ):
        both = fold(text)
        assert role_at(both, both.index("jana")) == "ended"
        assert role_at(both, both.index("anny")) == "took_over"


def test_who_came_in_after_the_votes_they_had():
    # Krosno's: the name closes the sentence, far from „o wstąpieniu”.
    folded = fold(
        "o wstąpieniu w miejsce radnego, któremu wygaszono mandat, który w wyborach "
        "uzyskał kolejno największą liczbę głosów i nie zrzekł się pierwszeństwa do "
        "obsadzenia mandatu, Roberta Klonka - Rada Miejska"
    )
    assert role_at(folded, folded.index("roberta")) == "took_over"


def test_the_words_a_scan_joined_round_a_name():
    for joined, apart in (
        ("mandat wygasł jestJanKLONEK.", "mandat wygasł jest Jan KLONEK."),
        ("mandatu radnegoAdama Szuwarka", "mandatu radnego Adama Szuwarka"),
        ("mandat obejmujePani AnnaGRĄŻEL", "mandat obejmuje Pani Anna GRĄŻEL"),
        # A line's end, not a dash.
        ("wstę- puje Ro- bert Klonek- kandydat", "wstępuje Robert Klonek- kandydat"),
    ):
        assert names_apart(joined) == apart
    # A small letter OCR read inside capitals, and a signature, stay as they are.
    for text in (
        "wygasł jest Jan KLONEwICZ",
        "mandatu radnego Panasiuka Jana",
        "KomisarzWyborczy JanKLONEK",
    ):
        assert names_apart(text) == text


def test_a_candidate_who_let_the_seat_pass_takes_nothing():
    folded = fold(
        "mandat obejmuje Pani Agnieszka JASKÓLSKA - kandydatka z listy nr 15, która "
        "w związku ze zrzeczeniem się pierwszeństwa do obsadzenia mandatu przez "
        "Pana Adama Jerzego Modrzyńskiego, w wyborach uzyskała kolejno"
    )
    assert role_at(folded, folded.index("agnieszka")) == "took_over"
    assert role_at(folded, folded.index("adama")) == "waived"


def test_reasons():
    for words in ("na posła na Sejm", "na posta na Sejm", "na Sejm"):
        assert reason_of(f"z powodu wyboru {words}") == "wybór na posła"
    assert reason_of("z powodu objęcia mandatu posła") == "objęcie mandatu posła"
    assert reason_of("wskutek śmierci") == "śmierć"
    for words in (
        "w związku z wyborem na Burmistrza Miasta Jawor",
        "z powodu wyboru na stanowisko Burmistrza",
        "wskutek wyborunaburmistrza",
    ):
        assert reason_of(words) == "wybór na burmistrza"
    # The act's word beside the decision's own.
    assert reason_of("wybór na wójta (art. 383), wyboru na Prezydenta Radomia") == (
        "wybór na prezydenta miasta"
    )
    # One cell of Warsaw's table for all three offices.
    assert reason_of("wybór na wójta /burmistrza / prezydenta miasta") == (
        "wybór na inny urząd"
    )
    assert (
        reason_of("wyrok sądu o nieważności wyboru") == "unieważnienie wyboru przez sąd"
    )
    assert reason_of("art. 383 § 1 pkt 6") == "wybór na inny urząd"
    assert reason_of("art. 383 § 2a w związku z § 1 pkt 4") == "zrzeczenie się mandatu"
    # A „§” lost, or read as a letter.
    for basis in ("art. 3831 pkt 4", "art.383 s 1 pkt4"):
        assert reason_of(basis) == "zrzeczenie się mandatu"
    # Another article's points, and the next on the list who let the seat pass.
    for words in (
        "uchwała Rady Dzielnicy",
        "art. 27 pkt 2 Kodeksu wyborczego",
        "zrzeczenie się pierwszeństwa do objęcia mandatu",
    ):
        assert reason_of(words) is None


@pytest.mark.parametrize(
    ("words", "reason"),
    [
        ("z powodu utraty prawa wybieralności", NOT_ELIGIBLE),
        ("Przyczyną wygaśnięcia jest utrata prawa wybieralności", NOT_ELIGIBLE),
        # A scan that joined its words, and one that lost a word.
        ("SzuwarkaZpowoduutratyprawawybieralnosci.", NOT_ELIGIBLE),
        ("Z powodu utratywybieralnosci", NOT_ELIGIBLE),
        ("z powodu naruszenia ustawowego zakazu łączenia mandatu", BROKE_A_BAN),
        ("naruszenia przez niego zakazu prowadzenia działalności", BROKE_A_BAN),
        ("z powodu niezłożenia oświadczenia majątkowego", NO_DECLARATION),
        (
            "Zpowoduniezlozeniawustawowym terminie oswiadczenia o swoim stanie "
            "majatkowym",
            NO_DECLARATION,
        ),
        ("z powodu odmowy złożenia ślubowania", NO_OATH),
        ("odwołanie przed upływem kadencji w drodze referendum", RECALLED),
    ],
)
def test_a_reason_against_somebody_the_paper_states(words, reason):
    assert reason in GRAVE
    assert reason_of(words) == reason


@pytest.mark.parametrize(
    "words",
    [
        # The point of the act alone.
        "art. 383 § 1 pkt 2",
        "art. 383 § 1 pkt 3",
        "art. 383 § 1 pkt 5",
        "art. 383 § 1 pkt 7",
        # A judgement, which does not say what of.
        "w związku z uprawomocnieniem się wyroku Sądu Rejonowego wygasł mandat",
        # One of the act's two cases, and the other.
        "utrata prawa wybieralności lub nieposiadanie go w dniu wyborów",
        "z powodu nieposiadania prawa wybieralności w dniu wyborów",
        # What the councillor became, or does.
        "w związku z ustawowym zakazem łączenia mandatu, tj. funkcji wiceburmistrza",
        "w związku z pełnieniem obowiązków dyrektora szpitala, art. 383 § 1 pkt 5",
        "prowadzi działalność gospodarczą z wykorzystaniem mienia powiatu",
        "od dnia złożenia ślubowania",
        "Wybory i referenda",
    ],
)
def test_a_reason_against_somebody_is_not_concluded(words):
    assert reason_of(words) is None


@pytest.mark.parametrize(
    "act",
    [
        "Stwierdza się wygaśnięcie mandatu radnej Anny Grążel.",
        # Whose clause is not found, so that the reasoning's is read for it.
        "Stwierdza się z dniem 10 marca 2025 r. wygaśnięcie mandatu radnej Grążel.",
    ],
)
def test_the_law_a_reasoning_recites_is_no_reason(act):
    text = f"""UCHWAŁA NR 1/2 RADY POWIATU SOSNOWEGO z dnia 13 marca 2025 r.
Na podstawie art. 383 § 1 pkt 5 ustawy z dnia 5 stycznia 2011 r. Kodeks wyborczy
§ 1. {act} Uzasadnienie W myśl art. 383 rada stwierdza wygaśnięcie mandatu
w przypadku naruszenia ustawowego zakazu łączenia mandatu radnego z wykonywaniem
określonych funkcji."""
    decision = read_decision(text)
    assert decision.ended and decision.decided == date(2025, 3, 13)
    assert decision.reason is None


def test_the_reasoning_still_tells_what_speaks_against_nobody():
    assert reason_of("Uzasadnienie Radny złożył zrzeczenie się mandatu") == (
        "zrzeczenie się mandatu"
    )
