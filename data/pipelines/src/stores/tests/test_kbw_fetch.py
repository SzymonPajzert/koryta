"""KBW's sites and the Dzienniki Urzędowe: a host that is down costs a run little."""

from collections import defaultdict
from types import SimpleNamespace

import pytest
import requests

from stores import kbw


@pytest.fixture
def web(monkeypatch):
    """The urls asked for, answered as `web.answers` says: with a body, or with
    nothing at all."""
    site = SimpleNamespace(asked=[], answers=lambda url: True)

    def get(url, **_):
        site.asked.append(url)
        if not site.answers(url):
            raise requests.ConnectTimeout(url)
        return SimpleNamespace(
            status_code=200, content=b"decyzja", raise_for_status=lambda: None
        )

    monkeypatch.setattr(kbw.requests, "get", get)
    monkeypatch.setattr(kbw.time, "sleep", lambda seconds: None)
    monkeypatch.setattr(kbw, "_silent", defaultdict(int))
    return site


def test_a_host_that_does_not_answer_is_soon_left_alone(web):
    web.answers = lambda url: False
    for n in range(20):
        with pytest.raises(requests.ConnectionError):
            kbw.fetch(f"https://dziennik.example/{n}")
    assert len(web.asked) == kbw.SILENT_AFTER * kbw._TRIES


def test_a_host_silent_over_https_is_still_read_over_http(web):
    web.answers = lambda url: url.startswith("http://")
    for n in range(20):
        assert kbw.fetch(f"http://dziennik.example/{n}") == b"decyzja"
    over_https = [url for url in web.asked if url.startswith("https://")]
    assert len(over_https) == kbw.SILENT_AFTER * kbw._TRIES


def test_an_answer_starts_the_count_again(web):
    web.answers = lambda url: url.endswith("/2")
    for n in range(5):
        if n == 2:
            kbw.fetch(f"https://dziennik.example/{n}")
        else:
            with pytest.raises(requests.ConnectTimeout):
                kbw.fetch(f"https://dziennik.example/{n}")
    assert len(web.asked) == 4 * kbw._TRIES + 1
