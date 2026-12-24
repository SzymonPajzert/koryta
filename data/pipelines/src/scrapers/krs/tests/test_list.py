import pandas as pd
from pandas import DataFrame

from entities.company import KRS, Owner, Source
from entities.company import Company as KrsCompany
from entities.company_categories import SPZOZ
from scrapers.krs.data import (
    REGON_PUBLIC_IDENTITY,
    REGON_PUBLIC_OWNERSHIP,
    TREASURY_STAKE,
    public_name_key,
)
from scrapers.krs.list import (
    CompaniesKRS,
    company_from_api_krs,
    company_from_rejestrio,
    get_teryt,
    krs_by_regon,
    names_an_owner,
    normalize_city,
    parse_activity_from_api_krs,
)
from scrapers.krs.public_bodies import KOWR, KZN
from scrapers.map.jst import SKARB_PANSTWA, JstIndex


class StubTeryt:
    """Just the one method `company_from_api_krs` reaches for.

    The real `Teryt` is a `Pipeline` that downloads the TERC register, and
    what these tests are about is which fields an odpis yields - the seat is
    settled by `test_teryt.py` and by the `get_teryt` cases below. `seats` are
    the codes of the localities a test is about.
    """

    def __init__(self, seats: dict[str, str] | None = None) -> None:
        self.seats = seats or {}

    def parse_siedziba(self, *names: str) -> str:
        return self.seats.get(names[-1], "")


NO_TERYT = StubTeryt()

# A random entry from api-krs data for a given company
TEST_DZIAL3 = {
    "przedmiotDzialalnosci": {
        "przedmiotPrzewazajacejDzialalnosci": [
            {
                "opis": "WYNAJEM I ZARZĄDZANIE NIERUCHOMOŚCIAMI WŁASNYMI LUB DZIERŻAWIONYMI",  # noqa: E501
                "kodDzial": "68",
                "kodKlasa": "20",
                "kodPodklasa": "Z",
            }
        ],
        "przedmiotPozostalejDzialalnosci": [
            {
                "opis": "ZARZĄDZANIE NIERUCHOMOŚCIAMI WYKONYWANE NA ZLECENIE",
                "kodDzial": "68",
                "kodKlasa": "32",
                "kodPodklasa": "Z",
            },
            {
                "opis": "KUPNO I SPRZEDAŻ NIERUCHOMOŚCI NA WŁASNY RACHUNEK",
                "kodDzial": "68",
                "kodKlasa": "10",
                "kodPodklasa": "Z",
            },
            {
                "opis": "ROZBIÓRKA I BURZENIE OBIEKTÓW BUDOWLANYCH",
                "kodDzial": "43",
                "kodKlasa": "11",
                "kodPodklasa": "Z",
            },
            {
                "opis": "PRZYGOTOWANIE TERENU POD BUDOWĘ",
                "kodDzial": "43",
                "kodKlasa": "12",
                "kodPodklasa": "Z",
            },
            {
                "opis": "ROBOTY BUDOWLANE ZWIĄZANE ZE WZNOSZENIEM BUDYNKÓW MIESZKALNYCH I NIEMIESZKALNYCH",  # noqa: E501
                "kodDzial": "41",
                "kodKlasa": "20",
                "kodPodklasa": "Z",
            },
            {
                "opis": "WYKONYWANIE INSTALACJI ELEKTRYCZNYCH",
                "kodDzial": "43",
                "kodKlasa": "21",
                "kodPodklasa": "Z",
            },
            {
                "opis": "WYKONYWANIE INSTALACJI WODNO-KANALIZACYJNYCH, CIEPLNYCH, GAZOWYCH I KLIMATYZACYJNYCH",  # noqa: E501
                "kodDzial": "43",
                "kodKlasa": "22",
                "kodPodklasa": "Z",
            },
            {
                "opis": "WYKONYWANIE POZOSTAŁYCH INSTALACJI BUDOWLANYCH",
                "kodDzial": "43",
                "kodKlasa": "29",
                "kodPodklasa": "Z",
            },
            {
                "opis": "POZOSTAŁE SPECJALISTYCZNE ROBOTY BUDOWLANE, GDZIE INDZIEJ NIESKLASYFIKOWANE",  # noqa: E501
                "kodDzial": "43",
                "kodKlasa": "99",
                "kodPodklasa": "Z",
            },
        ],
    },
    "wzmiankiOZlozonychDokumentach": {
        "wzmiankaOZlozeniuRocznegoSprawozdaniaFinansowego": [
            {"dataZlozenia": "01.10.2002", "zaOkresOdDo": "01.01.2001 DO 31.12.2001"},
            {"dataZlozenia": "11.07.2003", "zaOkresOdDo": "01.01.2002 DO 31.12.2002"},
            {"dataZlozenia": "10.08.2004", "zaOkresOdDo": "01.01.2003 DO 31.12.2003"},
            {
                "dataZlozenia": "29.04.2005",
                "zaOkresOdDo": "01.01.2004R. DO 31.12.2004R.",
            },
            {
                "dataZlozenia": "12.07.2006",
                "zaOkresOdDo": "01.01.2005 R. -31.12.2005 R.",
            },
            {
                "dataZlozenia": "28.06.2007",
                "zaOkresOdDo": "01.01.2006R. - 31.12.2006R.",
            },
            {"dataZlozenia": "15.09.2008", "zaOkresOdDo": "01.01.2007 - 31.12.2007"},
            {"dataZlozenia": "02.07.2009", "zaOkresOdDo": "01.01.2008-31.12.2008"},
            {"dataZlozenia": "25.06.2010", "zaOkresOdDo": "01.01.2009 - 31.12.2009"},
            {"dataZlozenia": "27.06.2011", "zaOkresOdDo": "01.01.2010 - 31.12.2010"},
            {"dataZlozenia": "29.06.2012", "zaOkresOdDo": "01.01.2011 - 31.12.2011"},
            {"dataZlozenia": "24.06.2013", "zaOkresOdDo": "01.01.2012 - 31.12.2012"},
            {
                "dataZlozenia": "09.07.2014",
                "zaOkresOdDo": "OD 01.01.2013 DO 31.12.2013",
            },
            {
                "dataZlozenia": "05.07.2015",
                "zaOkresOdDo": "OD 01.01.2014 DO 31.12.2014",
            },
            {
                "dataZlozenia": "29.06.2016",
                "zaOkresOdDo": "OD 01.01.2015 DO 31.12.2015",
            },
            {
                "dataZlozenia": "03.07.2017",
                "zaOkresOdDo": "OD 01.01.2016 DO 31.12.2016",
            },
            {
                "dataZlozenia": "05.07.2018",
                "zaOkresOdDo": "OD 01.01.2017 DO 31.12.2017",
            },
            {
                "dataZlozenia": "09.07.2019",
                "zaOkresOdDo": "OD 01.01.2018 DO 31.12.2018",
            },
            {
                "dataZlozenia": "21.07.2020",
                "zaOkresOdDo": "OD 01.01.2019 DO 31.12.2019",
            },
            {
                "dataZlozenia": "08.10.2021",
                "zaOkresOdDo": "OD 01.01.2020 DO 31.12.2020",
            },
            {
                "dataZlozenia": "27.09.2022",
                "zaOkresOdDo": "OD 01.01.2021 DO 31.12.2021",
            },
            {
                "dataZlozenia": "20.06.2023",
                "zaOkresOdDo": "OD 01.01.2022 DO 31.12.2022",
            },
            {
                "dataZlozenia": "04.07.2024",
                "zaOkresOdDo": "OD 01.01.2023 DO 31.12.2023",
            },
            {
                "dataZlozenia": "18.06.2025",
                "zaOkresOdDo": "OD 01.01.2024 DO 31.12.2024",
            },
        ],
        "wzmiankaOZlozeniuOpiniiBieglegoRewidentaSprawozdaniaZBadania": [
            {"zaOkresOdDo": "01.01.2002 DO 31.12.2002"},
            {"zaOkresOdDo": "01.01.2004R. DO 31.12.2004R."},
            {"zaOkresOdDo": "01.01.2005 R. -31.12.2005 R."},
            {"zaOkresOdDo": "01.01.2007 - 31.12.2007"},
            {"zaOkresOdDo": "01.01.2008-31.12.2008"},
        ],
        "wzmiankaOZlozeniuUchwalyPostanowieniaOZatwierdzeniuRocznegoSprawozdaniaFinansowego": [  # noqa: E501
            {"zaOkresOdDo": "01.01.2001 DO 31.12.2001"},
            {"zaOkresOdDo": "01.01.2002 DO 31.12.2002"},
            {"zaOkresOdDo": "01.01.2003 DO 31.12.2003"},
            {"zaOkresOdDo": "01.01.2004R. DO 31.12.2004R."},
            {"zaOkresOdDo": "01.01.2005 R. -31.12.2005 R."},
            {"zaOkresOdDo": "01.01.2006R. - 31.12.2006R."},
            {"zaOkresOdDo": "01.01.2007 - 31.12.2007"},
            {"zaOkresOdDo": "01.01.2008-31.12.2008"},
            {"zaOkresOdDo": "01.01.2009 - 31.12.2009"},
            {"zaOkresOdDo": "01.01.2010 - 31.12.2010"},
            {"zaOkresOdDo": "01.01.2011 - 31.12.2011"},
            {"zaOkresOdDo": "01.01.2012 - 31.12.2012"},
            {"zaOkresOdDo": "OD 01.01.2013 DO 31.12.2013"},
            {"zaOkresOdDo": "OD 01.01.2014 DO 31.12.2014"},
            {"zaOkresOdDo": "OD 01.01.2015 DO 31.12.2015"},
            {"zaOkresOdDo": "OD 01.01.2016 DO 31.12.2016"},
            {"zaOkresOdDo": "OD 01.01.2017 DO 31.12.2017"},
            {"zaOkresOdDo": "OD 01.01.2018 DO 31.12.2018"},
            {"zaOkresOdDo": "OD 01.01.2019 DO 31.12.2019"},
            {"zaOkresOdDo": "OD 01.01.2020 DO 31.12.2020"},
            {"zaOkresOdDo": "OD 01.01.2021 DO 31.12.2021"},
            {"zaOkresOdDo": "OD 01.01.2022 DO 31.12.2022"},
            {"zaOkresOdDo": "OD 01.01.2023 DO 31.12.2023"},
            {"zaOkresOdDo": "OD 01.01.2024 DO 31.12.2024"},
        ],
        "wzmiankaOZlozeniuSprawozdaniaZDzialalnosci": [
            {"zaOkresOdDo": "01.01.2001 DO 31.12.2001"},
            {"zaOkresOdDo": "01.01.2002 DO 31.12.2002"},
            {"zaOkresOdDo": "01.01.2003 DO 31.12.2003"},
            {"zaOkresOdDo": "01.01.2004R. DO 31.12.2004R."},
            {"zaOkresOdDo": "01.01.2005 R. -31.12.2005 R."},
            {"zaOkresOdDo": "01.01.2006R. - 31.12.2006R."},
            {"zaOkresOdDo": "01.01.2007 - 31.12.2007"},
            {"zaOkresOdDo": "01.01.2008-31.12.2008"},
            {"zaOkresOdDo": "01.01.2009 - 31.12.2009"},
            {"zaOkresOdDo": "01.01.2010 - 31.12.2010"},
            {"zaOkresOdDo": "01.01.2011 - 31.12.2011"},
            {"zaOkresOdDo": "01.01.2012 - 31.12.2012"},
            {"zaOkresOdDo": "OD 01.01.2013 DO 31.12.2013"},
            {"zaOkresOdDo": "OD 01.01.2014 DO 31.12.2014"},
            {"zaOkresOdDo": "OD 01.01.2015 DO 31.12.2015"},
            {"zaOkresOdDo": "OD 01.01.2016 DO 31.12.2016"},
            {"zaOkresOdDo": "OD 01.01.2017 DO 31.12.2017"},
            {"zaOkresOdDo": "OD 01.01.2018 DO 31.12.2018"},
            {"zaOkresOdDo": "OD 01.01.2019 DO 31.12.2019"},
            {"zaOkresOdDo": "OD 01.01.2020 DO 31.12.2020"},
            {"zaOkresOdDo": "OD 01.01.2021 DO 31.12.2021"},
            {"zaOkresOdDo": "OD 01.01.2022 DO 31.12.2022"},
            {"zaOkresOdDo": "OD 01.01.2023 DO 31.12.2023"},
            {"zaOkresOdDo": "OD 01.01.2024 DO 31.12.2024"},
        ],
    },
    "informacjaODniuKonczacymRokObrotowy": {
        "dzienKonczacyPierwszyRokObrotowy": "31.12.2001"
    },
}

