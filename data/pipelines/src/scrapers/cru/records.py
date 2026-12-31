"""Turning the contracts register's JSON into `CruUmowa` records.

Pure functions: `build_umowa` takes a contract's details as the register gives
them, `build_stub` a row of a listing, for one whose details have not come yet.
"""

import re
import typing

from entities.cru import CruNiejawnosc, CruStrona, CruUmowa, CruZmiana

#: The register writes every date as `20.07.2026`.
_DDMMYYYY = re.compile(r"^(\d{2})\.(\d{2})\.(\d{4})$")

#: `CruUmowa.zrodlo`: what a record was built from, and so how much of it is
#: filled in. Readers of the output go by these two words.
ZRODLO_UMOWA = "umowa"
ZRODLO_WYNIK = "wynik"


def regon9(regon: str | None) -> str | None:
    """The 9-digit stem that identifies the legal entity.

    A 14-digit REGON identifies a local unit; its first 9 digits are the parent
    entity, which is what other registers key on.
    """
    if regon is None:
        return None
    return regon[:9] if len(regon) == 14 else regon


def to_iso_date(value: str | None) -> tuple[str | None, str | None]:
    """`DD.MM.YYYY` to ISO, returning `(iso, unparsed_original)`.

    Never raises and never drops the value: an amendment with a malformed date
    is still an amendment, so a failure keeps the original text in the second
    slot for whoever looks later.
    """
    if value is None:
        return None, None
    match = _DDMMYYYY.match(value.strip())
    if match is None:
        return None, value
    day, month, year = match.groups()
    return f"{year}-{month}-{day}", None


def _date(value: str | None) -> str | None:
    """ISO, or the register's own text where it is no date."""
    iso, unparsed = to_iso_date(value)
    return iso or unparsed


def _amount(value: float | None) -> float | None:
    """A sum in PLN. A whole one comes as an integer.

    float64 holds every value in the register exactly - the largest is ~1.1e9 -
    and Decimal would not survive the JSON round trip anyway.
    """
    return None if value is None else float(value)


def build_niejawnosc(raw: typing.Any) -> CruNiejawnosc | None:
    """The object the register puts where it withholds a value.

    Anything but an object is a change of the schema, which should be heard of
    rather than kept as something nobody can read.
    """
    if raw is None:
        return None
    if not isinstance(raw, dict):
        raise ValueError(
            f"niejawnosc was {type(raw).__name__}, expected object: {raw!r}"
        )
    return CruNiejawnosc(
        zakres=raw.get("zakres"),
        podstawa=raw.get("podstawa"),
        komentarz=raw.get("komentarz"),
        organ_lub_osoba_wylaczajaca=raw.get("organLubOsobaWylaczajaca"),
    )


def build_zmiany(raw: list[dict] | None) -> list[CruZmiana]:
    zmiany = []
    for item in raw or []:
        iso, unparsed = to_iso_date(item.get("dataZmiany"))
        zmiany.append(
            CruZmiana(
                rodzaj_zmiany=item.get("rodzajZmiany"),
                data_zmiany=iso,
                data_zmiany_raw=unparsed,
                komentarz=item.get("komentarz"),
            )
        )
    return zmiany


def build_strona(raw: dict, kolejnosc: int) -> CruStrona:
    adres = raw.get("daneAdresowe") or {}
    return CruStrona(
        kolejnosc=kolejnosc,
        rodzaj=raw.get("rodzaj"),
        nazwa=raw.get("nazwa"),
        imie=raw.get("imie"),
        nazwisko=raw.get("nazwisko"),
        nip=raw.get("nip"),
        regon=raw.get("regon"),
        regon9=regon9(raw.get("regon")),
        kraj=raw.get("kraj"),
        czy_konsorcjum=raw.get("czyKonsorcjum"),
        ulica=adres.get("ulica"),
        numer_nieruchomosci=adres.get("numerNieruchomosci"),
        numer_lokalu=adres.get("numerLokalu"),
        kod_pocztowy=adres.get("kodPocztowy"),
        miejscowosc=adres.get("miejscowosc"),
        gmina_miasto_dzielnica=adres.get("gminaMiastoDzielnica"),
        powiat=adres.get("powiat"),
        wojewodztwo=adres.get("wojewodztwo"),
        niejawnosc=build_niejawnosc(raw.get("niejawnoscStrony")),
    )


def is_osoba_fizyczna(strona: CruStrona) -> bool:
    """A named private individual rather than an organisation.

    CRU gives these a personal name and no identifiers at all. They are
    personal data, they cannot be resolved against a company register, and
    matching them by name alone would be reckless -- so they get flagged once
    here and can be filtered on downstream.
    """
    if strona.imie or strona.nazwisko:
        return True
    return bool(strona.rodzaj and "fizyczn" in strona.rodzaj.lower())


