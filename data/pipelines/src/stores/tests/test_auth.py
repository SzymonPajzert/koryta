"""The browser login's listener: which token it takes, and what it answers."""

import errno
import json
import socket
import threading
import urllib.error
import urllib.parse
import urllib.request

import pytest

from stores import auth

#: Straight to the listener, whatever proxy the environment names.
OPENER = urllib.request.build_opener(urllib.request.ProxyHandler({}))


@pytest.fixture(autouse=True)
def nobody_at_a_terminal(monkeypatch):
    monkeypatch.setattr(auth, "read_pasted_token", lambda: None)
    monkeypatch.delenv("SSH_CONNECTION", raising=False)


class Login:
    """`authenticate_user` on a free port, in a thread, with the link it opened."""

    def __init__(self) -> None:
        self.opened = threading.Event()
        self.url = ""
        self.token: str | None = None
        self.thread = threading.Thread(target=self.run, daemon=True)

    def open_url(self, url: str) -> None:
        self.url = url
        self.opened.set()

    def run(self) -> None:
        self.token = auth.authenticate_user(
            "https://koryta.test", port=0, open_url=self.open_url
        )

    def start(self) -> "Login":
        self.thread.start()
        assert self.opened.wait(5)
        query = urllib.parse.parse_qs(urllib.parse.urlparse(self.url).query)
        self.callback = query["callback"][0]
        self.state = query["state"][0]
        return self

    def finished(self) -> str | None:
        self.thread.join(5)
        assert not self.thread.is_alive()
        return self.token


def post(url: str, body: dict) -> tuple[int, dict]:
    request = urllib.request.Request(
        url,
        data=json.dumps(body).encode(),
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    try:
        with OPENER.open(request, timeout=5) as response:
            return response.status, json.loads(response.read())
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read())


def test_the_link_names_the_listener_and_a_state():
    login = Login().start()
    assert login.url.startswith(
        "https://koryta.test/cli-login?callback=http://localhost:"
    )
    assert len(login.state) >= 16
    post(login.callback, {"token": "t", "state": login.state})
    login.finished()


def test_takes_the_token_posted_with_its_state_and_says_so():
    login = Login().start()

    assert post(login.callback, {"token": "mine", "state": login.state}) == (
        200,
        {"state": login.state},
    )
    assert login.finished() == "mine"


def test_refuses_a_token_from_another_login_and_keeps_waiting():
    login = Login().start()

    status, _ = post(login.callback, {"token": "theirs", "state": "another"})

    assert status == 409
    assert login.thread.is_alive()
    post(login.callback, {"token": "mine", "state": login.state})
    assert login.finished() == "mine"


def test_takes_a_token_from_a_page_that_sends_no_state():
    login = Login().start()

    status, _ = post(login.callback, {"token": "from an older page"})

    assert status == 200
    assert login.finished() == "from an older page"


def test_refuses_a_post_without_a_token():
    login = Login().start()

    assert post(login.callback, {"state": login.state})[0] == 400
    assert login.thread.is_alive()
    post(login.callback, {"token": "mine", "state": login.state})
    login.finished()


def test_answers_the_preflight_of_a_public_page():
    login = Login().start()
    request = urllib.request.Request(
        login.callback,
        method="OPTIONS",
        headers={
            "Origin": "https://autopush.koryta.pl",
            "Access-Control-Request-Method": "POST",
            "Access-Control-Request-Headers": "content-type",
            "Access-Control-Request-Private-Network": "true",
        },
    )
    with OPENER.open(request, timeout=5) as response:
        headers = response.headers

    assert headers["Access-Control-Allow-Origin"] == "*"
    assert "POST" in headers["Access-Control-Allow-Methods"]
    assert headers["Access-Control-Allow-Headers"] == "Content-Type"
    assert headers["Access-Control-Allow-Private-Network"] == "true"
    post(login.callback, {"token": "t", "state": login.state})
    login.finished()


def test_takes_a_pasted_token(monkeypatch):
    monkeypatch.setattr(auth, "read_pasted_token", lambda: "pasted")

    assert Login().start().finished() == "pasted"


def test_says_what_holds_the_port():
    with socket.socket() as holder:
        holder.bind(("localhost", 0))
        holder.listen()
        port = holder.getsockname()[1]

        with pytest.raises(OSError, match="ss -ltnp") as raised:
            auth.LoginServer(port, "state")

    assert raised.value.errno == errno.EADDRINUSE
