"""Which województwo a Senate constituency's candidacies are filed under."""

import collections
import types

import pytest

from scrapers.pkw.elections import ElectionType
from scrapers.pkw.headers import ElectionContext, lookup_teryt
from scrapers.pkw.okregi import voting_district_to_city

#: The powiat code of each seat of a delegatura, as `Teryt.cities_to_teryt` has it.
SEATS = {
    "Białystok": "2061",
    "Bielsko-Biała": "2461",
    "Bydgoszcz": "0461",
    "Chełm": "0662",
    "Chrzanów": "1203",
    "Częstochowa": "2464",
    "Elbląg": "2861",
    "Gdańsk": "2261",
    "Gdynia": "2262",
    "Gliwice": "2466",
    "Kalisz": "3061",
    "Katowice": "2469",
    "Kielce": "2661",
    "Konin": "3062",
    "Koszalin": "3261",
    "Kraków": "1261",
    "Krosno": "1861",
    "Legnica": "0262",
    "Lublin": "0663",
    "Łódź": "1061",
    "Nowy Sącz": "1262",
    "Olsztyn": "2862",
    "Opole": "1661",
    "Piła": "3019",
    "Piotrków Trybunalski": "1062",
    "Płock": "1462",
    "Poznań": "3064",
    "Radom": "1463",
    "Rybnik": "2473",
    "Rzeszów": "1863",
    "Siedlce": "1464",
    "Sieradz": "1014",
    "Słupsk": "2263",
    "Sosnowiec": "2475",
    "Szczecin": "3262",
    "Tarnów": "1263",
    "Toruń": "0463",
    "Wałbrzych": "0265",
    "Warszawa": "1465",
    "Wrocław": "0264",
    "Zielona Góra": "0862",
}
TERYT = types.SimpleNamespace(cities_to_teryt=SEATS)

#: Senators each województwo elects (Kodeks wyborczy, zał. 2), one a constituency.
SENATORS = {
    "02": 8,
    "04": 5,
    "06": 6,
    "08": 3,
    "10": 7,
    "12": 8,
    "14": 13,
    "16": 3,
    "18": 5,
    "20": 3,
    "22": 6,
    "24": 13,
    "26": 3,
    "28": 4,
    "30": 9,
    "32": 4,
}


@pytest.mark.parametrize("year", [2011, 2015, 2019, 2023])
def test_each_wojewodztwo_has_its_constituencies(year):
    context = ElectionContext(year, ElectionType.SENAT)
    districts = voting_district_to_city[year, ElectionType.SENAT]
    assert sorted(districts) == list(range(1, 101))
    filed = {number: lookup_teryt(TERYT, str(number), context) for number in districts}
    assert collections.Counter(filed.values()) == SENATORS
    # The województwa are numbered in the order of their codes, so the
    # constituencies of each run on from the last one's.
    assert [filed[number] for number in sorted(filed)] == sorted(filed.values())