TEST_DZIAL3_PARTIAL = {
    "przedmiotDzialalnosci": {
        "przedmiotPrzewazajacejDzialalnosci": [
            {
                "opis": "WYNAJEM I ZARZĄDZANIE NIERUCHOMOŚCIAMI WŁASNYMI LUB DZIERŻAWIONYMI",  # noqa: E501
                "kodDzial": "68",
                "kodKlasa": "20",
                "kodPodklasa": "Z",
            }
        ],
    }
}

# KRS: 0000000142
# UNIWERSYTECKI SZPITAL KLINICZNY W RADOMSKU
TEST_DZIAL3_STOWARZYSZENIE = {
    "celDzialaniaOrganizacji": {
        "celDzialania": "CELEM FUNKCJONOWANIA SZPITALA JEST ZACHOWANIE."
    }
}


def test_parse_activity_from_api_krs_company():
    activities = parse_activity_from_api_krs(TEST_DZIAL3)
    assert len(activities) == 10
    assert "68.20.Z" == activities[0]
    assert "68.32.Z" in activities


def test_parse_activity_from_api_krs_partial():
    activities = parse_activity_from_api_krs(TEST_DZIAL3_PARTIAL)
    assert len(activities) == 1


def test_parse_activity_from_api_krs_organization():
    activities = parse_activity_from_api_krs(TEST_DZIAL3_STOWARZYSZENIE)
    assert len(activities) == 0


#: A slice of the GeoNames postal code table, in the shape `PostalCodes`
#: leaves it: city lowercased, TERYT at gmina level.
POSTAL_CODES = pd.DataFrame(
    [
        # Warszawa spans hundreds of codes and one gmina.
        {"postal_code": "02-412", "city": "warszawa", "teryt": "146501"},
        {"postal_code": "04-128", "city": "warszawa", "teryt": "146501"},
        # Kudowa-Zdrój shares 57-350 with three hamlets in two other gminy, so
        # no code is dominant and only the spelling can settle it.
        {"postal_code": "57-350", "city": "kudowa-zdrój", "teryt": "020803"},
        {"postal_code": "57-350", "city": "karłów", "teryt": "020812"},
        {"postal_code": "57-350", "city": "pasterka", "teryt": "020812"},
        {"postal_code": "57-350", "city": "jerzykowice wielkie", "teryt": "020809"},
        # Krynica-Zdrój's code covers only its own gmina, whatever the row.
        {"postal_code": "33-380", "city": "krynica-zdrój", "teryt": "121007"},
        {"postal_code": "33-380", "city": "berest", "teryt": "121007"},
        {"postal_code": "33-380", "city": "czyrna", "teryt": "121007"},
        # Świdnik is five towns of that name in five gminy.
        {"postal_code": "21-047", "city": "świdnik", "teryt": "061701"},
        {"postal_code": "58-410", "city": "świdnik", "teryt": "020704"},
        {"postal_code": "34-606", "city": "świdnik", "teryt": "120708"},
        # The town of Czarnków is missing, and a village of the name is not.
        {"postal_code": "59-241", "city": "czarnków", "teryt": "020905"},
    ]
)


