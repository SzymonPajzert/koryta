"""One-off: the contracts a database mirror of the register had read, as the job's log.

Until this job, a crawler outside our machines read the register into a
PostgreSQL, and `CruUmowy` was built from a dump of it. The register limits how
fast it gives out details, so the 807,006 contracts of the dump of 2026-09-27
are weeks of asking that need not be done again. A contract changed since is
listed as changed, and read again like any other.

    python -m jobs.rejestr_umow.import_mirror dump.sql.gz --to-dir /tmp/register-log
    python -m jobs.rejestr_umow.import_mirror dump.sql.gz --to-bucket

A contract the log already has an answer about from that day or later is left
out, so a newer dump can be imported after an older one. Writing to the bucket
is permanent from predator, whose service account cannot delete, so look at what
goes to a directory first.
"""

# TODO remove it once the backlog is read.

import argparse
import gzip
import json
import re
import typing
from collections.abc import Iterator, Mapping
from datetime import datetime
from functools import partial
from pathlib import Path

from conductor import setup_context
from jobs.krs_register_owners.log import ResponseLog
from scrapers.cru.register import DETAILS, STATUS_OK, DetailRead, read_known
from stores.storage import Client, warsaw_tz

#: Contracts per part, some 700 kB.
FLUSH_EVERY = 5_000

type Row = dict[str, str | None]

_COPY = re.compile(r"^COPY public\.(\w+) \(([^)]*)\) FROM stdin;$")
_ESCAPED = re.compile(r"\\(.)")
_UNESCAPED = {"b": "\b", "f": "\f", "n": "\n", "r": "\r", "t": "\t", "v": "\v"}


def rows(dump: Path, table: str) -> Iterator[Row]:
    """A table's rows out of a gzipped plain-SQL `pg_dump`."""
    # Lines end in "\n" alone: a value can hold a carriage return.
    with gzip.open(dump, "rt", encoding="utf-8", newline="\n") as lines:
        columns: list[str] | None = None
        for line in lines:
            line = line.rstrip("\n")
            if columns is None:
                if (match := _COPY.match(line)) and match[1] == table:
                    columns = match[2].split(", ")
            elif line == "\\.":
                return
            else:
                yield dict(zip(columns, map(_value, line.split("\t")), strict=True))


def _value(field: str) -> str | None:
    if field == "\\N":
        return None
    return _ESCAPED.sub(lambda m: _UNESCAPED.get(m[1], m[1]), field)


def _bool(value: str | None) -> bool | None:
    return None if value is None else value == "t"


def _date(value: str | None) -> str | None:
    """2026-07-20 as the register writes it, 20.07.2026."""
    return None if value is None else ".".join(reversed(value.split("-")))


def _json(value: str | None) -> typing.Any:
    return None if value is None else json.loads(value)


def party(row: Row) -> dict:
    return {
        "kraj": row["kraj"],
        "rodzaj": row["rodzaj"],
        "nazwa": row["nazwa"],
        "nip": row["nip"],
        "regon": row["regon"],
        "imie": row["imie"],
        "nazwisko": row["nazwisko"],
        "czyKonsorcjum": _bool(row["czy_konsorcjum"]),
        "daneAdresowe": {
            "ulica": row["ulica"],
            "numerNieruchomosci": row["numer_nieruchomosci"],
            "numerLokalu": row["numer_lokalu"],
            "wojewodztwo": row["wojewodztwo"],
            "powiat": row["powiat"],
            "gminaMiastoDzielnica": row["gmina_miasto_dzielnica"],
            "miejscowosc": row["miejscowosc"],
            "kodPocztowy": row["kod_pocztowy"],
        },
        "niejawnoscStrony": _json(row["niejawnosc_strony"]),
    }


