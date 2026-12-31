"""Building `CruUmowa` records out of the register's answers."""

import pytest

from entities.cru import CruStrona
from scrapers.cru.records import (
    ZRODLO_UMOWA,
    ZRODLO_WYNIK,
    build_stub,
    build_umowa,
    identyfikatory,
    is_osoba_fizyczna,
    regon9,
    to_iso_date,
)

READ_AT = "2026-12-30T03:07:00+01:00"
WITHHELD = {
    "zakres": "Wartość umowy",
    "podstawa": "INNA",
    "komentarz": "test",
    "organLubOsobaWylaczajaca": "Dyrektor",
}


def test_a_contract_is_filled_in_from_every_group(contract):
    umowa = build_umowa(contract, READ_AT)

    assert umowa.id_umowy == contract["idUmowy"]
    assert umowa.zrodlo == ZRODLO_UMOWA
    assert umowa.status_umowy == "Nieaktywna"
    assert umowa.numer_umowy == "NR/1/2026"
    assert umowa.brak_numeru_umowy is False
    assert umowa.data_zawarcia_umowy == "2026-07-08"
    assert umowa.data_zakonczenia_umowy is None
    assert umowa.umowa_na_czas_nieoznaczony is False
    assert umowa.okres == "5 dni"
    assert umowa.przedmiot_umowy == "Zakup\tsprzętu drugi wiersz"
    assert umowa.finansowana_ze_srodkow is True
    assert umowa.data_publikacji == "2026-07-24"
    assert umowa.zaimportowano == READ_AT


def test_a_whole_sum_is_still_a_float(contract):
    """The register sends 1500, not 1500.0, and a column of both is neither."""
    assert repr(build_umowa(contract, READ_AT).wartosc_przedmiotu) == "1500.0"
    contract["szczegolyUmowy"]["wartoscPrzedmiotu"] = 1105491461.90
    assert build_umowa(contract, READ_AT).wartosc_przedmiotu == 1105491461.90


def test_a_contract_never_changed_has_no_changes_and_no_day_of_them(contract):
    """`zmianyUmowy` comes as null then, not as an empty list."""
    umowa = build_umowa(contract, READ_AT)

    assert umowa.zmiany_umowy == []
    assert umowa.data_modyfikacji is None


def test_a_change_has_its_date_in_iso(contract):
    contract["dataPublikacjiOstatniejZmiany"] = "29.12.2026"
    contract["zmianyUmowy"] = [
        {
            "rodzajZmiany": "Wygaśnięcie umowy",
            "dataZmiany": "11.12.2026",
            "komentarz": "Umowa zrealizowana",
        }
    ]

    umowa = build_umowa(contract, READ_AT)

    [zmiana] = umowa.zmiany_umowy
    assert umowa.data_modyfikacji == "2026-12-29"
    assert (zmiana.data_zmiany, zmiana.data_zmiany_raw) == ("2026-12-11", None)
    assert zmiana.rodzaj_zmiany == "Wygaśnięcie umowy"


def test_an_answer_from_september_names_the_last_change_differently(contract):
    del contract["dataPublikacjiOstatniejZmiany"]
    contract["dataModyfikacji"] = contract["dataPublikacji"]

    assert build_umowa(contract, READ_AT).data_modyfikacji is None
    # Changed the day it was published, or corrected later with no word of it.
    changed = {**contract, "zmianyUmowy": [{"dataZmiany": "20.07.2026"}]}
    assert build_umowa(changed, READ_AT).data_modyfikacji == "2026-07-24"
    corrected = {**contract, "dataModyfikacji": "30.07.2026"}
    assert build_umowa(corrected, READ_AT).data_modyfikacji == "2026-07-30"


def test_a_change_with_a_malformed_date_is_still_a_change(contract):
    contract["zmianyUmowy"] = [{"dataZmiany": "2026/07/20", "komentarz": "bez daty"}]

    [zmiana] = build_umowa(contract, READ_AT).zmiany_umowy

    assert (zmiana.data_zmiany, zmiana.data_zmiany_raw) == (None, "2026/07/20")
    assert zmiana.komentarz == "bez daty"


def test_the_parties_keep_the_registers_order(contract):
    """Position 0 is the contracting public body."""
    umowa = build_umowa(contract, READ_AT)

    assert [(s.kolejnosc, s.rodzaj) for s in umowa.strony] == [
        (0, "JSFP"),
        (1, "Przedsiębiorca"),
    ]
    assert umowa.liczba_stron == 2
    assert umowa.zamawiajacy_nazwa == "URZĄD MIASTA LEGIONOWO"
    assert umowa.zamawiajacy_nip == "5360015621"
    assert umowa.zamawiajacy_regon == umowa.zamawiajacy_regon9 == "000524832"


