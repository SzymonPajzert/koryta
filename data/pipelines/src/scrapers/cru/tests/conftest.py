"""Answers of the contracts register, as it gave them in December 2026."""

import copy
import gzip
from types import SimpleNamespace

import pytest

from scrapers.cru.register import DETAILS, LISTINGS, DetailRead, Listing
from scrapers.stores.file import DownloadableFile

#: Made up, but for the shape: every key the register sends, nulls included.
CONTRACT = {
    "idUmowy": "aaaaaaaa-0000-4000-8000-000000000001",
    "podstawoweDane": {
        "statusUmowy": "Nieaktywna",
        "numerUmowy": "NR/1/2026",
        "brakNumeruUmowy": False,
        "dataZawarciaUmowy": "08.07.2026",
        "dataZakonczeniaUmowy": None,
    },
    "okresObowiazywania": {"umowaNaCzasNieoznaczony": False, "okres": "5 dni"},
    "szczegolyUmowy": {
        "przedmiotUmowy": "Zakup\tsprzętu drugi wiersz",
        "niejawnoscPrzedmiotu": None,
        "wartoscPrzedmiotu": 1500,
        "niejawnoscWartosciPrzedmiotu": None,
        "opisWartosciPrzedmiotu": None,
    },
    "stronyUmowy": [
        {
            "kraj": "Polska",
            "rodzaj": "JSFP",
            "nazwa": "URZĄD MIASTA LEGIONOWO",
            "nip": "5360015621",
            "regon": "000524832",
            "imie": None,
            "nazwisko": None,
            "czyKonsorcjum": None,
            "daneAdresowe": {
                "ulica": "ul. marsz. Józefa Piłsudskiego",
                "numerNieruchomosci": "41",
                "numerLokalu": None,
                "wojewodztwo": "MAZOWIECKIE",
                "powiat": "legionowski",
                "gminaMiastoDzielnica": "Legionowo",
                "miejscowosc": "Legionowo",
                "kodPocztowy": "05-120",
            },
            "niejawnoscStrony": None,
        },
        {
            "kraj": "Polska",
            "rodzaj": "Przedsiębiorca",
            "nazwa": "FUNDACJA TESTOWA",
            "nip": "5361982599",
            "regon": "52964557500011",
            "imie": None,
            "nazwisko": None,
            "czyKonsorcjum": False,
            "daneAdresowe": None,
            "niejawnoscStrony": None,
        },
    ],
    "finansowanaZeSrodkow": True,
    "zmianyUmowy": None,
    "dataPublikacji": "24.07.2026",
    "dataPublikacjiOstatniejZmiany": None,
}

#: The same contract as a listing shows it.
ROW = {
    "idUmowy": CONTRACT["idUmowy"],
    "nazwa": "URZĄD MIASTA LEGIONOWO",
    "regon": "000524832",
    "dataZawarciaUmowy": "08.07.2026",
    "dataZakonczeniaUmowy": None,
    "wartoscPrzedmiotuUmowy": 1500,
    "przedmiotUmowy": "Zakup\tsprzętu drugi wiersz",
    "statusUmowy": "Aktywna",
}


@pytest.fixture
def contract() -> dict:
    return copy.deepcopy(CONTRACT)


@pytest.fixture
def row() -> dict:
    return copy.deepcopy(ROW)


class Log:
    """The two logs, in memory."""

    def __init__(self):
        self.objects: dict[str, bytes] = {}

    def details(self, run: str, *reads: DetailRead) -> None:
        name = f"{DETAILS.prefix}date={reads[0].read_at[:10]}/{run}-00000.jsonl.gz"
        lines = "".join(read.to_line() + "\n" for read in reads)
        self.objects[name] = gzip.compress(lines.encode())

    def listing(self, kind: str, day: str, run: str, *rows: dict) -> None:
        listing = Listing(kind, day, f"{day}T23:00:00+01:00", run, list(rows))
        assert listing.part_name.startswith(LISTINGS.prefix)
        self.objects[listing.part_name] = listing.to_bytes()

    @property
    def io(self) -> SimpleNamespace:
        def list_files(ref):
            # In no order: the names have to say what came first.
            names = sorted(self.objects, key=lambda name: name[::-1])
            return [
                DownloadableFile(f"gs://bucket/{name}", None)
                for name in names
                if name.startswith(ref.prefix)
            ]

        def read_data(ref):
            data = self.objects[ref.url.removeprefix("gs://bucket/")]
            return SimpleNamespace(read_bytes=lambda: data)

        return SimpleNamespace(list_files=list_files, read_data=read_data)


@pytest.fixture
def log() -> Log:
    return Log()