def contract(row: Row, parties: list[dict]) -> dict:
    """The answer the mirror flattened, in the shape the register gave it."""
    value = row["wartosc_przedmiotu"]
    return {
        "idUmowy": row["id_umowy"],
        "podstawoweDane": {
            "statusUmowy": row["status_umowy"],
            "numerUmowy": row["numer_umowy"],
            "brakNumeruUmowy": _bool(row["brak_numeru_umowy"]),
            "dataZawarciaUmowy": _date(row["data_zawarcia_umowy"]),
            "dataZakonczeniaUmowy": _date(row["data_zakonczenia_umowy"]),
        },
        "okresObowiazywania": {
            "umowaNaCzasNieoznaczony": _bool(row["umowa_na_czas_nieoznaczony"]),
            "okres": row["okres"],
        },
        "szczegolyUmowy": {
            "przedmiotUmowy": row["przedmiot_umowy"],
            "niejawnoscPrzedmiotu": _json(row["niejawnosc_przedmiotu"]),
            "wartoscPrzedmiotu": None if value is None else float(value),
            "niejawnoscWartosciPrzedmiotu": _json(
                row["niejawnosc_wartosci_przedmiotu"]
            ),
            "opisWartosciPrzedmiotu": row["opis_wartosci_przedmiotu"],
        },
        "stronyUmowy": parties,
        "finansowanaZeSrodkow": _bool(row["finansowana_ze_srodkow"]),
        "zmianyUmowy": _json(row["zmiany_umowy"]),
        "dataPublikacji": _date(row["data_publikacji"]),
        "dataModyfikacji": _date(row["data_modyfikacji"]),
    }


def reads(dump: Path, run: str, known: Mapping[str, str]) -> Iterator[DetailRead]:
    """The dump's contracts, in the order the mirror read them, but for those
    `known` has an answer about from that day or later."""
    parties: dict[str, list[tuple[int, dict]]] = {}
    for row in rows(dump, "strona_umowy"):
        place = int(row["id"] or 0)  # the order the register gave them in
        parties.setdefault(row["id_umowy"] or "", []).append((place, party(row)))
    contracts = sorted(rows(dump, "umowa"), key=lambda row: row["zaimportowano"] or "")
    for row in contracts:
        id_umowy, moment = row["id_umowy"] or "", row["zaimportowano"] or ""
        read_at = datetime.fromisoformat(moment).astimezone(warsaw_tz)
        theirs = sorted(parties.pop(id_umowy, []), key=lambda place: place[0])
        if known.get(id_umowy, "") < read_at.date().isoformat():
            yield DetailRead(
                id_umowy,
                read_at.isoformat(timespec="seconds"),
                STATUS_OK,
                run=run,
                body=contract(row, [body for _, body in theirs]),
            )
    if parties:
        raise ValueError(
            f"{len(parties)} contracts have parties and no row of their own"
        )


def put_in_dir(root: str, name: str, data: bytes) -> str:
    path = Path(root) / name
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("xb") as part:  # written once, as in the bucket
        part.write(data)
    return str(path)


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=(__doc__ or "").split("\n")[0])
    parser.add_argument("dump", type=Path, help="The .sql.gz pg_dump wrote.")
    parser.add_argument(
        "--run",
        default="mirror-2026-09-27",
        help="The name the parts carry: mirror-, and the day of the dump.",
    )
    where = parser.add_mutually_exclusive_group(required=True)
    where.add_argument("--to-dir", help="Write the parts under this directory.")
    where.add_argument(
        "--to-bucket",
        action="store_true",
        help=f"Write the parts to gs://{DETAILS.bucket}/{DETAILS.prefix}.",
    )
    args = parser.parse_args(argv)

    known: Mapping[str, str] = {}
    if args.to_dir:
        put = partial(put_in_dir, args.to_dir)
    else:
        known = read_known(setup_context()[0]).answered
        assert DETAILS.bucket is not None
        put = partial(
            Client().create_object, DETAILS.bucket, content_type="application/gzip"
        )
    log = ResponseLog(put, args.run, FLUSH_EVERY, prefix=DETAILS.prefix)
    for read in reads(args.dump, args.run, known):
        log.add(read)
    log.flush()
    print(f"{log.reads_written} contracts in {len(log.written)} parts")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
