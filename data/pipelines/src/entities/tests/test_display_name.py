"""What a company is called, when its name is not its own."""

import pytest

from entities.company import display_name, town_case


def test_the_town_tells_two_companies_of_the_same_name_apart():
    """Three separate registrations are all called 'Zakład Utylizacji Odpadów'."""
    assert (
        display_name("ZAKŁAD UTYLIZACJI ODPADÓW", "Gilwa Mała")
        == "Zakład Utylizacji Odpadów (Gilwa Mała)"
    )


def test_a_name_that_already_says_where_it_is_is_left_alone():
    assert (
        display_name("MIEJSKI ZAKŁAD KOMUNIKACJI W OLSZTYNIE", "Olsztyn")
        == "Miejski Zakład Komunikacji w Olsztynie"
    )


def test_the_town_is_matched_whatever_the_case():
    assert display_name("Wodociągi Kaliskie", "KALISZ") == "Wodociągi Kaliskie (KALISZ)"
    assert display_name("WODOCIĄGI KALISZ", "Kalisz") == "Wodociągi Kalisz"


def test_a_name_with_a_last_bracket_of_its_own_stays_in_capitals():
    """The site would read "(W Skrócie: GIWK sp. z o.o.)" as its town."""
    name = "GDAŃSKA INFRASTRUKTURA WODOCIĄGOWA (W SKRÓCIE: GIWK SP. Z O.O.)"

    assert display_name(name, "Gdańsk") == name
    assert display_name(name, None) == name


def test_a_town_after_the_bracket_puts_the_name_in_case():
    assert (
        display_name("STOWARZYSZENIE TRADYCJA I NOWOCZESNOŚĆ (TIN)", "Celiny")
        == "Stowarzyszenie Tradycja i Nowoczesność (TIN) (Celiny)"
    )


@pytest.mark.parametrize("city", [None, ""])
def test_a_company_with_no_recorded_town_keeps_its_name(city):
    assert display_name("ZAKŁAD UTYLIZACJI ODPADÓW", city) == (
        "Zakład Utylizacji Odpadów"
    )


@pytest.mark.parametrize(
    "registered, written",
    [
        ("NOWY SĄCZ", "Nowy Sącz"),
        ("kostrzyn nad odrą", "Kostrzyn nad Odrą"),
        ("BRZEZIE KOŁO SULECHOWA", "Brzezie koło Sulechowa"),
        ("KOŁO", "Koło"),
        ("ŚWIECIE N/WISŁĄ", "Świecie n/Wisłą"),
        ("JÓZEFÓW K/BŁONIA", "Józefów k/Błonia"),
        ("M. SZCZECIN", "m. Szczecin"),
        ("M.BYTOM", "m.Bytom"),
        ("M.ST. WARSZAWA", "m.st. Warszawa"),
        ("GARDZIENICE II/3", "Gardzienice II/3"),
        ("GÓRA ŚW. ANNY", "Góra Św. Anny"),
    ],
)
def test_a_town_is_written_with_its_small_words_small(registered, written):
    assert town_case(registered) == written


@pytest.mark.parametrize("name", [None, ""])
def test_a_company_with_no_name_gains_nothing(name):
    assert display_name(name, "Kalisz") == name