def identyfikatory(strony: typing.Iterable[CruStrona]) -> list[str]:
    """Every distinct NIP/REGON on the contract, sorted for a stable output."""
    found = set()
    for strona in strony:
        for value in (strona.nip, strona.regon, strona.regon9):
            if value:
                found.add(value)
    return sorted(found)


def _last_change(body: dict) -> str | None:
    """The day the contract's last change was published.

    In September 2026 the register still called it `dataModyfikacji`, and gave a
    contract that never changed the day it was published.
    """
    if "dataModyfikacji" not in body:
        return body.get("dataPublikacjiOstatniejZmiany")
    day = body["dataModyfikacji"]
    changed = body.get("zmianyUmowy") or day != body.get("dataPublikacji")
    return day if changed else None


def build_umowa(body: dict, read_at: str) -> CruUmowa:
    """A contract, from the register's answer about it."""
    dane = body.get("podstawoweDane") or {}
    okres = body.get("okresObowiazywania") or {}
    szczegoly = body.get("szczegolyUmowy") or {}
    strony = [
        build_strona(raw, n) for n, raw in enumerate(body.get("stronyUmowy") or [])
    ]
    zamawiajacy = strony[0] if strony else None
    return CruUmowa(
        id_umowy=body["idUmowy"],
        zrodlo=ZRODLO_UMOWA,
        status_umowy=dane.get("statusUmowy"),
        numer_umowy=dane.get("numerUmowy"),
        brak_numeru_umowy=dane.get("brakNumeruUmowy"),
        data_zawarcia_umowy=_date(dane.get("dataZawarciaUmowy")),
        data_zakonczenia_umowy=_date(dane.get("dataZakonczeniaUmowy")),
        umowa_na_czas_nieoznaczony=okres.get("umowaNaCzasNieoznaczony"),
        okres=okres.get("okres"),
        przedmiot_umowy=szczegoly.get("przedmiotUmowy"),
        wartosc_przedmiotu=_amount(szczegoly.get("wartoscPrzedmiotu")),
        opis_wartosci_przedmiotu=szczegoly.get("opisWartosciPrzedmiotu"),
        finansowana_ze_srodkow=body.get("finansowanaZeSrodkow"),
        niejawnosc_przedmiotu=build_niejawnosc(szczegoly.get("niejawnoscPrzedmiotu")),
        niejawnosc_wartosci_przedmiotu=build_niejawnosc(
            szczegoly.get("niejawnoscWartosciPrzedmiotu")
        ),
        zmiany_umowy=build_zmiany(body.get("zmianyUmowy")),
        zamawiajacy_nazwa=zamawiajacy.nazwa if zamawiajacy else None,
        zamawiajacy_nip=zamawiajacy.nip if zamawiajacy else None,
        zamawiajacy_regon=zamawiajacy.regon if zamawiajacy else None,
        zamawiajacy_regon9=zamawiajacy.regon9 if zamawiajacy else None,
        liczba_stron=len(strony),
        ma_osobe_fizyczna=any(is_osoba_fizyczna(s) for s in strony),
        identyfikatory=identyfikatory(strony),
        strony=strony,
        data_publikacji=_date(body.get("dataPublikacji")),
        data_modyfikacji=_date(_last_change(body)),
        zaimportowano=read_at,
    )


def build_stub(row: dict, listed_at: str) -> CruUmowa:
    """A contract the register listed, whose details have not come yet.

    The listing still says who spent how much on what, so dropping these would
    understate total spend. They are marked `zrodlo="wynik"` and have no
    parties, which makes `strony == []` unambiguous: not "a contract with no
    parties" but "we were never shown them".
    """
    regon = row.get("regon")
    return CruUmowa(
        id_umowy=row["idUmowy"],
        zrodlo=ZRODLO_WYNIK,
        status_umowy=row.get("statusUmowy"),
        data_zawarcia_umowy=_date(row.get("dataZawarciaUmowy")),
        data_zakonczenia_umowy=_date(row.get("dataZakonczeniaUmowy")),
        przedmiot_umowy=row.get("przedmiotUmowy"),
        wartosc_przedmiotu=_amount(row.get("wartoscPrzedmiotuUmowy")),
        zamawiajacy_nazwa=row.get("nazwa"),
        zamawiajacy_regon=regon,
        zamawiajacy_regon9=regon9(regon),
        identyfikatory=identyfikatory([CruStrona(regon=regon, regon9=regon9(regon))]),
        zaimportowano=listed_at,
    )