def test_normalize_city_strips_the_registers_city_prefixes():
    assert normalize_city("M. NOWY SĄCZ") == "nowy sącz"
    assert normalize_city("M.ST. WARSZAWA") == "warszawa"
    assert normalize_city("Miasto Stołeczne Warszawa") == "warszawa"
    # Not a prefix: dropping a bare "m" would make this "iechów".
    assert normalize_city("MIECHÓW") == "miechów"


def test_normalize_city_settles_the_hyphen():
    assert normalize_city("Bielsko- Biała") == "bielsko-biała"
    assert normalize_city("KĘDZIERZYN - KOŹLE") == "kędzierzyn-koźle"
    assert normalize_city("Kudowa Zdrój") == "kudowa-zdrój"
    assert normalize_city("jastrzębie zdrój") == "jastrzębie-zdrój"


def test_get_teryt_prefers_the_exact_row():
    assert get_teryt(POSTAL_CODES, "warszawa", "02-412") == "146501"
    # Even against a `seat`, which is coarser here.
    assert get_teryt(POSTAL_CODES, "warszawa", "02-412", seat="1465") == "146501"


def test_get_teryt_takes_the_seat_that_names_a_gmina():
    assert get_teryt(POSTAL_CODES, "świdnik", None, seat="061701") == "061701"
    # Whatever the address says.
    assert get_teryt(POSTAL_CODES, "warszawa", "02-412", seat="061701") == "061701"


def test_get_teryt_looks_for_the_address_inside_the_seat():
    assert get_teryt(POSTAL_CODES, "czarnków", "64-700") == "020905"
    assert get_teryt(POSTAL_CODES, "czarnków", "64-700", seat="3002") == "3002"
    # Of the towns of that name one lies in the województwo.
    assert get_teryt(POSTAL_CODES, "świdnik", None, seat="06") == "061701"


def test_get_teryt_matches_on_the_normalized_name():
    assert get_teryt(POSTAL_CODES, "KUDOWA ZDRÓJ", "57-350") == "020803"


def test_get_teryt_guesses_no_town_the_table_has_several_of():
    # Świdnik with no postal code: three towns of that name, none dominant.
    assert get_teryt(POSTAL_CODES, "świdnik", None) == ""


def test_get_teryt_takes_a_coarse_seat_only_once_the_table_is_out():
    """An entry that named a powiat TERYT has never had, or none at all: worth
    returning where the table has no answer inside it."""
    # The table places Kudowa-Zdrój exactly; a bare województwo does not.
    assert get_teryt(POSTAL_CODES, "kudowa-zdrój", "99-999", seat="02") == "020803"
    assert get_teryt(POSTAL_CODES, "gdzieś", "99-999", seat="02") == "02"


def test_get_teryt_falls_back_to_the_postal_code_alone():
    # "Warszawa-Włochy" is a district: no table names it, every table has
    # its postal code.
    assert get_teryt(POSTAL_CODES, "warszawa-włochy", "04-128") == "146501"
    # A code all of whose rows agree resolves even where the name does not.
    assert get_teryt(POSTAL_CODES, "krynica", "33-380") == "121007"


def test_get_teryt_falls_back_to_the_city_alone():
    assert get_teryt(POSTAL_CODES, "kudowa-zdrój", "99-999") == "020803"


def test_get_teryt_gives_up_on_an_address_it_cannot_place():
    assert get_teryt(POSTAL_CODES, "", "") == ""


def test_company_from_rejestrio_reads_the_postal_code_it_is_given():
    """rejestr.io names the field `kod`, and it is the only key on the table."""
    company = company_from_rejestrio(
        {
            "numery": {"krs": "0000000001"},
            "nazwy": {"skrocona": "SPÓŁKA"},
            "adres": {"miejscowosc": "Świdnik", "kod": "21-047"},
        },
        POSTAL_CODES,
    )
    assert company.teryt_code == "061701"


#: The company these are about, whose odpis `read` asks for.
RENAMED = "0000057160"


def fed(town, postal_code, **codes):
    """A company as rejestr.io gives it: its address, and codes of its own."""
    return {
        "typ": "organizacja",
        "numery": {"krs": RENAMED},
        "nazwy": {"pelna": "SPÓŁKA"},
        "adres": {"miejscowosc": town, "kod": postal_code, "teryt": codes},
    }


def test_the_address_outranks_rejestrio_s_code_of_another_wojewodztwo():
    """It files some of Warszawa's postal codes under Olsztyn."""
    olsztyn = fed("Warszawa", "02-412", powiat="2862", wojewodztwo="28")
    assert company_from_rejestrio(olsztyn, POSTAL_CODES).teryt_code == "146501"
    # A code of the same województwo stands, as the table errs there too.
    wroclaw = fed("Świdnik", "58-410", powiat="0264", wojewodztwo="02")
    assert company_from_rejestrio(wroclaw, POSTAL_CODES).teryt_code == "0264"
    # One that stops at the województwo says less than the address.
    wide = fed("Świdnik", "58-410", wojewodztwo="02")
    assert company_from_rejestrio(wide, POSTAL_CODES).teryt_code == "020704"
    # And an address the table lacks says nothing.
    lacking = fed("Czarnków", "64-700", powiat="3002")
    assert company_from_rejestrio(lacking, POSTAL_CODES).teryt_code == "3002"


def test_company_from_rejestrio_takes_an_entry_with_no_town():
    company = company_from_rejestrio(fed(None, None), POSTAL_CODES)
    assert company.teryt_code == ""


def test_company_from_rejestrio_shortens_the_full_name_itself():
    """rejestr.io's `skrocona` drops whatever legal form ends the name, and
    with it the status after it - OPOLSKA IZBA GOSPODARCZA was "OPOLSKA"."""
    chamber = company_from_rejestrio(
        {
            "numery": {"krs": "0000034612"},
            "nazwy": {"pelna": "OPOLSKA IZBA GOSPODARCZA", "skrocona": "OPOLSKA"},
        }
    )
    radio = company_from_rejestrio(
        {
            "numery": {"krs": "0000121087"},
            "nazwy": {
                "pelna": 'POLSKIE RADIO - REGIONALNA ROZGŁOŚNIA W SZCZECINIE "PR '
                'SZCZECIN" SPÓŁKA AKCYJNA W LIKWIDACJI',
                "skrocona": 'POLSKIE RADIO - REGIONALNA ROZGŁOŚNIA W SZCZECINIE "PR '
                'SZCZECIN"',
            },
        }
    )
    assert chamber.name == "OPOLSKA IZBA GOSPODARCZA"
    assert radio.name == (
        'POLSKIE RADIO - REGIONALNA ROZGŁOŚNIA W SZCZECINIE "PR SZCZECIN" W LIKWIDACJI'
    )


def test_company_from_rejestrio_falls_back_to_the_short_name():
    company = company_from_rejestrio(
        {"numery": {"krs": "0000000001"}, "nazwy": {"skrocona": "SPÓŁKA"}}
    )
    assert company.name == "SPÓŁKA"


def test_company_from_api_krs_shortens_the_name_the_same_way():
    """The same name from either source, so which crawl is read first - it is
    rejestr.io's - does not decide what the site calls a company."""
    data = odpis(forma="SPÓŁKA AKCYJNA", dzial3=HOSPITAL_PKD)
    data["odpis"]["dane"]["dzial1"]["danePodmiotu"]["nazwa"] = (
        '"PKP INTERCITY" SPÓŁKA AKCYJNA'
    )
    company = company_from_api_krs(NO_POSTAL_CODES, NO_TERYT, data)
    assert company is not None
    assert company.name == "PKP INTERCITY"


