"""The contracts register and the shared cache, as far as the crawler needs them."""

import json
from dataclasses import dataclass, field
from types import SimpleNamespace

import pytest

from scrapers.stores.file import DownloadableFile

PAGE = 50


@dataclass
class Contract:
    id: str
    published: str
    changed: str | None = None
    signed: str = "2026-07-15"
    voivodeship: str = "MAZOWIECKIE"
    value: float | None = 10_000

    def row(self) -> dict:
        return {"idUmowy": self.id, "wartoscPrzedmiotuUmowy": self.value}

    def body(self) -> dict:
        return {
            "idUmowy": self.id,
            "dataPublikacji": self.published,
            "dataPublikacjiOstatniejZmiany": self.changed,
        }


class Answer:
    def __init__(self, status_code: int, data=None, text="", headers=None):
        self.status_code = status_code
        self.data = data
        self.text = text or json.dumps(data)
        self.headers = headers or {}

    def json(self):
        if self.data is None:
            raise ValueError("not JSON")
        return self.data


def _dots(day: str) -> str:
    return day.replace("-", ".")


@dataclass
class Site:
    """rejestrumow.gov.pl as a `requests.Session`."""

    contracts: list[Contract]
    window: int = 10_000
    #: Groups of filters it no longer knows, and so ignores.
    ignores: set[str] = field(default_factory=set)
    #: Ids and paths it has no answer for just now.
    broken: set[str] = field(default_factory=set)
    #: Contracts a page loses, each once.
    slips: set[str] = field(default_factory=set)
    headers: dict = field(default_factory=dict)
    searches: list[dict] = field(default_factory=list)
    asked: list[str] = field(default_factory=list)

    def request(self, method, url, timeout, params=None, json=None):
        path = url.partition("/api-dp/v1")[2]
        if method == "POST":
            return self.search(json, params["offset"], min(params["limit"], PAGE))
        id_umowy = path.removeprefix("/agreement/")
        self.asked.append(id_umowy)
        if id_umowy in self.broken:
            return Answer(503, text="<html>Serwer nie odpowiada</html>")
        for contract in self.contracts:
            if contract.id == id_umowy:
                return Answer(200, contract.body())
        message = "Nie znaleziono umowy o podanym identyfikatorze (UUID)."
        return Answer(400, {"message": message})

    def search(self, filters: dict, offset: int, limit: int) -> Answer:
        self.searches.append(filters)
        if "search" in self.broken:
            return Answer(503, text="<html>Serwer nie odpowiada</html>")
        known = {k: v for k, v in filters.items() if k not in self.ignores}
        found = [c for c in self.contracts if self._matches(c, known)]
        end = min(offset + limit, self.window)
        rows = []
        for contract in found[offset:end]:
            if contract.id in self.slips:
                self.slips.remove(contract.id)
                contract = found[0]  # shown twice, and the one that slipped never
            rows.append(contract.row())
        return Answer(200, {"content": rows, "totalMatchingElements": len(found)})

    @staticmethod
    def _matches(contract: Contract, filters: dict) -> bool:
        def between(day: str | None, group: str, name: str) -> bool:
            ends = filters.get(group, {})
            first, last = ends.get(f"{name}Od"), ends.get(f"{name}Do")
            if not (first or last):
                return True
            return day is not None and (
                (first or "") <= _dots(day) <= (last or "9999.12.31")
            )

        wanted = filters.get("jsfp", {}).get("wojewodztwo")
        return (
            between(contract.published, "menuGlowne", "dataPublikacji")
            and between(contract.signed, "menuGlowne", "dataZawarcia")
            and between(contract.changed, "inne", "dataPublikacjiOstatniejZmiany")
            and wanted in (None, contract.voivodeship)
        )


class Cache:
    """The shared cache: what a run creates, the next one lists and reads.

    A context lists a log once and remembers, as `stores.storage.Client` does,
    so what a run writes it never sees by listing again.
    """

    def __init__(self):
        self.objects: dict[str, bytes] = {}

    def create(self, name: str, data: bytes) -> str:
        assert name not in self.objects, f"{name} written twice"
        self.objects[name] = data
        return name

    @property
    def ctx(self):
        listed: dict[str, list[DownloadableFile]] = {}

        def list_files(ref):
            if ref.prefix not in listed:
                listed[ref.prefix] = [
                    DownloadableFile(
                        f"gs://bucket/{name}", name.replace("/", "."), size=len(data)
                    )
                    for name, data in self.objects.items()
                    if name.startswith(ref.prefix)
                ]
            return listed[ref.prefix]

        def read_data(ref):
            data = self.objects[ref.url.removeprefix("gs://bucket/")]
            return SimpleNamespace(read_bytes=lambda: data)

        return SimpleNamespace(
            io=SimpleNamespace(list_files=list_files, read_data=read_data)
        )


@pytest.fixture
def cache() -> Cache:
    return Cache()
