"""A run over the register's days: what it asks for, what it leaves, how it ends."""

import sys
from datetime import date, datetime, timedelta

import pytest

import jobs.rejestr_umow as job
from jobs.krs_register_owners import DEADLINE
from jobs.rejestr_umow.client import ATTEMPTS, Register
from jobs.rejestr_umow.tests.conftest import Cache, Contract, Site
from scrapers.cru.register import (
    DETAILS,
    LISTINGS,
    STATUS_FAILED,
    STATUS_NOT_FOUND,
    STATUS_OK,
    Known,
    Listing,
    details,
    read_known,
)

D27, D28, D29 = (date(2026, 12, day) for day in (27, 28, 29))
MORNING = "2026-12-30T03:05:00+01:00"


class Runs:
    """Runs over one register and one cache, each picking up from the last."""

    def __init__(self, site: Site, cache: Cache):
        self.site = site
        self.cache = cache
        self.count = 0

    def left(self, days, ctx=None) -> job.Left:
        ctx = ctx or self.cache.ctx
        return job.left_to_read(ctx, days, read_known(ctx))

    def run(self, days, at: str = MORNING, before=lambda: None):
        self.count += 1
        crawl = job.Crawl(
            self.left(days),
            Register(0, 0, self.site, before, sleep=lambda seconds: None),  # type: ignore[arg-type]
            self.cache.create,
            f"run-{self.count}",
            now=lambda: datetime.fromisoformat(at),
        )
        return job.run_crawl(crawl), crawl

    def nothing_left(self, days) -> bool:
        left = self.left(days)
        return not (left.unlisted or left.waiting)

    def log(self) -> list[tuple[str, str]]:
        """Every answer on file, the oldest first."""
        reads = list(details(self.cache.ctx))  # type: ignore[arg-type]
        return [(read.id_umowy, read.status) for read in reversed(reads)]


def stop_at_the_first_contract(site: Site):
    def before() -> None:
        if site.asked:
            raise job.Stopped("SIGTERM", 0)

    return before


@pytest.fixture
def runs(cache) -> Runs:
    site = Site(
        [
            Contract("old", "2026-12-28"),
            Contract("new", "2026-12-29"),
            Contract("new and changed", "2026-12-29", changed="2026-12-29"),
            Contract("changed", "2026-08-01", changed="2026-12-29"),
        ]
    )
    return Runs(site, cache)


def test_the_newest_day_is_read_first_and_each_contract_once(runs):
    ended, crawl = runs.run([D29, D28])

    assert ended == ("succeeded", None, 0)
    assert runs.site.asked == ["new", "new and changed", "changed", "old"]
    assert crawl.counts == {
        STATUS_OK: 4,
        STATUS_NOT_FOUND: 0,
        STATUS_FAILED: 0,
        "days_listed": 4,
        "waiting": 0,
    }


def test_the_large_contracts_of_every_day_come_before_the_small(cache):
    site = Site(
        [
            Contract("small", "2026-12-29", value=148.07),
            Contract("middling", "2026-12-29", value=5_000),
            Contract("large", "2026-12-29", value=1_200_000),
            Contract("withheld", "2026-12-28", value=None),
            Contract("older and middling", "2026-12-28", value=19_999.99),
        ]
    )
    runs = Runs(site, cache)

    ended, crawl = runs.run([D29, D28])

    assert ended == ("succeeded", None, 0)
    assert site.asked == [
        "large",
        "withheld",
        "middling",
        "older and middling",
        "small",
    ]
    # Each day is listed the first time round only.
    assert crawl.counts["days_listed"] == 4


def test_a_contract_waits_under_the_newest_day_that_names_it():
    left = job.Left(Known())
    for kind, day, id_umowy in (
        ("published", "2026-08-01", "changed yesterday"),
        ("published", "2026-12-28", "newer"),
        ("changed", "2026-12-29", "changed yesterday"),
    ):
        left.add(Listing(kind, day, "", "run", [{"idUmowy": id_umowy}]))

    assert left.from_worth(0) == [
        ("2026-12-29", "changed yesterday"),
        ("2026-12-28", "newer"),
    ]