def named(krs, name, town, forma="SAMODZIELNY PUBLICZNY ZAKŁAD OPIEKI ZDROWOTNEJ"):
    """The same company as a rejestr.io feed lists it and as its odpis does."""
    feed = {
        "typ": "organizacja",
        "numery": {"krs": krs},
        "nazwy": {"pelna": name},
        "adres": {"miejscowosc": town},
    }
    extract = odpis(forma=forma)
    extract["odpis"]["naglowekA"]["numerKRS"] = krs
    dzial1 = extract["odpis"]["dane"]["dzial1"]
    dzial1["danePodmiotu"]["nazwa"] = name
    dzial1["siedzibaIAdres"] = {"adres": {"miejscowosc": town.upper()}}
    return feed, extract


def read(feeds=(), odpisy=(), old=(), teryt=NO_TERYT) -> dict[str, KrsCompany]:
    """The companies `CompaniesKRS` makes of these blobs, read in this order.
    `old` are the odpisy of the queries that did not name the register."""
    pipeline = CompaniesKRS()
    pipeline.teryt = teryt  # type: ignore[assignment]
    pipeline.jst_index = None
    for item in feeds:
        pipeline.process_rejestrio_blob(
            "gs://koryta-pl-crawled/hostname=rejestr.io/api/v2/osoby/1/"
            "krs-powiazania/aktualnosc_aktualne/date=2026-07-31",
            [item],
            NO_POSTAL_CODES,
        )
    asked = [("?rejestr=S/date=2026-12-20", data) for data in odpisy]
    for query, data in [*asked, *(("date=2026-05-22", data) for data in old)]:
        pipeline.process_api_krs_blob(
            "gs://koryta-pl-crawled/hostname=api-krs.ms.gov.pl/api/krs/"
            f"OdpisAktualny/{RENAMED}/{query}",
            data,
            NO_POSTAL_CODES,
        )
    return pipeline.companies


def test_the_odpis_spells_the_name_and_the_town():
    """rejestr.io writes "Łoszczowa" for the town of ZOZ we Włoszczowie, and a
    space where the extract it copied broke a line after a hyphen."""
    copied, _ = named(RENAMED, "OŚRODEK LECZNICZO- OPIEKUŃCZY", "Łoszczowa")
    _, extract = named(RENAMED, "OŚRODEK LECZNICZO-OPIEKUŃCZY", "Włoszczowa")

    company = read([copied], [extract])[RENAMED]

    assert company.name == "OŚRODEK LECZNICZO-OPIEKUŃCZY"
    assert company.city == "włoszczowa"


def test_a_company_renamed_since_the_feed_goes_by_its_odpis():
    old, _ = named(RENAMED, "SZPITALE WOJEWÓDZTWA", "Poznań", forma=SPZOO)
    _, new = named(RENAMED, "INWESTYCJE SAMORZĄDOWE", "Poznań", forma=SPZOO)

    assert read([old], [new])[RENAMED].name == "INWESTYCJE SAMORZĄDOWE"
    # Nobody asked since the queries name the register, so this is the newest.
    assert read([old], old=[new])[RENAMED].name == "INWESTYCJE SAMORZĄDOWE"


def test_an_older_odpis_does_not_take_the_name_back():
    feed, newest = named(RENAMED, "NOWA NAZWA", "Gdańsk")
    _, older = named(RENAMED, "STARA NAZWA", "Gdynia")

    company = read([feed], [newest], old=[older])[RENAMED]
    assert (company.name, company.city) == ("NOWA NAZWA", "gdańsk")

    # Nor one of a company the register has struck off since.
    company = read([feed], [{"title": "Not Found"}], old=[older])[RENAMED]
    assert (company.name, company.city) == ("NOWA NAZWA", "Gdańsk")


def test_a_company_with_no_odpis_keeps_what_the_feed_says():
    feed, _ = named("0000093951", "STOWARZYSZENIE W BIELSKU", "Bielsko-Biała")
    company = read([feed])["0000093951"]

    assert (company.name, company.city) == ("STOWARZYSZENIE W BIELSKU", "Bielsko-Biała")


def seated(town):
    """The odpis of a company seated in `town`."""
    _, extract = named(RENAMED, "SPÓŁKA", town)
    dzial1 = extract["odpis"]["dane"]["dzial1"]
    dzial1["siedzibaIAdres"]["siedziba"] = {"miejscowosc": town.upper()}
    return extract


#: „Siedziba” of the odpis `seated` makes: Jany lie in no gmina of the powiat.
SEATS = StubTeryt({"WARSZAWA": "146501", "GDYNIA": "226201", "JANY": "0809"})


def test_the_odpis_says_where_a_company_sits():
    olsztyn = fed("Warszawa", "01-066", powiat="2862")
    company = read([olsztyn], [seated("Warszawa")], teryt=SEATS)[RENAMED]
    assert company.teryt_code == "146501"

    # Whichever is read first, and not an older one of it.
    warszawa, gdynia = seated("Warszawa"), seated("Gdynia")
    company = read(odpisy=[warszawa], old=[gdynia], teryt=SEATS)[RENAMED]
    assert company.teryt_code == "146501"


def test_an_odpis_that_names_no_gmina_leaves_the_seat_of_the_feed():
    zielona_gora = fed("Jany", "66-001", powiat="0862")
    company = read([zielona_gora], [seated("Jany")], teryt=SEATS)[RENAMED]
    assert company.teryt_code == "0862"

    # Which is what there is to say where no feed describes the company.
    assert read(odpisy=[seated("Jany")], teryt=SEATS)[RENAMED].teryt_code == "0809"


def test_a_union_keeps_the_form_of_the_company_it_is_named_after():
    name = 'ZWIĄZEK ZAWODOWY PRACOWNIKÓW ZAKŁADÓW AZOTOWYCH "PUŁAWY" S.A.'
    feed, extract = named("0000054372", name, "Puławy", forma="ZWIĄZEK ZAWODOWY")
    feed["stan"] = {"forma_prawna": "ZWIĄZEK ZAWODOWY"}

    assert read([feed])["0000054372"].name == name
    assert read(odpisy=[extract])["0000054372"].name == name


# ─── what a hospital is told apart by ──────────────────────
#
# A publicly owned hospital is either an SPZOZ, whose rada społeczna sits for
# nothing, or a spółka, whose rada nadzorcza is as a rule paid. Neither the
# form nor the organ used to leave this function, so on the site the two were
# the same thing.

# No postal codes: this exercises the fields the odpis carries, and get_teryt
# answers "" for a town it cannot place, which is not what is under test.
NO_POSTAL_CODES = DataFrame(columns=["city", "postal_code", "teryt"], dtype=str)


# 86.10 Działalność szpitali - the code the site categorises hospitals by, and
# the one an SPZOZ never has, because dzial3 exists only in RejP.
HOSPITAL_PKD = {
    "przedmiotDzialalnosci": {
        "przedmiotPrzewazajacejDzialalnosci": [
            {"kodDzial": "86", "kodKlasa": "10", "kodPodklasa": "Z"}
        ]
    }
}


def odpis(rejestr="RejS", forma=SPZOZ, dzial2=None, dzial3=None):
    dane_podmiotu = {"nazwa": "SZPITAL POWIATOWY"}
    if forma is not None:
        dane_podmiotu["formaPrawna"] = forma
    return {
        "odpis": {
            "naglowekA": {"numerKRS": "0000000110", "rejestr": rejestr},
            "dane": {
                "dzial1": {"danePodmiotu": dane_podmiotu},
                "dzial2": dzial2 or {},
                "dzial3": dzial3 or {},
            },
        }
    }


def organ(nazwa):
    return {"organNadzoru": [{"nazwa": nazwa, "sklad": []}]}


