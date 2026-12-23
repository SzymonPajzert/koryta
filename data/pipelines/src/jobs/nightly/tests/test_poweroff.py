"""When the night's VM switches itself off: data/nightly's idle.sh, poweroff.sh
and night.sh, run as they are with the machine's own commands faked."""

import fcntl
import os
import signal
import subprocess
import sys
import time
from collections.abc import Iterator
from contextlib import contextmanager
from pathlib import Path

import pytest

pytestmark = pytest.mark.skipif(sys.platform != "linux", reason="the VM's own tools")

NIGHTLY = Path(__file__).parents[5] / "nightly"

#: What the scripts ask the machine, answered from files in $FAKES: one that
#: is missing is "nothing".
COMMANDS = {
    "systemctl": """
case $1 in
  poweroff) echo off >>"$FAKES/poweroff" ;;
  list-units) cat "$FAKES/nights" 2>/dev/null ;;
  is-active) [ -e "$FAKES/worker-active" ] ;;
esac
""",
    "who": 'cat "$FAKES/who" 2>/dev/null',
    "loginctl": """
case $1 in
  list-sessions) cat "$FAKES/sessions" 2>/dev/null ;;
  show-session) cat "$FAKES/session-class" ;;
esac
""",
    "runuser": '[ -e "$FAKES/pending" ]',
    "date": """
case $1 in
  +%H%M) cat "$FAKES/clock" ;;
  *) exec /bin/date "$@" ;;
esac
""",
}