def test_every_day_is_listed_before_any_contract_is_read(runs):
    """What the lists say of a contract is there long before its details."""
    runs.run([D29, D28], before=stop_at_the_first_contract(runs.site))

    assert len([n for n in runs.cache.objects if n.startswith(LISTINGS.prefix)]) == 4
    assert runs.log() == [("new", STATUS_OK)]


def test_what_the_register_said_is_kept_as_it_came(runs):
    runs.run([D29])

    read = next(details(runs.cache.ctx))
    assert (read.id_umowy, read.read_at, read.run) == ("changed", MORNING, "run-1")
    assert read.body == runs.site.contracts[3].body()
    assert sorted(runs.cache.objects) == [
        f"{DETAILS.prefix}date=2026-12-30/run-1-00000.jsonl.gz",
        f"{LISTINGS.prefix}changed/day=2026-12-29/run-1.jsonl.gz",
        f"{LISTINGS.prefix}published/day=2026-12-29/run-1.jsonl.gz",
    ]


def test_a_day_once_read_is_not_asked_about_again(runs):
    runs.run([D29, D28])

    assert runs.nothing_left([D29, D28])


def test_a_contract_changed_after_it_was_read_is_read_again(runs):
    runs.run([D28], at="2026-12-29T10:00:00+01:00")
    runs.site.contracts[0].changed = "2026-12-29"
    runs.site.asked.clear()

    runs.run([D29, D28])

    assert runs.site.asked.count("old") == 1
    newest = next(r for r in details(runs.cache.ctx) if r.id_umowy == "old")
    assert newest.body is not None
    assert newest.body["dataPublikacjiOstatniejZmiany"] == "2026-12-29"


def test_a_contract_withdrawn_since_it_was_listed_is_settled(runs):
    runs.run([D28])  # lists nothing of the 29th
    listed = runs.site.contracts.pop(1)
    runs.site.contracts.insert(1, listed)
    site_details = runs.site.request

    def withdrawn(method, url, *args, **kwargs):
        if url.endswith("/agreement/new"):
            runs.site.contracts.remove(listed)
        return site_details(method, url, *args, **kwargs)

    runs.site.request = withdrawn
    ended, crawl = runs.run([D29])

    assert ended == ("succeeded", None, 0)
    assert crawl.counts[STATUS_NOT_FOUND] == 1
    assert runs.nothing_left([D29])


def test_a_contract_without_an_answer_is_left_for_the_next_run(runs):
    runs.site.broken = {"new"}

    ended, crawl = runs.run([D29, D28])

    assert ended == ("partial", "część umów bez odpowiedzi", 75)
    assert ("new", STATUS_FAILED) in runs.log()
    assert crawl.errors == [
        "GET /agreement/new: HTTP 503: <html>Serwer nie odpowiada</html>"
    ]

    runs.site.broken = set()
    runs.site.asked.clear()
    assert list(runs.left([D29, D28]).waiting) == ["new"]
    assert runs.run([D29, D28])[0] == ("succeeded", None, 0)
    assert runs.site.asked == ["new"]


def test_a_register_that_stopped_answering_ends_the_run(cache):
    many = [Contract(f"c{i}", "2026-12-29") for i in range(30)]
    runs = Runs(Site(many, broken={c.id for c in many[5:]}), cache)

    (state, reason, code), crawl = runs.run([D29])

    assert (state, code) == ("failed", 75)
    assert reason == f"{job.MAX_CONSECUTIVE_FAILURES} answers in a row failed"
    # What came before is kept, and only the rest is left.
    assert [status for _, status in runs.log()].count(STATUS_OK) == 5


def test_contracts_that_never_answer_keep_no_other_waiting(cache):
    """Every one of them large, so they would come first in every run."""
    dead = [Contract(f"dead {i}", "2026-12-29", value=200_000) for i in range(25)]
    small = [Contract(f"small {i}", "2026-12-28", value=100) for i in range(30)]
    site = Site(dead + small, broken={c.id for c in dead})
    runs = Runs(site, cache)

    # At first nothing tells them from a register that stopped answering.
    assert runs.run([D29, D28])[0][0] == "failed"
    assert runs.run([D29, D28])[0] == ("partial", "część umów bez odpowiedzi", 75)
    assert [s for _, s in runs.log()].count(STATUS_OK) == len(small)

    # From then on a run tries a few of them, others each time, and once.
    site.asked.clear()
    runs.run([D29, D28])
    first = set(site.asked)
    assert len(first) == job.AGAIN
    assert len(site.asked) == job.AGAIN * ATTEMPTS
    site.asked.clear()
    runs.run([D29, D28])
    assert first.isdisjoint(site.asked)