def test_an_spzoz_carries_its_legal_form_because_it_has_no_pkd():
    """The only thing an SPZOZ can be categorised as a hospital by.

    All 1,192 of them are in the associations register, and dzial3 - where the
    PKD codes the site reads live - is only parsed for RejP.
    """
    company = company_from_api_krs(
        NO_POSTAL_CODES, NO_TERYT, odpis(dzial2=organ("RADA SPOŁECZNA"))
    )

    assert company is not None
    assert company.activity == []
    assert company.form == SPZOZ
    assert company.supervisory_organ == "rada_spoleczna"


def test_a_hospital_spolka_carries_the_board_that_gets_paid():
    company = company_from_api_krs(
        NO_POSTAL_CODES,
        NO_TERYT,
        odpis(
            rejestr="RejP",
            forma="SPÓŁKA Z OGRANICZONĄ ODPOWIEDZIALNOŚCIĄ",
            dzial2=organ("RADA NADZORCZA"),
            dzial3=HOSPITAL_PKD,
        ),
    )

    assert company is not None
    assert company.supervisory_organ == "rada_nadzorcza"
    assert company.activity == ["86.10.Z"]


def test_a_company_with_no_organ_registered_says_brak():
    """Which is the usual case for an SPZOZ and says nothing about pay."""
    company = company_from_api_krs(NO_POSTAL_CODES, NO_TERYT, odpis())

    assert company is not None
    assert company.supervisory_organ == "brak"


def test_a_company_with_no_forma_prawna_carries_none():
    company = company_from_api_krs(NO_POSTAL_CODES, NO_TERYT, odpis(forma=None))

    assert company is not None
    assert company.form is None


def test_a_rejestrio_blob_read_first_does_not_pin_the_fields_empty():
    """rejestr.io serves neither field, and a merge keeps the first answer."""
    pipeline = CompaniesKRS()
    pipeline.add_company(KrsCompany(krs="0000000110", name="SZPITAL POWIATOWY"))

    pipeline.add_company(
        company_from_api_krs(
            NO_POSTAL_CODES, NO_TERYT, odpis(dzial2=organ("RADA SPOŁECZNA"))
        )
    )

    merged = pipeline.companies["0000000110"]
    assert merged.form == SPZOZ
    assert merged.supervisory_organ == "rada_spoleczna"


def test_a_later_blob_without_them_does_not_clear_them():
    pipeline = CompaniesKRS()
    pipeline.add_company(
        company_from_api_krs(
            NO_POSTAL_CODES, NO_TERYT, odpis(dzial2=organ("RADA SPOŁECZNA"))
        )
    )

    pipeline.add_company(KrsCompany(krs="0000000110", city="racibórz"))

    merged = pipeline.companies["0000000110"]
    assert merged.form == SPZOZ
    assert merged.supervisory_organ == "rada_spoleczna"


# ─── when the register says nothing about the owner ────────
#
# KRS publishes the shareholders of a spolka akcyjna only when there is exactly
# one, so for most SAs dzial 1 has no owner in it at all, and `is_public`, which
# is read off that section, came out false. REGON's ownership code is the only
# other machine-readable answer, and it is allowed to speak only there.

SA = "SPÓŁKA AKCYJNA"
SPZOO = "SPÓŁKA Z OGRANICZONĄ ODPOWIEDZIALNOŚCIĄ"

# Rows as the register writes them. A person arrives masked.
A_PERSON = {
    "nazwisko": {"nazwiskoICzlon": "W****"},
    "imiona": {"imie": "Z****"},
    "identyfikator": {"pesel": "5**********"},
    "posiadaneUdzialy": "7596 UDZIAŁÓW O ŁĄCZNEJ WYSOKOŚCI 379800,00 ZŁ",
}
GPW = {
    "nazwa": "GÓRNOŚLĄSKIE PRZEDSIĘBIORSTWO WODOCIĄGÓW SPÓŁKA AKCYJNA",
    "krs": {"krs": "0000247533"},
}
GZM = {"nazwa": '"GÓRNOŚLĄSKO - ZAGŁĘBIOWSKA METROPOLIA"', "krs": {"krs": "0000000000"}}
BIELSKO = {"nazwa": "GMINA BIELSKO-BIAŁA", "krs": {"krs": "0000000000"}}


def owned(krs, forma, wspolnicy=(), akcjonariusz=()):
    """An odpis of `krs` whose dzial 1 names these owners and no others."""
    dzial1 = {"danePodmiotu": {"nazwa": f"SPÓŁKA {krs}", "formaPrawna": forma}}
    if wspolnicy:
        dzial1["wspolnicySpzoo"] = list(wspolnicy)
    if akcjonariusz:
        dzial1["jedynyAkcjonariusz"] = list(akcjonariusz)
    return {
        "odpis": {
            "naglowekA": {"numerKRS": krs, "rejestr": "RejP"},
            "dane": {"dzial1": dzial1, "dzial3": HOSPITAL_PKD},
        }
    }


def bielsko_biala() -> JstIndex:
    rows = [
        ("24", None, None, None, "ŚLĄSKIE"),
        ("24", "61", None, None, "Bielsko-Biała"),
        ("24", "61", "01", "1", "Bielsko-Biała"),
    ]
    return JstIndex.from_terc(
        pd.DataFrame(rows, columns=["WOJ", "POW", "GMI", "RODZ", "NAZWA"])
    )


def shares(owner: dict, text: str) -> dict:
    return {**owner, "posiadaneUdzialy": text, "czyPosiadaCaloscUdzialow": False}


def stakes_of(company: KrsCompany | None) -> dict[str | None, float | None]:
    assert company is not None
    return {owner.krs or owner.teryt: owner.share for owner in company.parents}


def test_an_owner_comes_with_the_stake_its_odpis_gives():
    odpis = owned(
        "0000044393",
        SPZOO,
        wspolnicy=[
            shares(BIELSKO, "570 UDZIAŁÓW O ŁĄCZNEJ WARTOŚCI 285.000,00 ZŁ"),
            shares(GPW, "380 UDZIAŁÓW O ŁĄCZNEJ WARTOŚCI 190.000,00 ZŁ"),
            shares(
                {"nazwa": "KRAJOWY ZASÓB NIERUCHOMOŚCI Z SIEDZIBĄ W WARSZAWIE"},
                "50 UDZIAŁÓW O ŁĄCZNEJ WARTOŚCI 25.000,00 ZŁ",
            ),
        ],
    )
    capital = {"wysokoscKapitaluZakladowego": {"wartosc": "500000,00"}}
    odpis["odpis"]["dane"]["dzial1"]["kapital"] = capital

    company = company_from_api_krs(NO_POSTAL_CODES, NO_TERYT, odpis, bielsko_biala())

    assert stakes_of(company) == {"2461011": 57.0, "0000247533": 38.0, KZN: 5.0}


def test_an_owner_whose_shares_the_odpis_does_not_give_has_no_stake():
    company = company_from_api_krs(
        NO_POSTAL_CODES,
        NO_TERYT,
        owned("0000044393", SPZOO, wspolnicy=[BIELSKO]),
        bielsko_biala(),
    )

    assert stakes_of(company) == {"2461011": None}


def test_a_gmina_s_stake_is_not_put_on_its_powiat():
    """Two gminy called Kołobrzeg, in one powiat: the name says it is one of
    them, and the powiat stands for either."""
    rows = [
        ("32", "08", None, None, "kołobrzeski"),
        ("32", "08", "01", "1", "Kołobrzeg"),
        ("32", "08", "02", "2", "Kołobrzeg"),
    ]
    jst = JstIndex.from_terc(
        pd.DataFrame(rows, columns=["WOJ", "POW", "GMI", "RODZ", "NAZWA"])
    )
    odpis = owned("0000044393", SPZOO, wspolnicy=[{"nazwa": "GMINA KOŁOBRZEG"}])
    odpis["odpis"]["dane"]["dzial1"]["wspolnicySpzoo"][0][
        "czyPosiadaCaloscUdzialow"
    ] = True

    company = company_from_api_krs(NO_POSTAL_CODES, NO_TERYT, odpis, jst)

    assert stakes_of(company) == {"3208": None}


