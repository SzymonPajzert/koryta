"""Data classes for the Centralny Rejestr Umów (CRU).

CRU is the Polish central register of public contracts, published at
https://rejestrumow.gov.pl and read from its API by `jobs.rejestr_umow`. The
field names below are Polish, as in the JSON the API returns.

Identifiers here are strings and must stay strings. NIP and REGON both carry
significant leading zeros (``000524832`` is a real REGON), and
``pd.read_json(lines=True)`` without an explicit ``dtype`` turns that into the
integer 524832. ``CruUmowy.dtype`` pins the top-level columns for
``Pipeline.read``; values nested inside ``strony`` survive because pandas does
not look inside a list of dicts. Any hand-rolled read of the output has to pass
``dtype`` itself.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from pathlib import Path
from typing import ClassVar


@dataclass
class CruNiejawnosc:
    """Why a field is withheld from publication.

    CRU may redact a contract's subject, its value, or a party's identity. The
    API then returns an object explaining the legal basis instead of the value.
    """

    zakres: str | None = None
    podstawa: str | None = None
    komentarz: str | None = None
    organ_lub_osoba_wylaczajaca: str | None = None


@dataclass
class CruZmiana:
    """One amendment to a contract, from ``zmianyUmowy``."""

    rodzaj_zmiany: str | None = None
    #: ISO ``YYYY-MM-DD``, as every date here; CRU writes ``DD.MM.YYYY``.
    data_zmiany: str | None = None
    #: The original string, kept only when it did not parse. Never drop an
    #: amendment just because its date is malformed.
    data_zmiany_raw: str | None = None
    komentarz: str | None = None


@dataclass
class CruStrona:
    """One party to a contract, from ``stronyUmowy``.

    A party is either an organisation (``nazwa``, usually with ``nip`` and
    ``regon``) or a named private individual (``imie``/``nazwisko`` and nothing
    else). ``czy_konsorcjum`` is genuinely tri-state: NULL on most rows.
    """

    #: Position within the contract, 0-based, in the order CRU lists them.
    #: Position 0 is the contracting public body.
    kolejnosc: int = 0
    rodzaj: str | None = None
    nazwa: str | None = None
    imie: str | None = None
    nazwisko: str | None = None
    nip: str | None = None
    regon: str | None = None
    #: The 9-digit stem of a 14-digit REGON, which is what identifies the legal
    #: entity; the extra 5 digits identify a local unit of it.
    regon9: str | None = None
    kraj: str | None = None
    czy_konsorcjum: bool | None = None
    ulica: str | None = None
    numer_nieruchomosci: str | None = None
    numer_lokalu: str | None = None
    kod_pocztowy: str | None = None
    miejscowosc: str | None = None
    gmina_miasto_dzielnica: str | None = None
    powiat: str | None = None
    wojewodztwo: str | None = None
    niejawnosc: CruNiejawnosc | None = None


@dataclass
class CruUmowa:
    """One contract with its parties nested.

    One JSONL line per contract rather than per party. A party is meaningless
    without the contract it belongs to, and flattening would repeat every
    contract field across its parties.
    """

    __output_path__: ClassVar[Path] = Path("cru_umowy/cru_umowy.jsonl.tmp")

    id_umowy: str
    #: ``umowa`` when the contract's details were read, ``wynik`` while only the
    #: register's listing names it. A ``wynik`` record carries what the listing
    #: says and has ``strony == []``.
    zrodlo: str

    status_umowy: str | None = None
    numer_umowy: str | None = None
    brak_numeru_umowy: bool | None = None
    data_zawarcia_umowy: str | None = None
    data_zakonczenia_umowy: str | None = None
    umowa_na_czas_nieoznaczony: bool | None = None
    okres: str | None = None
    przedmiot_umowy: str | None = None
    wartosc_przedmiotu: float | None = None
    opis_wartosci_przedmiotu: str | None = None
    finansowana_ze_srodkow: bool | None = None
    niejawnosc_przedmiotu: CruNiejawnosc | None = None
    niejawnosc_wartosci_przedmiotu: CruNiejawnosc | None = None
    zmiany_umowy: list[CruZmiana] = field(default_factory=list)

    #: Denormalised from ``strony[0]``, which is the contracting public body.
    #: Carried at the top level so the common "who spent this" question does
    #: not need the nested array.
    zamawiajacy_nazwa: str | None = None
    zamawiajacy_nip: str | None = None
    zamawiajacy_regon: str | None = None
    zamawiajacy_regon9: str | None = None

    liczba_stron: int = 0
    #: True when any party is a named private individual. One predicate to
    #: filter on: those rows are personal data and are not resolvable to a
    #: company.
    ma_osobe_fizyczna: bool = False
    #: Every distinct NIP/REGON on the contract, sorted. A join key for
    #: matching CRU against KRS-derived company records.
    identyfikatory: list[str] = field(default_factory=list)

    strony: list[CruStrona] = field(default_factory=list)

    data_publikacji: str | None = None
    #: The day its last change was published; None for a contract never changed.
    data_modyfikacji: str | None = None
    #: When the job read it, in Warsaw time.
    zaimportowano: str | None = None
