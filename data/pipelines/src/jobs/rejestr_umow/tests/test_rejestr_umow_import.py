"""The mirror's dump, turned back into what the register had answered."""

import gzip

import pytest

from jobs.rejestr_umow.import_mirror import main, reads
from scrapers.cru.records import build_umowa
from scrapers.cru.register import DetailRead

A, B = "aaaaaaaa-0000-4000-8000-000000000001", "bbbbbbbb-0000-4000-8000-000000000002"

#: Two contracts as `pg_dump` writes them, the second read by the mirror first.
#: The buyer of the first comes after its supplier: the ids give the order.
DUMP = rf"""
CREATE TABLE public.umowa (id_umowy uuid NOT NULL);

COPY public.umowa (id_umowy, status_umowy, numer_umowy, brak_numeru_umowy, data_zawarcia_umowy, data_zakonczenia_umowy, umowa_na_czas_nieoznaczony, okres, przedmiot_umowy, niejawnosc_przedmiotu, wartosc_przedmiotu, niejawnosc_wartosci_przedmiotu, opis_wartosci_przedmiotu, finansowana_ze_srodkow, zmiany_umowy, data_publikacji, data_modyfikacji, zaimportowano) FROM stdin;
{A}	Aktywna	NR\\1	f	2026-07-08	\N	f	5 dni	Zakup\tsprzętu\ndrugi wiersz	\N	1500.00	\N	\N	t	[{{"komentarz": "koniec", "dataZmiany": "20.07.2026", "rodzajZmiany": "Inna"}}]	2026-07-24	2026-07-25	2026-07-25 23:16:35.886057+00
{B}	Nieaktywna	\N	t	2026-07-01	2026-07-30	\N	\N	Usługa	\N	\N	{{"zakres": "Wartość umowy", "podstawa": "INNA"}}	\N	\N	[]	2026-07-02	2026-07-02	2026-07-03 08:00:00+00
\.

COPY public.strona_umowy (id, id_umowy, kraj, rodzaj, nazwa, nip, regon, imie, nazwisko, czy_konsorcjum, niejawnosc_strony, ulica, numer_nieruchomosci, numer_lokalu, wojewodztwo, powiat, gmina_miasto_dzielnica, miejscowosc, kod_pocztowy) FROM stdin;
20	{A}	Polska	Przedsiębiorca	FUNDACJA TESTOWA	5361982599	52964557500011	\N	\N	f	\N	\N	\N	\N	\N	\N	\N	\N	\N
10	{A}	Polska	JSFP	URZĄD MIASTA	5360015621	000524832	\N	\N	\N	\N	ul. Długa	41	\N	MAZOWIECKIE	legionowski	Legionowo	Legionowo	05-120
\.
"""  # noqa: E501


@pytest.fixture
def dump(tmp_path):
    path = tmp_path / "dump.sql.gz"
    path.write_bytes(gzip.compress(DUMP.encode()))
    return path


def test_a_contract_comes_back_as_the_register_gave_it(dump):
    second, first = reads(dump, "mirror", {})

    assert (second.id_umowy, first.id_umowy) == (B, A)
    # The mirror's clock was UTC; in Warsaw it was past midnight.
    assert first.read_at == "2026-07-26T01:16:35+02:00"
    umowa = build_umowa(first.body or {}, first.read_at)
    assert umowa.numer_umowy == "NR\\1"
    assert umowa.przedmiot_umowy == "Zakup\tsprzętu\ndrugi wiersz"
    assert (umowa.data_zawarcia_umowy, umowa.wartosc_przedmiotu) == ("2026-07-08", 1500)
    assert (umowa.data_publikacji, umowa.data_modyfikacji) == (
        "2026-07-24",
        "2026-07-25",
    )
    assert umowa.zmiany_umowy[0].data_zmiany == "2026-07-20"
    assert [s.nazwa for s in umowa.strony] == ["URZĄD MIASTA", "FUNDACJA TESTOWA"]
    assert umowa.strony[0].regon == "000524832"
    assert [s.czy_konsorcjum for s in umowa.strony] == [None, False]


def test_what_is_missing_stays_missing(dump):
    second, _ = reads(dump, "mirror", {})

    umowa = build_umowa(second.body or {}, second.read_at)
    assert umowa.brak_numeru_umowy is True
    assert umowa.finansowana_ze_srodkow is None
    assert umowa.wartosc_przedmiotu is None
    assert umowa.niejawnosc_wartosci_przedmiotu is not None
    # Never changed, though the mirror gave it the day it was published.
    assert umowa.data_modyfikacji is None


def test_what_the_log_knows_as_new_is_left_out(dump):
    known = {A: "2026-07-26", B: "2026-07-02"}

    assert [read.id_umowy for read in reads(dump, "mirror", known)] == [B]


def test_the_parts_are_named_by_the_day_of_the_answers(dump, tmp_path):
    assert main([str(dump), "--to-dir", str(tmp_path / "log")]) == 0

    [part] = (tmp_path / "log").rglob("*.gz")
    assert part.parent.name == "date=2026-07-03"
    assert part.name == "mirror-2026-09-27-00000.jsonl.gz"
    lines = gzip.decompress(part.read_bytes()).decode().strip().split("\n")
    assert [DetailRead.from_line(line).id_umowy for line in lines] == [B, A]


def test_a_party_to_no_contract_is_a_broken_dump(tmp_path):
    path = tmp_path / "dump.sql.gz"
    path.write_bytes(gzip.compress(DUMP.replace(f"20\t{A}", "20\tnobody").encode()))

    with pytest.raises(ValueError, match="1 contracts have parties"):
        list(reads(path, "mirror", {}))
