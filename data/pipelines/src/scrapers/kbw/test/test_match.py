import pytest

from scrapers.kbw.match import _mentions
from scrapers.kbw.text import fold


@pytest.mark.parametrize(
    ("name", "text"),
    [
        ("Busko-Zdrój", "Rady Miejskiej w Busku-Zdroju"),
        ("Toruń", "Rady Miasta w Toruniu"),
        ("Góra", "Rady Miejskiej w Górze"),
        ("Łęka Opatowska", "Rady Gminy w Łęce Opatowskiej"),
        ("Żmigród", "Rady Miejskiej w Żmigrodzie"),
        ("Bardo", "Rady Miejskiej w Bardzie"),
        ("Nowe Miasto", "Rady Miejskiej w Nowym Mieście"),
        # TERC tells some gminas apart in brackets.
        ("Dobra (Szczecińska)", "Rady Gminy Dobra"),
    ],
)
def test_a_place_in_the_case_a_council_has_it(name, text):
    assert _mentions(fold(text).split(), name)


@pytest.mark.parametrize(
    ("name", "text"),
    [
        ("Góra", "Rady Miejskiej w Górznie"),
        ("Nowe Miasto", "Rady Miasta w Toruniu"),
        ("Bardo", "Rady Miejskiej w Barcinie"),
    ],
)
def test_another_place(name, text):
    assert not _mentions(fold(text).split(), name)