def test_a_feed_read_first_does_not_hide_the_stake():
    """rejestr.io lists the subsidiary with no figure; the odpis has one."""
    pipeline = CompaniesKRS()
    for krs in ("0000247533", "0000044393"):
        pipeline.add_company(KrsCompany(krs=krs))
    pipeline.add_relation("0000247533", "0000044393")
    pipeline.add_company(
        KrsCompany(krs="0000044393", parents=[Owner("0000247533", None, share=38.0)])
    )

    [owner] = pipeline.companies["0000044393"].parents
    assert (owner.krs, owner.share) == ("0000247533", 38.0)


def test_the_treasury_named_first_is_the_owner_and_not_the_body_acting_for_it():
    name = "SKARB PAŃSTWA, KTÓREGO PRAWA WYKONUJE KRAJOWY ZASÓB NIERUCHOMOŚCI"
    company = company_from_api_krs(
        NO_POSTAL_CODES,
        NO_TERYT,
        owned("0000918262", SPZOO, wspolnicy=[{"nazwa": name}]),
        bielsko_biala(),
    )

    assert company is not None
    assert company.parents == [Owner(krs=None, teryt=SKARB_PANSTWA)]


def test_an_sa_with_several_shareholders_names_no_owner():
    # Karkonoska Agencja Rozwoju Regionalnego: no shareholder section at all
    assert not names_an_owner(owned("0000073772", SA))


def test_a_person_is_an_owner_on_record():
    assert names_an_owner(owned("0000687765", SPZOO, wspolnicy=[A_PERSON]))


def test_a_company_named_by_its_krs_is_an_owner_on_record():
    # EKOENERGIA SILESIA, wholly owned by GPW
    assert names_an_owner(owned("0000408185", SPZOO, wspolnicy=[GPW]))
    assert names_an_owner(owned("0000408185", SA, akcjonariusz=[GPW]))


def test_a_government_is_an_owner_on_record():
    # PK "THERMA", owned by the city
    assert names_an_owner(
        owned("0000081135", SPZOO, wspolnicy=[BIELSKO]), bielsko_biala()
    )


def test_a_name_nothing_here_can_place_is_not():
    # PKM Swierklaniec belongs to the metropolitan union, which is neither a
    # gmina, a powiat, a wojewodztwo nor a company with a KRS number.
    assert not names_an_owner(
        owned("0000019110", SPZOO, wspolnicy=[GZM]), bielsko_biala()
    )


def public_after(
    odpisy: list[dict],
    regon_public: set[str],
    public_owner_regons: frozenset[str] = frozenset(),
    struck_off: tuple[str, ...] = (),
) -> set[str]:
    """Which KRS numbers `CompaniesKRS` marks public, for these odpisy.

    `regon_public` are the companies REGON records as publicly owned. Every
    company is in the catalogue, the way a private one providing a public
    service is too. `public_owner_regons` are the REGON numbers of publicly
    owned entities outside KRS (`scrapers.krs.data.public_owner_regons`).
    """
    pipeline = CompaniesKRS()
    pipeline.teryt = NO_TERYT  # type: ignore[assignment]
    pipeline.jst_index = None
    pipeline.public_owner_regons = public_owner_regons
    pipeline.struck_off = {krs: "2020-01-01" for krs in struck_off}
    for data in odpisy:
        krs = data["odpis"]["naglowekA"]["numerKRS"]
        pipeline.process_api_krs_blob(
            f"gs://koryta-pl-crawled/hostname=api-krs.ms.gov.pl/api/krs/"
            f"OdpisAktualny/{krs}/date=2026-05-27",
            data,
            NO_POSTAL_CODES,
        )
    hardcoded = {
        krs: KRS(
            krs,
            {"PUBLIC_COMPANIES_KRS"}
            | ({REGON_PUBLIC_OWNERSHIP} if krs in regon_public else set()),
        )
        for krs in pipeline.companies
    }
    pipeline.add_owners_by_regon()
    public = pipeline.compute_public_krss(hardcoded)
    pipeline.propagate_is_public(public, pipeline.build_parent_to_children())
    return {krs for krs, company in pipeline.companies.items() if company.is_public}


def test_regon_answers_for_an_sa_the_register_is_silent_about():
    public = public_after([owned("0000073772", SA)], regon_public={"0000073772"})

    assert public == {"0000073772"}


def test_an_owner_in_the_register_outranks_the_regon_code():
    # GERMANIA MINT STORE: REGON still files it under local government, while
    # the register shows it owned by people.
    public = public_after(
        [owned("0000687765", SPZOO, wspolnicy=[A_PERSON])],
        regon_public={"0000687765"},
    )

    assert public == set()


def test_being_in_the_catalogue_alone_is_not_public_ownership():
    public = public_after([owned("0000073772", SA)], regon_public=set())

    assert public == set()


def test_a_public_body_the_register_names_makes_a_company_public():
    # PKM Swierklaniec, the metropolitan union's; Stadnina Koni Janów Podlaski,
    # KOWR's. Neither owner is a government JstIndex places, and neither has a
    # KRS number to follow, so REGON's code was the only way either was public.
    kowr = {"nazwa": "KRAJOWY OŚRODEK WSPARCIA ROLNICTWA", "krs": {"krs": ""}}
    public = public_after(
        [
            owned("0000019110", SPZOO, wspolnicy=[GZM]),
            owned("0000109401", SPZOO, wspolnicy=[kowr]),
        ],
        regon_public=set(),
    )

    assert public == {"0000019110", "0000109401"}


def test_a_public_body_with_a_krs_number_is_followed_as_a_parent():
    # Only the parent test reaches it, as in the register door: an institute
    # is public by its own odpis, which this one is not in the crawl to give.
    institute = {
        "nazwa": "SIEĆ BADAWCZA ŁUKASIEWICZ - INSTYTUT TECHNOLOGII",
        "krs": {"krs": "0000000043"},
    }
    public = public_after(
        [owned("0000000041", SPZOO, wspolnicy=[institute])], regon_public=set()
    )

    assert public == set()


def test_a_subsidiary_inherits_what_regon_said_of_its_parent():
    # GPW is an SA with several shareholders; EKOENERGIA SILESIA names it as
    # its owner, so it goes public with it rather than on its own evidence.
    public = public_after(
        [
            owned("0000247533", SA),
            owned("0000408185", SPZOO, wspolnicy=[GPW]),
        ],
        regon_public={"0000247533"},
    )

    assert public == {"0000247533", "0000408185"}


# ─── an owner outside KRS, known by its REGON ──────────────
#
# The register names an owner with no KRS number by its REGON. Where REGON's own
# ownership code puts that owner in the public sector, the company is public,
# whatever the owner is called.

# 92.51% of Wodociągi i Kanalizacja-Zgierz. Not in KRS; REGON files it under
# 133, mixed with a public majority. The city's own 7.49% is under the 10% a
# spółka z o.o. has to list.
ZGIERSKA_SPOLKA_WODNA = {
    "nazwa": "ZGIERSKA SPÓŁKA WODNA",
    "identyfikator": {"regon": "47158565900000"},
    "krs": {"krs": "0000000000"},
    "posiadaneUdzialy": "45.351 UDZIAŁÓW O ŁACZNEJ WARTOŚCI NOMINALNEJ "
    "56.688.750,00 ZŁOTYCH",
    "czyPosiadaCaloscUdzialow": False,
}
WODOCIAGI_ZGIERZ = "0000046134"


def test_an_owner_regon_calls_public_makes_the_company_public():
    company = company_from_api_krs(
        NO_POSTAL_CODES,
        NO_TERYT,
        owned(WODOCIAGI_ZGIERZ, SPZOO, wspolnicy=[ZGIERSKA_SPOLKA_WODNA]),
        public_owner_regons=frozenset({"471585659"}),
    )

    assert company is not None
    assert company.is_public
    # Nothing to draw an edge to: no KRS number, no region
    assert company.parents == []


