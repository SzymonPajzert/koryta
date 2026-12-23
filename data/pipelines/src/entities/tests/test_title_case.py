"""How a name the register gives in capitals is written on the site."""

from pathlib import Path

import pytest

from entities import company
from entities.company import title_case


@pytest.mark.parametrize(
    "registered, written",
    [
        ("TRAMWAJE WARSZAWSKIE", "Tramwaje Warszawskie"),
        (
            "ZAKŁAD WODOCIĄGÓW I KANALIZACJI W KROŚNIE",
            "Zakład Wodociągów i Kanalizacji w Krośnie",
        ),
        (
            "FUNDACJA NA RZECZ POMOCY DZIECIOM Z SIEDZIBĄ WE WŁOCŁAWKU",
            "Fundacja na rzecz Pomocy Dzieciom z siedzibą we Włocławku",
        ),
        (
            "SZPITAL IM. ŚW. JANA PAWŁA II W NOWYM TARGU",
            "Szpital im. św. Jana Pawła II w Nowym Targu",
        ),
        (
            "SZPITAL IM.PROF.DR HAB. J. NOWAKA NR 2",
            "Szpital im.prof.dr hab. J. Nowaka nr 2",
        ),
        ("DLA DZIECI FUNDACJA", "Dla Dzieci Fundacja"),
        (
            "PRZEDSIĘBIORSTWO PRODUKCYJNO-HANDLOWE",
            "Przedsiębiorstwo Produkcyjno-Handlowe",
        ),
        ("KOWALSKI I S-KA", "Kowalski i S-ka"),
        ("WODOCIĄGI W M.ST. WARSZAWIE", "Wodociągi w m.st. Warszawie"),
        ("ERNST & YOUNG AUDYT", "Ernst & Young Audyt"),
    ],
)
def test_words_are_capitalised_and_the_small_ones_are_not(registered, written):
    assert title_case(registered) == written


@pytest.mark.parametrize(
    "registered, written",
    [
        # No vowel, or in the list.
        ("PKP POLSKIE LINIE KOLEJOWE", "PKP Polskie Linie Kolejowe"),
        ("PGE ENERGIA CIEPŁA", "PGE Energia Ciepła"),
        ("PEC WĄGROWIEC", "PEC Wągrowiec"),
        ("PGNIG TECHNOLOGIE", "PGNiG Technologie"),
        ("LEASING MBANK", "Leasing mBank"),
        # A long word with one inside, and a small word with none after it.
        ("FBSERWIS KAMIEŃSK", "FBSerwis Kamieńsk"),
        ("FUNDUSZ ZALĄŻKOWY KPT", "Fundusz Zalążkowy KPT"),
        ("PROMOTOR DE W LIKWIDACJI", "Promotor DE w likwidacji"),
        ("SZPITAL MIEJSKI - SPZOZ", "Szpital Miejski - SPZOZ"),
        ("G.EN. OPERATOR", "G.EN. Operator"),
    ],
)
def test_an_abbreviation_keeps_its_capitals(registered, written):
    assert title_case(registered) == written


@pytest.mark.parametrize(
    "registered, written",
    [
        # A word like any other elsewhere, a long one, and one the list lacks.
        (
            "SIEĆ BADAWCZA ŁUKASIEWICZ - PORT POLSKI OŚRODEK ROZWOJU TECHNOLOGII",
            "Sieć Badawcza Łukasiewicz - PORT Polski Ośrodek Rozwoju Technologii",
        ),
        (
            "ABSOLWENCI I PRZYJACIELE LICEUM OGÓLNOKSZTAŁCĄCEGO W PILE AIPLOWP",
            "Absolwenci i Przyjaciele Liceum Ogólnokształcącego w Pile AIPLOWP",
        ),
        ("FUNDACJA EDUKACJI I ROZWOJU FEIR", "Fundacja Edukacji i Rozwoju FEIR"),
        # The list's own spelling stays, and so does a small word.
        ("OŚRODEK SPORTU I REKREACJI OSIR", "Ośrodek Sportu i Rekreacji OSiR"),
        ("DOM LUDZI AKTYWNYCH DLA DZIECI", "Dom Ludzi Aktywnych dla Dzieci"),
    ],
)
def test_a_word_the_name_spells_out_is_an_abbreviation(registered, written):
    assert title_case(registered) == written


