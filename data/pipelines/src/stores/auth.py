"""The browser half of signing in (`stores.koryta_login.BrowserLogin`).

The command listens on localhost:8085 and opens `<endpoint>/cli-login`, whose
"Authorize CLI" posts the account's id token there: to port 8085 of the machine
the BROWSER runs on, so a run on predator signed in from the laptop needs
`ssh -L 8085:localhost:8085`.

The link carries a random `state`. The command takes a token only with it and
answers with it, and the page counts the login done only on that answer:
anything else on the port (an earlier run still waiting, a tunnel to another
machine) would take the token while the page sent the person back to a terminal
that never got it. Without the answer the page shows the token, to paste here.
"""

import errno
import http.server
import json
import os
import secrets
import sys
import threading
import time
import webbrowser
from collections.abc import Callable
from typing import Any

#: Fixed, so that one `ssh -L 8085:localhost:8085` serves every run.
AUTH_PORT = 8085


class LoginServer(http.server.HTTPServer):
    """Waits for the token of one login: the one whose link carried `state`."""

    def __init__(self, port: int, state: str):
        try:
            super().__init__(("localhost", port), AuthHandler)
        except OSError as e:
            if e.errno != errno.EADDRINUSE:
                raise
            raise OSError(
                e.errno,
                f"Port {port} is taken, most likely by an earlier run still "
                f"waiting for its login (`ss -ltnp 'sport = :{port}'` names it). "
                "Stop it, or set KORYTA_ID_TOKEN to sign in without the browser.",
            ) from e
        self.state = state
        self.token: str | None = None


class AuthHandler(http.server.BaseHTTPRequestHandler):
    server: LoginServer

    def do_POST(self) -> None:
        length = int(self.headers.get("Content-Length") or 0)
        try:
            data = json.loads(self.rfile.read(length) or b"null")
        except ValueError:
            data = None
        if not isinstance(data, dict) or not data.get("token"):
            self.answer(400, {"error": "no token"})
            return
        # A page deployed before the state existed sends none, and its token
        # goes to whoever holds the port, as it always did.
        state = data.get("state")
        if state is not None and state != self.server.state:
            self.answer(409, {"error": "this command waits for another login"})
            return
        self.server.token = str(data["token"])
        self.answer(200, {"state": self.server.state})

    def do_OPTIONS(self) -> None:
        self.send_response(200)
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        # What Chrome's preflight asks of a local address a public page calls.
        self.send_header("Access-Control-Allow-Private-Network", "true")
        self.end_headers()

    def answer(self, status: int, body: dict[str, Any]) -> None:
        payload = json.dumps(body).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(payload)))
        self.send_header("Access-Control-Allow-Origin", "*")
        self.end_headers()
        self.wfile.write(payload)

    def log_message(self, format: str, *args: Any) -> None:
        return


def read_pasted_token() -> str | None:
    """A token pasted at the prompt; None with no terminal to ask at."""
    if sys.stdin.isatty():
        f = sys.stdin
    else:
        try:
            f = open("/dev/tty")
        except OSError:
            return None
    print("Or paste the token the page shows: ", file=sys.stderr, end="", flush=True)
    return f.readline().strip() or None


def authenticate_user(
    endpoint_url: str,
    port: int = AUTH_PORT,
    open_url: Callable[[str], Any] = webbrowser.open,
) -> str:
    state = secrets.token_urlsafe(16)
    server = LoginServer(port, state)
    port = server.server_address[1]

    server_thread = threading.Thread(target=server.serve_forever)
    server_thread.daemon = True
    server_thread.start()

    auth_url = (
        f"{endpoint_url}/cli-login?callback=http://localhost:{port}&state={state}"
    )
    print(f"Opening browser for authentication: {auth_url}", file=sys.stderr)
    try:
        open_url(auth_url)
    except Exception:
        pass

    print(
        "Waiting for authentication via browser... [Click 'Authorize CLI']",
        file=sys.stderr,
    )
    if os.environ.get("SSH_CONNECTION"):
        print(
            "Over ssh, the browser reaches this run only through "
            f"`ssh -L {port}:localhost:{port}`.",
            file=sys.stderr,
        )

    def paste() -> None:
        try:
            token = read_pasted_token()
        except Exception:
            return
        if token and server.token is None:
            server.token = token

    input_thread = threading.Thread(target=paste)
    input_thread.daemon = True
    input_thread.start()

    try:
        while server.token is None:
            time.sleep(0.5)
    except KeyboardInterrupt:
        pass

    server.shutdown()
    server.server_close()

    if server.token:
        return server.token
    raise Exception("Authentication failed or was cancelled.")