def test_an_owner_regon_does_not_know_is_not_public():
    company = company_from_api_krs(
        NO_POSTAL_CODES,
        NO_TERYT,
        owned(WODOCIAGI_ZGIERZ, SPZOO, wspolnicy=[ZGIERSKA_SPOLKA_WODNA]),
        public_owner_regons=frozenset({"000001583"}),
    )

    assert company is not None
    assert not company.is_public


#: Uniwersytet Medyczny im. Karola Marcinkowskiego w Poznaniu, as the register
#: names it as the owner of UCTTM (0000369095): no KRS number, no REGON.
UM_POZNAN = {
    "nazwa": "UNIWERSYTET MEDYCZNY IM. KAROLA MARCINKOWSKIEGO W POZNANIU",
    "posiadaneUdzialy": "100 UDZIAŁÓW O ŁĄCZNEJ WARTOŚCI 5.000,00 ZŁ",
    "czyPosiadaCaloscUdzialow": True,
}
UM_POZNAN_NAME = "UNIWERSYTET MEDYCZNY IM. KAROLA MARCINKOWSKIEGO W POZNANIU"


def test_an_owner_named_with_no_regon_is_public_by_its_catalogue_name():
    company = company_from_api_krs(
        NO_POSTAL_CODES,
        NO_TERYT,
        owned("0000369095", SPZOO, wspolnicy=[UM_POZNAN]),
        public_owner_names=frozenset({public_name_key(UM_POZNAN_NAME)}),
    )

    assert company is not None
    assert company.is_public
    assert company.parents == []


def test_a_name_is_not_read_where_the_register_gives_a_regon():
    """The REGON answers, and here the code says nothing public about it."""
    with_regon = {**UM_POZNAN, "identyfikator": {"regon": "12345678900000"}}
    company = company_from_api_krs(
        NO_POSTAL_CODES,
        NO_TERYT,
        owned("0000369095", SPZOO, wspolnicy=[with_regon]),
        public_owner_names=frozenset({public_name_key(UM_POZNAN_NAME)}),
    )

    assert company is not None
    assert not company.is_public


def test_an_owner_with_a_krs_number_is_followed_not_read_by_its_regon():
    """Its own odpis says who owns it, and that outranks REGON's code."""
    gpw = {**GPW, "identyfikator": {"regon": "24071508100000"}}
    company = company_from_api_krs(
        NO_POSTAL_CODES,
        NO_TERYT,
        owned("0000408185", SPZOO, wspolnicy=[gpw]),
        public_owner_regons=frozenset({"240715081"}),
    )

    assert company is not None
    assert not company.is_public
    assert [p.krs for p in company.parents] == ["0000247533"]


def test_the_pipeline_reads_owners_by_the_public_regons_it_was_given():
    odpis = owned(WODOCIAGI_ZGIERZ, SPZOO, wspolnicy=[ZGIERSKA_SPOLKA_WODNA])

    assert public_after([odpis], regon_public=set()) == set()
    assert public_after(
        [odpis], regon_public=set(), public_owner_regons=frozenset({"471585659"})
    ) == {WODOCIAGI_ZGIERZ}


def test_a_subsidiary_inherits_what_an_owners_regon_said():
    # A spin-off of a public university, and the company the spin-off owns
    university = {
        "nazwa": "POLITECHNIKA ŁÓDZKA",
        "identyfikator": {"regon": "00000158300000"},
        "krs": {"krs": "0000000000"},
    }
    spin_off = {"nazwa": "TULVENTURE SP. Z O.O.", "krs": {"krs": "0000333386"}}
    public = public_after(
        [
            owned("0000333386", SPZOO, wspolnicy=[university]),
            owned("0000000777", SPZOO, wspolnicy=[spin_off]),
        ],
        regon_public=set(),
        public_owner_regons=frozenset({"000001583"}),
    )

    assert public == {"0000333386", "0000000777"}


# ─── a company REGON files as public under its own identifiers ─
#
# The catalogue's KRS column is where `REGON_PUBLIC_OWNERSHIP` looks; a company
# converted under a new KRS number keeps its REGON and NIP, and the catalogue
# lists the successor's number against them.


# ZESPÓŁ ZAKŁADÓW OPIEKI ZDROWOTNEJ W OSTRZESZOWIE, an SPZOZ struck off when it
# became Ostrzeszowskie Centrum Zdrowia sp. z o.o. (0000581206), whose
# catalogue row carries its REGON under code 113.
def zzoz_ostrzeszow() -> KrsCompany:
    return KrsCompany(krs="0000001894", regon="000310255")


def public_by_identity(*companies: KrsCompany, on_record=()) -> set[str]:
    pipeline = CompaniesKRS()
    pipeline.public_regons = frozenset({"000310255"})
    pipeline.public_nips = frozenset({"5250008519"})
    for company in companies:
        pipeline.add_company(company)
    pipeline.owner_on_record.update(on_record)
    return pipeline.compute_public_krss({})


def test_a_company_whose_own_regon_regon_calls_public_is_public():
    assert public_by_identity(zzoz_ostrzeszow()) == {"0000001894"}


def test_a_14_digit_regon_is_read_as_its_entity():
    company = KrsCompany(krs="0000001894", regon="00031025500000")

    assert public_by_identity(company) == {"0000001894"}


def test_a_company_whose_own_nip_regon_calls_public_is_public():
    # Instytut Mechanizacji Budownictwa i Górnictwa Skalnego: the Łukasiewicz
    # institute that took it over kept its NIP, under a new REGON.
    company = KrsCompany(krs="0000043477", regon="000047728", nip="5250008519")

    assert public_by_identity(company) == {"0000043477"}


def test_an_owner_on_record_outranks_the_code_here_too():
    assert public_by_identity(zzoz_ostrzeszow(), on_record={"0000001894"}) == set()


def test_a_known_parent_outranks_the_code_too():
    company = zzoz_ostrzeszow()
    company.parents.append(Owner(krs="0000000777", teryt=None))

    assert public_by_identity(company) == set()


def test_the_identity_is_given_as_the_source():
    pipeline = CompaniesKRS()
    pipeline.public_regons = frozenset({"000310255"})
    pipeline.add_company(zzoz_ostrzeszow())
    pipeline.compute_public_krss({})

    [company] = pipeline.build_output({})

    assert Source("hardcoded", reason=REGON_PUBLIC_IDENTITY) in company.sources


# ─── an owner the register names by REGON instead of KRS ───


def with_regon(odpis: dict, regon: str) -> dict:
    """`odpis` with the company's own REGON in it, as the register gives it."""
    podmiot = odpis["odpis"]["dane"]["dzial1"]["danePodmiotu"]
    podmiot["identyfikatory"] = {"regon": regon}
    return odpis


WEGLOKOKS = "0000095342"
# "WĘGLOKOKS" S.A., written into Biuro Centrum's odpis without its KRS number
WEGLOKOKS_BY_REGON = {
    "nazwa": '"WĘGLOKOKS" SPÓŁKA AKCYJNA',
    "identyfikator": {"regon": "27188356400000"},
    "krs": {"krs": "0000000000"},
}


def test_an_owner_named_by_its_regon_is_the_company_with_that_regon():
    biuro_centrum = owned("0000087037", SPZOO, wspolnicy=[WEGLOKOKS_BY_REGON])
    public = public_after(
        [with_regon(owned(WEGLOKOKS, SA), "271883564"), biuro_centrum],
        regon_public={WEGLOKOKS},
    )

    assert public == {WEGLOKOKS, "0000087037"}