@pytest.mark.parametrize(
    "registered, written",
    [
        (
            "STOWARZYSZENIE ABSOLWENTÓW I LICEUM OGÓLNOKSZTAŁCĄCEGO",
            "Stowarzyszenie Absolwentów I Liceum Ogólnokształcącego",
        ),
        (
            "TOWARZYSTWO PRZYJACIÓŁ I GIMNAZJUM I LICEUM",
            "Towarzystwo Przyjaciół I Gimnazjum i Liceum",
        ),
        ("SZPITAL IM.ŚW. O PIO W PILE", "Szpital im.św. O Pio w Pile"),
        ("TECH.-INNO.-MED. UKSW", "Tech.-Inno.-Med. UKSW"),
        ("SZKOŁA W ZŁOTEJ K. SANDOMIERZA", "Szkoła w Złotej k. Sandomierza"),
        ("SZKOŁA IM. K. NOWAKA", "Szkoła im. K. Nowaka"),
        # NOT is an abbreviation elsewhere, and SAN is in no list.
        ("CUKROWNIA W NAKLE N/NOT.", "Cukrownia w Nakle n/Not."),
        ("SZKOŁA W RADOMYŚLU N/SANEM", "Szkoła w Radomyślu n/Sanem"),
    ],
)
def test_a_word_is_read_by_what_stands_beside_it(registered, written):
    assert title_case(registered) == written


@pytest.mark.parametrize(
    "registered, written",
    [
        ("PARAFIA P.W. ŚW. JANA", "Parafia p.w. św. Jana"),
        ("PARAFIA P. W. PRZEMIENIENIA", "Parafia p. w. Przemienienia"),
        ("PARAFIA PW. ŚW. JANA", "Parafia pw. św. Jana"),
        ("P.W. KOWALSKI", "P.W. Kowalski"),
        ("BRACTWO IMIENIA Ś. JANA", "Bractwo imienia ś. Jana"),
        ("SZPITAL ŚW. WINCENTEGO A PAULO", "Szpital św. Wincentego a Paulo"),
        (
            "SZPITAL IM. DR NAUK MEDYCZNYCH J. NOWAKA",
            "Szpital im. dr nauk medycznych J. Nowaka",
        ),
        (
            "SZPITAL IM. DR HAB. NAUK MEDYCZNYCH J. NOWAKA",
            "Szpital im. dr hab. nauk medycznych J. Nowaka",
        ),
        ("SZPITAL IM. BITWY 1920R. W PILE", "Szpital im. Bitwy 1920r. w Pile"),
        ("ZWIĄZEK STRAŻY WOJ. ŁÓDZKIEGO", "Związek Straży woj. łódzkiego"),
        (
            "ZWIĄZEK STRAŻY WOJ. KUJAWSKO-POMORSKIEGO",
            "Związek Straży woj. kujawsko-pomorskiego",
        ),
        ("STOLARNIA A.I Z.KOWALSCY", "Stolarnia A.i Z.Kowalscy"),
        ("KOWALSKI.ONLINE", "Kowalski.online"),
        ("ANALIZY ONLINE", "Analizy Online"),
    ],
)
def test_a_small_abbreviation_is_written_small(registered, written):
    assert title_case(registered) == written


@pytest.mark.parametrize(
    "registered, written",
    [
        ("HOTEL JAN III SOBIESKI", "Hotel Jan III Sobieski"),
        ("SZPITAL NR I W BYTOMIU", "Szpital nr I w Bytomiu"),
        ("SOLAR POWER I", "Solar Power I"),
        ("SOLAR POWER I W LIKWIDACJI", "Solar Power I w likwidacji"),
    ],
)
def test_a_roman_numeral_is_no_word(registered, written):
    assert title_case(registered) == written


@pytest.mark.parametrize(
    "registered, written",
    [
        (
            "ZWIĄZEK ZAWODOWY PRACOWNIKÓW HUTY S.A.",
            "Związek Zawodowy Pracowników Huty S.A.",
        ),
        (
            "ZWIĄZEK ZAWODOWY PRACOWNIKÓW HUTY SP. Z O.O. W LIKWIDACJI",
            "Związek Zawodowy Pracowników Huty sp. z o.o. w likwidacji",
        ),
        (
            "ZAKŁAD KOMUNALNY SPÓŁKA Z OGRANICZONĄ ODPOWIEDZIALNOŚCIĄ W PILE",
            "Zakład Komunalny Spółka z ograniczoną odpowiedzialnością w Pile",
        ),
        (
            "ZWIĄZEK ZAWODOWY HUTY SPÓŁKA Z O.O. W PILE",
            "Związek Zawodowy Huty Spółka z o.o. w Pile",
        ),
        (
            "HUTA SZKŁA W UPADŁOŚCI LIKWIDACYJNEJ",
            "Huta Szkła w upadłości likwidacyjnej",
        ),
        (
            "HUTA SZKŁA W UPADŁOŚCI OBEJMUJĄCEJ LIKWIDACJĘ MAJĄTKU",
            "Huta Szkła w upadłości obejmującej likwidację majątku",
        ),
        ("HUTA SZKŁA W PRYWATYZACJI", "Huta Szkła w prywatyzacji"),
        ("BIURO LIKWIDACJI SZKÓD", "Biuro Likwidacji Szkód"),
    ],
)
def test_legal_forms_and_statuses_are_written_as_people_write_them(registered, written):
    assert title_case(registered) == written