def executable(path: Path, body: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text("#!/bin/sh\n" + body)
    path.chmod(0o755)


class Vm:
    def __init__(self, tmp_path: Path):
        self.home = tmp_path / "home"
        # First on night.sh's PATH.
        self.bin = self.home / ".local/bin"
        self.fakes = tmp_path / "fakes"
        self.state = tmp_path / "state"
        self.repo = tmp_path / "repo"
        self.stay_up = tmp_path / "stay-up"
        self.last_busy = tmp_path / "last-busy"
        for folder in (self.fakes, self.state):
            folder.mkdir()
        for name, body in COMMANDS.items():
            executable(self.bin / name, body)
        self.venv = self.repo / "data/pipelines/.venv/bin"
        executable(self.venv / "koryta_job_requests", "exit 1")
        self.say("clock", "1400")

    def say(self, name: str, text: str = "") -> None:
        (self.fakes / name).write_text(text)

    def env(self, **env: str) -> dict[str, str]:
        return {
            "PATH": f"{self.bin}:/usr/bin:/bin",
            "HOME": str(self.home),
            "TMPDIR": str(self.fakes),
            "FAKES": str(self.fakes),
            "STATE_DIRECTORY": str(self.state),
            "KORYTA_REPO": str(self.repo),
            "KORYTA_STAY_UP": str(self.stay_up),
            "KORYTA_LAST_BUSY": str(self.last_busy),
            **env,
        }

    def run(
        self, script: str, *args: str, **env: str
    ) -> "subprocess.CompletedProcess[str]":
        return subprocess.run(
            [str(NIGHTLY / script), *args],
            env=self.env(**env),
            capture_output=True,
            text=True,
            timeout=30,
            check=False,
        )

    def start(self, script: str, **env: str) -> "subprocess.Popen[str]":
        """Left running, in a process group of its own, as a unit's cgroup."""
        return subprocess.Popen(
            [str(NIGHTLY / script)],
            env=self.env(**env),
            stdout=subprocess.DEVNULL,
            stderr=subprocess.STDOUT,
            text=True,
            start_new_session=True,
        )

    def idle_for(self, minutes: float) -> None:
        """Last seen busy that long ago."""
        self.last_busy.touch()
        then = time.time() - minutes * 60
        os.utime(self.last_busy, (then, then))

    def look(self) -> "subprocess.CompletedProcess[str]":
        done = self.run("idle.sh")
        assert done.returncode == 0, done.stderr
        return done

    @property
    def off(self) -> bool:
        return (self.fakes / "poweroff").exists()

    @property
    def seen_busy(self) -> bool:
        """Whether the last look found the VM busy."""
        return time.time() - self.last_busy.stat().st_mtime < 60


@pytest.fixture
def vm(tmp_path) -> Vm:
    return Vm(tmp_path)


@contextmanager
def holding(path: Path) -> Iterator[None]:
    with path.open("w") as f:
        fcntl.flock(f, fcntl.LOCK_EX)
        yield


# -- idle.sh, every five minutes


def test_an_idle_half_hour_switches_the_vm_off(vm):
    vm.idle_for(31)
    vm.look()
    assert vm.off


def test_less_than_half_an_hour_does_not(vm):
    vm.idle_for(29)
    vm.look()
    assert not vm.off and not vm.seen_busy


def test_the_half_hour_starts_at_the_first_look_after_a_boot(vm):
    vm.look()
    assert not vm.off and vm.seen_busy


@pytest.mark.parametrize(
    "fake, text",
    [
        ("nights", "koryta-nightly.service loaded activating start the night\n"),
        ("nights", "koryta-nightly-manual.service loaded active running by hand\n"),
        ("who", "szymon pts/0 2026-12-10 14:00\n"),
        ("clock", "0145"),
        ("clock", "0629"),
    ],
)
def test_what_keeps_it_up(vm, fake, text):
    vm.idle_for(31)
    vm.say(fake, text)
    vm.look()
    assert not vm.off and vm.seen_busy


@pytest.mark.parametrize("clock", ["0144", "0630"])
def test_the_nights_hours_end(vm, clock):
    vm.idle_for(31)
    vm.say("clock", clock)
    vm.look()
    assert vm.off


@pytest.mark.parametrize("session, stays", [("user", True), ("manager", False)])
def test_a_session_without_a_terminal_keeps_it_up(vm, session, stays):
    vm.idle_for(31)
    vm.say("sessions", "134 1000 szymon - 2071953\n")
    vm.say("session-class", session + "\n")
    vm.look()
    assert vm.off != stays


@pytest.mark.parametrize("lock", ["lock", "requests.busy"])
def test_a_run_holding_a_lock_keeps_it_up(vm, lock):
    vm.idle_for(31)
    with holding(vm.state / lock):
        vm.look()
    assert not vm.off and vm.seen_busy

    vm.idle_for(31)
    vm.look()
    assert vm.off


def test_looking_makes_no_lock_the_night_could_not_open(vm):
    vm.idle_for(31)
    vm.look()
    assert not (vm.state / "lock").exists()


def test_stay_up_keeps_it_up(vm):
    vm.idle_for(31)
    vm.stay_up.touch()
    vm.look()
    assert not vm.off and vm.seen_busy


def test_a_run_waiting_for_the_requests_worker_keeps_it_up(vm):
    vm.idle_for(31)
    vm.say("worker-active")
    vm.say("pending")
    vm.look()
    assert not vm.off
    # Nor is it asked for: the worker's own end would switch the VM off.
    assert not (vm.state / "poweroff-requested").exists()


# -- idle.sh now, after a run by hand


def test_a_run_by_hand_switches_the_vm_off_when_it_is_over(vm):
    done = vm.run("idle.sh", "now")
    assert vm.off, done.stderr


def test_a_run_by_hand_leaves_it_up_for_whoever_is_logged_in(vm):
    vm.say("who", "szymon pts/0 2026-12-10 14:00\n")
    done = vm.run("idle.sh", "now")
    assert not vm.off
    assert "somebody is logged in, staying up" in done.stdout


def test_a_run_by_hand_that_gave_up_leaves_the_night_alone(vm):
    with holding(vm.state / "lock"):
        vm.run("idle.sh", "now")
    assert not vm.off


def test_stay_up_holds_for_one_run_by_hand(vm):
    (vm.state / "stay-up-once").touch()
    vm.run("idle.sh", "now")
    assert not vm.off

    vm.run("idle.sh", "now")
    assert vm.off


# -- poweroff.sh, after a night


def test_a_night_switches_the_vm_off_only_when_it_asked(vm):
    vm.run("poweroff.sh")
    assert not vm.off

    (vm.state / "poweroff-requested").touch()
    vm.run("poweroff.sh")
    assert vm.off


def test_a_night_leaves_it_up_for_a_run_waiting(vm):
    (vm.state / "poweroff-requested").touch()
    vm.say("worker-active")
    vm.say("pending")
    vm.run("poweroff.sh")
    assert not vm.off


def test_a_worker_that_stops_under_a_night_leaves_the_switching_off_to_it(vm):
    # The night asks at its start, for its own end to find.
    (vm.state / "poweroff-requested").touch()
    with holding(vm.state / "lock"):
        vm.run("poweroff.sh", "requests")
    assert not vm.off
    assert (vm.state / "poweroff-requested").exists()

    vm.run("poweroff.sh", "requests")
    assert vm.off


# -- night.sh


@pytest.fixture
def night(vm) -> Vm:
    """With the steps night.sh takes before koryta_nightly faked."""
    for name in ("git", "uv", "go", "gcloud"):
        executable(vm.bin / name, "exit 0")
    (vm.repo / "data/compressor").mkdir(parents=True)
    executable(vm.venv / "koryta_nightly", 'echo "koryta_nightly $*"')
    # What jobs/nightly/start.py is told: its arguments, then its stdin.
    executable(
        vm.venv / "python",
        'shift; { echo "$KORYTA_JOB_TRIGGER: $*"; cat; } >>"$FAKES/reported"',
    )
    return vm


def by_hand(vm: Vm, *args: str) -> str:
    # KORYTA_BOOT_COPY: without the copy it makes of itself in /tmp.
    done = vm.run("night.sh", *args, KORYTA_BOOT_COPY="1")
    assert done.returncode == 0, done.stderr
    return done.stdout


def test_a_run_by_hand_asks_to_stay_up(night):
    out = by_hand(night, "--force", "--stay-up", "--only", "people")
    assert "koryta_nightly --only people\n" in out
    assert (night.state / "stay-up-once").exists()
    assert not (night.state / "poweroff-requested").exists()


def test_a_run_by_hand_forgets_what_the_last_one_asked(night):
    (night.state / "stay-up-once").touch()
    assert "koryta_nightly --dry-run\n" in by_hand(night, "--force", "--dry-run")
    assert not (night.state / "stay-up-once").exists()


def test_a_night_asks_for_the_vm_off(night):
    night.say("clock", "0216")
    assert "koryta_nightly --stop-by 06:30\n" in by_hand(night)
    assert (night.state / "poweroff-requested").exists()
    assert not (night.fakes / "reported").exists()


@pytest.mark.parametrize(
    "step", ["git fetch", "git checkout", "uv sync", "go build", "koryta_nightly"]
)
def test_a_night_that_cannot_start_reports_it_and_the_vm_goes_off(night, step):
    command, _, does = step.partition(" ")
    where = night.venv if command == "koryta_nightly" else night.bin
    failing = "echo trying; echo no such thing >&2; exit 3"
    executable(where / command, f'case "$*" in *{does}*) {failing} ;; esac')
    night.say("clock", "0216")

    done = night.run("night.sh", KORYTA_BOOT_COPY="1")

    assert done.returncode == 3
    said = "trying\nno such thing\n"
    assert (night.fakes / "reported").read_text() == f"schedule: {step} 3\n{said}"
    assert said in done.stdout
    night.run("poweroff.sh")
    assert night.off


def test_a_night_that_cannot_even_report_still_switches_the_vm_off(night):
    executable(night.bin / "uv", "exit 2")
    (night.venv / "python").unlink()
    night.say("clock", "0216")

    done = night.run("night.sh", KORYTA_BOOT_COPY="1")

    assert done.returncode == 2
    assert "It could not be put on /admin/procesy." in done.stdout
    night.run("poweroff.sh")
    assert night.off


def test_a_run_by_hand_that_cannot_start_reports_itself_as_one(night):
    executable(night.bin / "git", "exit 128")
    done = night.run("night.sh", "--force", KORYTA_BOOT_COPY="1")
    assert done.returncode == 128
    assert (night.fakes / "reported").read_text() == "manual: git fetch 128\n"


def test_a_night_systemd_stops_before_it_started_reports_it(night):
    # A fetch that hangs, until systemd's limit on the unit runs out.
    executable(night.bin / "git", 'touch "$FAKES/hanging"; exec sleep 60')
    night.say("clock", "0216")
    unit = night.start("night.sh", KORYTA_BOOT_COPY="1")
    while not (night.fakes / "hanging").exists():
        assert unit.poll() is None
        time.sleep(0.05)
    os.killpg(unit.pid, signal.SIGTERM)

    assert unit.wait(timeout=30) == 143
    assert (night.fakes / "reported").read_text() == "schedule: git fetch 143\n"


def test_the_nights_flags_reach_it(night):
    flags = "--max-uploads 300 --fill-rejestrio-current"
    night.say("clock", "0216")
    done = night.run("night.sh", KORYTA_BOOT_COPY="1", KORYTA_NIGHTLY_ARGS=flags)
    assert f"koryta_nightly --stop-by 06:30 {flags} --dry-run\n" in done.stdout
    assert f"koryta_nightly --stop-by 06:30 {flags}\n" in done.stdout


def test_a_night_that_gives_up_leaves_the_vm_to_whoever_holds_the_lock(night):
    night.say("clock", "0216")
    with holding(night.state / "lock"):
        done = night.run("night.sh", KORYTA_BOOT_COPY="1", KORYTA_LOCK_WAIT="0")
    assert done.returncode == 1
    assert not (night.state / "poweroff-requested").exists()


def test_a_run_by_hand_that_gives_up_leaves_what_the_night_asked(night):
    (night.state / "poweroff-requested").touch()
    with holding(night.state / "lock"):
        done = night.run(
            "night.sh", "--force", KORYTA_BOOT_COPY="1", KORYTA_LOCK_WAIT="0"
        )
    assert done.returncode == 1
    assert (night.state / "poweroff-requested").exists()