def test_a_regon_two_live_companies_share_draws_no_edge():
    # Both public, so an edge to either would show
    biuro_centrum = owned("0000087037", SPZOO, wspolnicy=[WEGLOKOKS_BY_REGON])
    public = public_after(
        [
            with_regon(owned(WEGLOKOKS, SA), "271883564"),
            with_regon(owned("0000000099", SA), "27188356400000"),
            biuro_centrum,
        ],
        regon_public={WEGLOKOKS, "0000000099"},
    )

    assert public == {WEGLOKOKS, "0000000099"}


def test_a_regon_a_struck_off_company_shares_is_its_successors():
    # The predecessor is public too: only the successor may be picked
    biuro_centrum = owned("0000087037", SPZOO, wspolnicy=[WEGLOKOKS_BY_REGON])
    pipeline_public = public_after(
        [
            with_regon(owned(WEGLOKOKS, SA), "271883564"),
            with_regon(owned("0000000099", SA), "27188356400000"),
            biuro_centrum,
        ],
        regon_public={"0000000099"},
        struck_off=(WEGLOKOKS,),
    )

    assert pipeline_public == {"0000000099", "0000087037"}


def test_krs_by_regon_answers_once_per_entity():
    pairs = [("271883564", "A"), ("27188356400000", "B"), ("273716184", "C")]

    assert krs_by_regon(pairs)["273716184"] == "C"
    assert "271883564" not in krs_by_regon(pairs)
    assert krs_by_regon(pairs, struck_off={"A"})["271883564"] == "B"


def test_a_company_is_not_its_own_owner_by_regon():
    data = with_regon(
        owned("0000087037", SPZOO, wspolnicy=[WEGLOKOKS_BY_REGON]), "271883564"
    )
    pipeline = CompaniesKRS()
    pipeline.teryt = NO_TERYT  # type: ignore[assignment]
    pipeline.jst_index = None
    pipeline.process_api_krs_blob("api-krs", data, NO_POSTAL_CODES)

    assert pipeline.add_owners_by_regon() == 0


def test_a_fund_is_read_as_the_company_holding_its_certificates():
    # MDR Katowice, all of it the PFR housing fund's
    fund = {
        "nazwa": "FUNDUSZ SEKTORA MIESZKAŃ DLA ROZWOJU FUNDUSZ INWESTYCYJNY "
        "ZAMKNIĘTY AKTYWÓW NIEPUBLICZNYCH",
        "identyfikator": {"regon": "36369246500000"},
        "krs": {"krs": "0000000000"},
    }
    public = public_after(
        [owned("0000466256", SA), owned("0000689614", SPZOO, wspolnicy=[fund])],
        regon_public={"0000466256"},
    )

    assert public == {"0000466256", "0000689614"}


# ─── an owner entered under the company's own KRS number ────

BEST_LEASING = "0000091137"
VITRA_TRADE = "0000465110"


def entered_as(krs: str, nazwa: str, regon: str) -> dict:
    return {"nazwa": nazwa, "identyfikator": {"regon": regon}, "krs": {"krs": krs}}


def test_a_company_does_not_own_itself_through_its_own_shares():
    own = entered_as(BEST_LEASING, f'"BEST LEASING" {SPZOO}', "19134472500000")
    odpis = owned(BEST_LEASING, SPZOO, wspolnicy=[own])
    company = company_from_api_krs(NO_POSTAL_CODES, NO_TERYT, odpis)

    assert company is not None
    assert company.parents == []
    assert not company.is_public
    assert not names_an_owner(odpis)


def test_an_owner_entered_under_the_company_s_number_is_read_by_its_name():
    # KOWR, which has no KRS number, holds all of VITRA TRADE
    kowr = entered_as(
        VITRA_TRADE, "KRAJOWY OŚRODEK WSPARCIA ROLNICTWA", "36784953800000"
    )
    company = company_from_api_krs(
        NO_POSTAL_CODES, NO_TERYT, owned(VITRA_TRADE, SPZOO, wspolnicy=[kowr])
    )

    assert company is not None
    assert company.parents == [Owner(krs=None, teryt=KOWR)]
    assert company.is_public


def test_an_owner_entered_under_the_company_s_number_is_joined_by_its_regon():
    weglokoks = {**WEGLOKOKS_BY_REGON, "krs": {"krs": "0000087037"}}
    public = public_after(
        [
            with_regon(owned(WEGLOKOKS, SA), "271883564"),
            owned("0000087037", SPZOO, wspolnicy=[weglokoks]),
        ],
        regon_public={WEGLOKOKS},
    )

    assert public == {WEGLOKOKS, "0000087037"}


def test_a_feed_that_lists_a_company_under_itself_draws_no_edge():
    pipeline = CompaniesKRS()
    pipeline.add_company(KrsCompany(krs=BEST_LEASING))
    pipeline.add_relation(BEST_LEASING, BEST_LEASING)

    company = pipeline.companies[BEST_LEASING]
    assert company.parents == []
    assert company.children == []


# ─── the Treasury's stakes, as Prokuratoria lists them ─────


def test_a_company_on_the_treasury_list_is_public_whatever_its_odpis_names():
    # POLCARGO GROUP: the Treasury's 9.09% is under the 10% the register lists,
    # so its odpis names only private owners.
    pipeline = CompaniesKRS()
    pipeline.treasury_stakes = {"5861034090": "9.09"}
    pipeline.add_company(KrsCompany(krs="0000185947", nip="586-103-40-90"))
    pipeline.owner_on_record.add("0000185947")

    assert pipeline.compute_public_krss({}) == {"0000185947"}
    [company] = pipeline.build_output({})
    assert Source("hardcoded", reason=TREASURY_STAKE) in company.sources


def test_a_company_off_the_treasury_list_is_not_public_by_it():
    pipeline = CompaniesKRS()
    pipeline.treasury_stakes = {"5861034090": "9.09"}
    pipeline.add_company(KrsCompany(krs="0000000001", nip="1234567890"))

    assert pipeline.compute_public_krss({}) == set()


def test_a_company_on_the_treasury_list_carries_the_treasury_s_share():
    """What files it under Skarb Państwa (`entities.company_categories`)."""
    pipeline = CompaniesKRS()
    pipeline.treasury_stakes = {"5861034090": "9.09"}
    pipeline.add_company(KrsCompany(krs="0000185947", nip="586-103-40-90"))
    pipeline.add_company(KrsCompany(krs="0000000001", nip="1234567890"))
    pipeline.add_company(KrsCompany(krs="0000000002"))

    pipeline.compute_public_krss({})

    listed = {krs: c.treasury_share for krs, c in pipeline.companies.items()}
    assert listed == {"0000185947": "9.09", "0000000001": None, "0000000002": None}


def test_a_listed_company_says_who_holds_the_treasury_s_share():
    kowr = Owner(None, KOWR, share=100.0)
    pipeline = CompaniesKRS()
    pipeline.treasury_stakes = {"5372382083": "100"}
    pipeline.treasury_owners = {"5372382083": [kowr]}
    pipeline.add_company(KrsCompany(krs="0000185947", nip="586-103-40-90"))
    pipeline.add_company(KrsCompany(krs="0000109401", nip="5372382083"))

    pipeline.compute_public_krss({})

    listed = {krs: c.treasury_owners for krs, c in pipeline.companies.items()}
    assert listed == {"0000185947": [], "0000109401": [kowr]}


def test_a_companys_sources_are_listed_in_the_same_order_every_run():
    """They are collected in a set, which iterates differently every run."""

    class Hardcoded:
        sources = ["gmina"]

    pipeline = CompaniesKRS()
    pipeline.add_company(KrsCompany(krs="0000184990"))
    pipeline.company_sources["0000184990"] = {
        Source("wiki"),
        Source("rejestr-io", source_krs="0000019874"),
        Source("api-krs", source_krs="0000184990"),
    }

    [company] = pipeline.build_output({"0000184990": Hardcoded()})

    assert company.sources == [
        Source("api-krs", source_krs="0000184990"),
        Source("hardcoded", reason="gmina"),
        Source("rejestr-io", source_krs="0000019874"),
        Source("wiki"),
    ]
