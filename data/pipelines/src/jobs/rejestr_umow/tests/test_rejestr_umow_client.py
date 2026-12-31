"""Asking the contracts register: its pace, and what counts as an answer."""

import pytest
import requests

from jobs.rejestr_umow import client
from jobs.rejestr_umow.client import NoAnswer, Register
from jobs.rejestr_umow.tests.conftest import Answer

MISSING = {"message": "Nie znaleziono umowy o podanym identyfikatorze (UUID)."}


class Session:
    """Answers from a script, one per request, an exception being raised."""

    def __init__(self, *answers):
        self.answers = list(answers)
        self.headers: dict[str, str] = {}
        self.requests: list[tuple[str, str]] = []

    def request(self, method, url, timeout, **kwargs):
        self.requests.append((method, url))
        answer = self.answers.pop(0)
        if isinstance(answer, Exception):
            raise answer
        return answer


class Clock:
    """Time that passes only when somebody sleeps."""

    def __init__(self):
        self.now = 100.0
        self.slept: list[float] = []

    def __call__(self) -> float:
        return self.now

    def sleep(self, seconds: float) -> None:
        self.slept.append(seconds)
        self.now += seconds


def register(
    session: Session, clock: Clock, search_every: float = 0, details_every: float = 0
) -> Register:
    return Register(
        search_every,
        details_every,
        session,  # type: ignore[arg-type]
        sleep=clock.sleep,
        clock=clock,
    )


def test_each_kind_of_request_has_its_own_pace():
    clock = Clock()
    page, contract = {"content": [], "totalMatchingElements": 0}, {"idUmowy": "a"}
    answers = [Answer(200, data) for data in (page, page, contract, contract, contract)]
    ask = register(Session(*answers), clock, search_every=1, details_every=4)

    ask.search({})
    clock.now += 0.25  # the register's own time counts towards the pace
    ask.search({})
    ask.details("a")
    ask.details("a")
    clock.now += 10
    ask.details("a")

    assert clock.slept == [0.75, 1, 4]


def test_a_contract_the_register_does_not_hold_is_an_answer():
    clock = Clock()
    session = Session(Answer(400, MISSING))

    assert register(session, clock).details("a") is None
    assert len(session.requests) == 1


@pytest.mark.parametrize(
    "answer",
    [
        Answer(200, text="<html>Request unsuccessful. Incapsula incident</html>"),
        Answer(403, text="<html>Access denied</html>"),
        Answer(400, {"message": "Nieprawidłowe żądanie"}),
        Answer(500, {"message": "Serwer nie odpowiada."}),
        Answer(200, {"idUmowy": "another"}),
        Answer(200, []),
        requests.ConnectionError("no route"),
    ],
)
def test_anything_else_is_asked_again_and_then_given_up(answer):
    clock = Clock()
    session = Session(*[answer] * client.ATTEMPTS)

    with pytest.raises(NoAnswer):
        register(session, clock).details("a")

    assert len(session.requests) == client.ATTEMPTS
    assert clock.slept == list(client.WAITS)


def test_an_outage_that_ends_costs_nothing():
    clock = Clock()
    session = Session(requests.Timeout(), Answer(200, {"idUmowy": "a"}))

    assert register(session, clock).details("a") == {"idUmowy": "a"}


def test_a_page_without_its_count_is_no_page():
    clock = Clock()
    session = Session(*[Answer(200, {"content": []})] * client.ATTEMPTS)

    with pytest.raises(NoAnswer):
        register(session, clock).search({})


@pytest.mark.parametrize("said, waited", [("60", 60), ("86400", client.LONGEST_WAIT)])
def test_retry_after_is_waited_out_within_reason(said, waited):
    clock = Clock()
    busy = Answer(429, text="busy", headers={"Retry-After": said})
    session = Session(busy, Answer(200, {"idUmowy": "a"}))

    register(session, clock).details("a")

    assert clock.slept == [waited]


def test_the_run_can_stop_ahead_of_any_request():
    clock = Clock()

    def stop() -> None:
        raise KeyboardInterrupt

    session = Session()
    ask = Register(0, 0, session, stop, clock.sleep, clock)  # type: ignore[arg-type]
    with pytest.raises(KeyboardInterrupt):
        ask.details("a")
    assert session.requests == []


def test_the_crawler_says_who_it_is():
    session = Session()
    register(session, Clock())

    assert session.headers["User-Agent"].startswith("KorytaCrawler/")