def test_a_register_that_finds_nothing_any_more_ends_the_run(cache):
    """Or a bad hour of its search would settle every contract as withdrawn."""
    many = [Contract(f"c{i}", "2026-12-29") for i in range(30)]
    runs = Runs(Site(many), cache)
    runs.run([D29], before=stop_at_the_first_contract(runs.site))
    runs.site.contracts = []

    (state, _, code), crawl = runs.run([D29])

    assert (state, code) == ("failed", 75)
    assert crawl.counts[STATUS_NOT_FOUND] == job.MAX_CONSECUTIVE_FAILURES


def test_a_contract_answered_before_the_day_it_was_published_is_asked_again(runs):
    """The register moved it: listed one day, published under a later one."""
    runs.run([D28], at="2026-12-28T12:00:00+01:00")
    runs.site.contracts[0].published = "2026-12-29"
    runs.site.asked.clear()

    runs.run([D29])

    assert "old" in runs.site.asked


def test_a_register_that_is_down_from_the_start_is_tried_later(runs):
    runs.site.broken = {"search"}

    (state, reason, code), _ = runs.run([D29])

    assert (state, code) == ("failed", 75)
    assert "HTTP 503" in reason
    assert runs.cache.objects == {}


def test_a_day_that_was_not_listed_whole_is_listed_again(runs):
    asked = runs.site.search

    def down_for_the_changed(filters, offset, limit):
        if "2026.12.29" in str(filters.get("inne")):
            runs.site.broken = {"search"}
        answer = asked(filters, offset, limit)
        runs.site.broken = set()
        return answer

    runs.site.search = down_for_the_changed
    ended, _ = runs.run([D29])

    assert ended == ("partial", "część umów bez odpowiedzi", 75)
    assert [name for name in runs.cache.objects if "changed" in name] == []
    # The published were read all the same.
    assert runs.site.asked == ["new", "new and changed"]

    runs.site.search = asked
    assert runs.run([D29])[0] == ("succeeded", None, 0)
    assert runs.site.asked[2:] == ["changed"]


@pytest.mark.parametrize("why, code", [(DEADLINE, job.EXIT_TRY_LATER), ("SIGTERM", 0)])
def test_a_run_told_to_stop_keeps_what_it_read(runs, why, code):
    def stop_after_the_second() -> None:
        if len(runs.site.asked) == 2:
            raise job.Stopped(why, code)

    ended, _ = runs.run([D29, D28], before=stop_after_the_second)

    assert ended == ("partial", why, code)
    assert runs.log() == [("new", STATUS_OK), ("new and changed", STATUS_OK)]

    assert runs.run([D29, D28])[0] == ("succeeded", None, 0)
    assert runs.site.asked == ["new", "new and changed", "changed", "old"]


def test_ctrl_c_keeps_what_was_read(runs):
    def interrupt() -> None:
        if runs.site.asked:
            raise KeyboardInterrupt

    ended, _ = runs.run([D29], before=interrupt)

    assert ended == ("partial", "przerwany", 0)
    assert runs.log() == [("new", STATUS_OK)]


def test_a_day_counts_once_it_has_been_over_for_a_while():
    def newest(at: str) -> date:
        return job.days_over(datetime.fromisoformat(at))[0]

    assert newest("2026-12-30T02:59:00+01:00") == D28
    assert newest("2026-12-30T03:05:00+01:00") == D29
    days = job.days_over(datetime.fromisoformat("2026-12-30T03:05:00+01:00"))
    assert days[-1] == job.FIRST_DAY
    assert days == [D29 - timedelta(days=n) for n in range(len(days))]


# ---------------------------------------------------------------------------
# The command


