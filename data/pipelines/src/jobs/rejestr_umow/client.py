"""Asking rejestrumow.gov.pl, one request at a time.

The API is the one the register's own site calls. Its field names come from that
site's code (2026-12-31); there is no published description.

It limits how often it may be asked, and does not say how often that is. On
2026-12-31 contract details asked for every 0.3 s were refused after some thirty
requests, with HTTP 429 "Przekroczono limit żądań" or a page of its CDN, for 20 to
40 s at a time; every 1 s, after 14; every 4.5 s, 50 of 50 came. Searches came
every second, 139 of 139. Those are the paces below. A refusal is waited out, and
the crawler never tries to pass for anything but itself.
"""

import time
import typing
from collections.abc import Callable
from dataclasses import dataclass

import requests

from scrapers.common.fetch import DEFAULT_UA

API = "https://rejestrumow.gov.pl/api-dp/v1"

#: Contracts on a page of a listing. The register gives no more, whatever it is
#: asked for.
PAGE = 50

#: Seconds from the start of a request to the start of the next one, for the two
#: kinds there are.
SEARCH_EVERY = 1.0
DETAILS_EVERY = 4.5

#: Tries per request, and the seconds waited after each that failed.
ATTEMPTS = 3
WAITS = (20, 60)
TIMEOUT = 30
#: The longest a `Retry-After` is waited out.
LONGEST_WAIT = 300

#: What the register says, with HTTP 400, about an id it does not hold.
NOT_FOUND = "Nie znaleziono umowy"


class NoAnswer(RuntimeError):
    """The register did not answer, or not with what was asked for."""


@dataclass
class Page:
    rows: list[dict]
    #: Contracts matching the filters, also past the ones it will page through.
    total: int


class Register:
    def __init__(
        self,
        search_every: float = SEARCH_EVERY,
        details_every: float = DETAILS_EVERY,
        session: requests.Session | None = None,
        before: Callable[[], None] = lambda: None,
        sleep: Callable[[float], None] = time.sleep,
        clock: Callable[[], float] = time.monotonic,
    ):
        self.search_every = search_every
        self.details_every = details_every
        self.session = session or requests.Session()
        self.session.headers.update(
            {"User-Agent": DEFAULT_UA, "Accept": "application/json"}
        )
        #: Called ahead of every request; what it raises ends the run.
        self.before = before
        self.sleep = sleep
        self.clock = clock
        self._next = clock()

    def search(self, filters: dict, offset: int = 0) -> Page:
        """The contracts matching `filters`, a page from `offset` on."""

        def is_page(status: int, data: typing.Any) -> bool:
            return (
                status == 200
                and isinstance(data, dict)
                and isinstance(data.get("content"), list)
                and isinstance(data.get("totalMatchingElements"), int)
            )

        _, data = self._ask(
            is_page,
            self.search_every,
            "POST",
            "/agreements/search",
            params={"offset": offset, "limit": PAGE},
            json=filters,
        )
        return Page(data["content"], data["totalMatchingElements"])

    def details(self, id_umowy: str) -> dict | None:
        """The contract as the register gives it; None if it holds none."""

        def is_contract(status: int, data: typing.Any) -> bool:
            if not isinstance(data, dict):
                return False
            if status in (400, 404):
                return str(data.get("message")).startswith(NOT_FOUND)
            return status == 200 and data.get("idUmowy") == id_umowy

        status, data = self._ask(
            is_contract, self.details_every, "GET", f"/agreement/{id_umowy}"
        )
        return data if status == 200 else None

    def _ask(
        self,
        is_answer: Callable[[int, typing.Any], bool],
        every: float,
        method: str,
        path: str,
        **request: typing.Any,
    ) -> tuple[int, typing.Any]:
        error = ""
        for attempt in range(ATTEMPTS):
            self.before()
            self._wait_for_turn(every)
            wait: float = WAITS[min(attempt, len(WAITS) - 1)]
            try:
                response = self.session.request(
                    method, API + path, timeout=TIMEOUT, **request
                )
            except requests.RequestException as e:
                error = type(e).__name__
            else:
                try:
                    data = response.json()
                except ValueError:
                    data = None  # an error page, or the CDN's
                if is_answer(response.status_code, data):
                    return response.status_code, data
                said = data.get("message") if isinstance(data, dict) else None
                said = said or " ".join(response.text.split())[:80]
                error = f"HTTP {response.status_code}: {said}"
                after = response.headers.get("Retry-After", "")
                if after.isdigit():
                    wait = min(max(wait, int(after)), LONGEST_WAIT)
            if attempt + 1 < ATTEMPTS:
                self.sleep(wait)
        raise NoAnswer(f"{method} {path}: {error}")

    def _wait_for_turn(self, every: float) -> None:
        wait = self._next - self.clock()
        if wait > 0:
            self.sleep(wait)
        self._next = self.clock() + every
