"""KBW's delegatury, the terms read, and where each publishes its changes."""

#: Each delegatura's subdomain of kbw.gov.pl, with the TERYT code of the
#: voivodeship its komisarze wyborczy serve.
DELEGATURY: dict[str, str] = {
    "jelenia-gora": "02",
    "legnica": "02",
    "walbrzych": "02",
    "wroclaw": "02",
    "bydgoszcz": "04",
    "torun": "04",
    "wloclawek": "04",
    "biala-podlaska": "06",
    "chelm": "06",
    "lublin": "06",
    "zamosc": "06",
    "gorzow-wielkopolski": "08",
    "zielona-gora": "08",
    "lodz": "10",
    "piotrkow-trybunalski": "10",
    "sieradz": "10",
    "skierniewice": "10",
    "krakow": "12",
    "nowy-sacz": "12",
    "tarnow": "12",
    "ciechanow": "14",
    "ostroleka": "14",
    "plock": "14",
    "radom": "14",
    "siedlce": "14",
    "warszawa": "14",
    "opole": "16",
    "krosno": "18",
    "przemysl": "18",
    "rzeszow": "18",
    "tarnobrzeg": "18",
    "bialystok": "20",
    "lomza": "20",
    "suwalki": "20",
    "gdansk": "22",
    "slupsk": "22",
    "bielsko-biala": "24",
    "czestochowa": "24",
    "katowice": "24",
    "kielce": "26",
    "elblag": "28",
    "olsztyn": "28",
    "kalisz": "30",
    "konin": "30",
    "leszno": "30",
    "pila": "30",
    "poznan": "30",
    "koszalin": "32",
    "szczecin": "32",
}

#: The terms read, by the slug KBW gives each, and the year of the general
#: local election that began it. Decision on 2026-11-29: the three since 2014,
#: the years the BIP declarations look back to.
TERMS: dict[str, int] = {
    "2014-2018": 2014,
    "2018-2024": 2018,
    "2024-2029": 2024,
}

#: The term still running: its pages change as decisions come in.
CURRENT_TERM = "2024-2029"

_SECTION = (
    "/wybory-i-referenda/wybory-samorzadowe-i-referenda-lokalne"
    "/wybory-i-referenda-w-toku-kadencji/kadencja-{term}/zmiany-w-skladach"
)


def host(delegatura: str) -> str:
    return f"{delegatura}.kbw.gov.pl"


def section_path(term: str) -> str:
    """The path of a term's „zmiany w składach” section on any delegatura."""
    return _SECTION.format(term=term)


def section_url(delegatura: str, term: str) -> str:
    return f"https://{host(delegatura)}{section_path(term)}"