class RecordingRun:
    """Stands in for `JobRun`, keeping what the job told it."""

    made: list["RecordingRun"] = []

    def __init__(self, job_id, **kwargs):
        self.job = job_id
        self.kwargs = kwargs
        self.end: dict = {}
        self.phases: list[str] = []
        RecordingRun.made.append(self)

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        return None

    def progress(self, done=None, *, phase=None, **kwargs):
        if phase:
            self.phases.append(phase)

    def finish(self, state, **kwargs):
        self.end = {"state": state, **kwargs}


@pytest.fixture
def command(monkeypatch, tmp_path, runs):
    """`main` over the fake register and cache, on the morning of 12-30."""

    class Morning(datetime):
        @classmethod
        def now(cls, tz=None):
            return cls.fromisoformat(MORNING)

    class Client:
        def create_object(self, bucket, name, data, content_type):
            assert (bucket, content_type) == (DETAILS.bucket, "application/gzip")
            return runs.cache.create(name, data)

    RecordingRun.made = []
    monkeypatch.setattr(job, "LOCK", tmp_path / "locks" / "rejestrumow.lock")
    monkeypatch.setattr(job, "FIRST_DAY", D28)
    monkeypatch.setattr(job, "datetime", Morning)
    monkeypatch.setattr(job, "setup_context", lambda: (runs.cache.ctx, None))
    monkeypatch.setattr(job, "Client", Client)
    monkeypatch.setattr(job, "JobRun", RecordingRun)
    monkeypatch.setattr(sys, "argv", ["koryta_rejestr_umow"])
    monkeypatch.setattr(
        job,
        "Register",
        lambda details_every, before: Register(0, 0, runs.site, before),
    )
    return job.main


def test_the_command_reads_what_is_left_and_reports(command, runs):
    assert command([]) == 0

    [run] = RecordingRun.made
    assert (run.job, run.kwargs["unit"]) == ("rejestr_umow", "umów")
    assert list(dict.fromkeys(run.phases)) == [
        "lista umów z 2026-12-29",
        "lista umów z 2026-12-28",
        "umowy od 5000 zł z 2026-12-29",
        "umowy od 5000 zł z 2026-12-28",
    ]
    assert (run.end["state"], run.end["done"], run.end["exit_code"]) == (
        "succeeded",
        4,
        0,
    )
    assert f"/{run.kwargs['run_id']}-00000.jsonl.gz" in next(
        iter(name for name in runs.cache.objects if name.startswith(DETAILS.prefix))
    )


def test_a_run_with_nothing_left_asks_and_reports_nothing(command, runs):
    command([])
    RecordingRun.made.clear()
    runs.site.searches.clear()

    assert command([]) == 0
    assert (RecordingRun.made, runs.site.searches) == ([], [])


def test_a_dry_run_only_says_what_is_left(command, runs, capsys):
    runs.site.contracts[1].value = 100
    runs.site.broken = {"new", "changed"}
    runs.run([D29])
    runs.site.searches.clear()

    assert command(["--dry-run"]) == 0

    said = capsys.readouterr().out
    assert "1 contracts read so far; 2 listings to make" in said
    assert "0 from 100000 PLN, 0 from 20000 PLN, 1 from 5000 PLN, 2 from 0 PLN" in said
    assert (RecordingRun.made, runs.site.searches) == ([], [])


def test_a_local_copy_cut_short_is_fetched_anew(command, runs, tmp_path, monkeypatch):
    """A power cut leaves an empty file, and every start would trip over it."""
    monkeypatch.setattr(job.config, "DOWNLOADED_DIR", str(tmp_path))
    runs.run([D28])
    whole, cut = (
        name for name in runs.cache.objects if name.startswith(LISTINGS.prefix)
    )
    (tmp_path / whole.replace("/", ".")).write_bytes(runs.cache.objects[whole])
    (tmp_path / cut.replace("/", ".")).write_bytes(b"")

    command(["--dry-run"])

    assert [path.name for path in tmp_path.iterdir() if path.is_file()] == [
        whole.replace("/", ".")
    ]


def test_two_runs_never_go_side_by_side(command):
    with job.one_crawler(job.LOCK, "rejestrumow.gov.pl"):
        with pytest.raises(RuntimeError, match="another crawl of rejestrumow.gov.pl"):
            command([])