def test_a_party_has_its_address_flat_or_none_at_all(contract):
    buyer, supplier = build_umowa(contract, READ_AT).strony

    assert (buyer.miejscowosc, buyer.kod_pocztowy) == ("Legionowo", "05-120")
    assert buyer.gmina_miasto_dzielnica == "Legionowo"
    assert (supplier.miejscowosc, supplier.kod_pocztowy) == (None, None)


def test_czy_konsorcjum_is_tri_state(contract):
    """None means the register did not say, which is not the same as False."""
    buyer, supplier = build_umowa(contract, READ_AT).strony

    assert buyer.czy_konsorcjum is None
    assert supplier.czy_konsorcjum is False


def test_what_is_withheld_says_why(contract):
    contract["szczegolyUmowy"]["niejawnoscWartosciPrzedmiotu"] = WITHHELD
    contract["stronyUmowy"][1]["niejawnoscStrony"] = WITHHELD

    umowa = build_umowa(contract, READ_AT)

    for niejawnosc in (
        umowa.niejawnosc_wartosci_przedmiotu,
        umowa.strony[1].niejawnosc,
    ):
        assert niejawnosc is not None
        assert niejawnosc.zakres == "Wartość umowy"
        assert niejawnosc.organ_lub_osoba_wylaczajaca == "Dyrektor"
    assert umowa.niejawnosc_przedmiotu is None


def test_a_withheld_value_in_another_shape_is_heard_of(contract):
    contract["szczegolyUmowy"]["niejawnoscPrzedmiotu"] = "tajne"

    with pytest.raises(ValueError, match="expected object"):
        build_umowa(contract, READ_AT)


def test_a_private_person_is_flagged(contract):
    assert build_umowa(contract, READ_AT).ma_osobe_fizyczna is False
    contract["stronyUmowy"][1] = {"rodzaj": "Osoba fizyczna", "imie": "Jan"}
    assert build_umowa(contract, READ_AT).ma_osobe_fizyczna is True


def test_is_osoba_fizyczna_detects_both_shapes():
    assert is_osoba_fizyczna(CruStrona(imie="Jan", nazwisko="Kowalski"))
    assert is_osoba_fizyczna(CruStrona(rodzaj="Osoba fizyczna"))
    assert not is_osoba_fizyczna(CruStrona(rodzaj="JSFP", nazwa="GMINA"))


def test_identifiers_are_strings_each_once_sorted(contract):
    """Every NIP and REGON on the contract, including both REGON forms."""
    assert build_umowa(contract, READ_AT).identyfikatory == [
        "000524832",  # buyer REGON
        "529645575",  # supplier REGON, 9-digit stem
        "52964557500011",  # supplier REGON as published
        "5360015621",  # buyer NIP
        "5361982599",  # supplier NIP
    ]
    assert identyfikatory([CruStrona(nip=None, regon=None)]) == []


def test_regon9_takes_the_stem_of_a_14_digit_regon():
    assert regon9("52964557500011") == "529645575"
    assert regon9("000524832") == "000524832"
    assert regon9(None) is None


def test_a_contract_with_no_parties_is_still_a_contract(contract):
    contract["stronyUmowy"] = None

    umowa = build_umowa(contract, READ_AT)

    assert (umowa.zrodlo, umowa.strony, umowa.liczba_stron) == (ZRODLO_UMOWA, [], 0)
    assert umowa.zamawiajacy_nazwa is None


def test_a_contract_only_listed_has_what_the_listing_says(row):
    stub = build_stub(row, READ_AT)

    assert (stub.zrodlo, stub.strony) == (ZRODLO_WYNIK, [])
    assert stub.zamawiajacy_nazwa == "URZĄD MIASTA LEGIONOWO"
    assert stub.zamawiajacy_regon == "000524832"
    assert stub.identyfikatory == ["000524832"]
    assert (stub.wartosc_przedmiotu, stub.status_umowy) == (1500.0, "Aktywna")
    assert stub.data_zawarcia_umowy == "2026-07-08"


def test_to_iso_date():
    assert to_iso_date("01.02.2026") == ("2026-02-01", None)
    assert to_iso_date("nonsense") == (None, "nonsense")
    assert to_iso_date(None) == (None, None)