@pytest.mark.parametrize(
    "form",
    [
        "Spółka z ograniczoną odpwiedzialnością",
        "Spółka z ograniczoną odpowiedzialności w Pile",
        "Spółka z oograniczoną odpowiedzialnością",
        "Spółka zograniczoną odpowiedzialnością",
        "Spółka z ograniczona odpowiedzialnością",
        "Spółka Akcyjna w likiwidacji",
        "Spółka Akcyjna w likwidaci",
        "Spółka Akcyjna w upałości likwidacyjnej",
        "Spółka Akcyjna upadłości likwidacyjnej",
    ],
)
def test_a_form_the_register_mistyped_is_small_too(form):
    assert title_case(f"HUTA SZKŁA {form.upper()}") == f"Huta Szkła {form}"


@pytest.mark.parametrize(
    "krs, registered, written",
    [
        ("0000187742", "ECO KUTNO", "ECO Kutno"),
        ("0000977801", "ECO SOPOT", "Eco Sopot"),
        ("0000258897", "FUNDACJA NA SZCZYCIE", "Fundacja Na Szczycie"),
        (None, "FUNDACJA NA RZECZ DZIECI", "Fundacja na rzecz Dzieci"),
        (
            "0000027669",
            "ZAKŁAD ROBÓT KOMUNIKACYJNYCH - DOM W POZNANIU",
            "Zakład Robót Komunikacyjnych - DOM w Poznaniu",
        ),
        ("0000118855", "KORPORACJA BUDOWLANA DOM", "Korporacja Budowlana Dom"),
    ],
)
def test_a_company_can_write_a_word_its_own_way(krs, registered, written):
    assert title_case(registered, krs) == written


@pytest.mark.parametrize(
    "registered, written",
    [
        (
            'PRZEDSIĘBIORSTWO KOMUNALNE "SANIKOM"',
            'Przedsiębiorstwo Komunalne "SANIKOM"',
        ),
        ("KLUB SPORTOWY ,,STAL'' RZESZÓW", "Klub Sportowy ,,STAL'' Rzeszów"),
        ("FUNDACJA „ZIELONE WZGÓRZA” W PILE", "Fundacja „ZIELONE WZGÓRZA” w Pile"),
    ],
)
def test_a_name_in_quotes_stays_as_it_is(registered, written):
    assert title_case(registered) == written


@pytest.mark.parametrize(
    "name",
    [
        # GIPSU is in no list, and could be somebody's abbreviation.
        "KOPALNIA GIPSU LESZCZE",
        "ELZAT",
        # A quote without its pair, an apostrophe, a letter by a slash, an address.
        'STOWARZYSZENIE "NASZ DOM',
        "FUNDACJA IM. JOE'GO SMITHA",
        "ZAKŁAD OPIEKI ZDROWOTNEJ Z/S W PILE",
        "SKLEP.PL",
        # An abbreviation the list does not have.
        "SZPITAL IM. GMR. NOWAKA",
        "PL.2012+",
    ],
)
def test_a_name_with_anything_unsure_stays_in_capitals(name):
    assert title_case(name) == name


@pytest.mark.parametrize(
    "name", ["Stawy Milickie", "Huta SZCZECIN", "TRAMWAJE WARSZAWSKIE (Warszawa)", ""]
)
def test_a_name_with_a_case_of_its_own_is_left_alone(name):
    assert title_case(name) == name


def test_writing_a_name_twice_changes_nothing():
    once = title_case("SZPITAL IM. ŚW. JANA W PILE")
    assert title_case(once) == once


def test_the_word_list_writes_each_word_one_way():
    text = Path(company.__file__).with_name("company_words.txt").read_text("utf-8")
    lines = [line for line in text.splitlines() if line[0] != "#"]
    words = [w for line in lines if not line[-1].isdigit() for w in line.split()]
    assert sorted({w.upper() for w in words}) == sorted(w.upper() for w in words)
