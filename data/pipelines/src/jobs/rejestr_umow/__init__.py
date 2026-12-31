"""Read the register of public contracts, a day at a time.

    koryta_rejestr_umow --max-minutes 345   # predator's timer, four times a day
    koryta_rejestr_umow --dry-run           # what is left to read; asks nothing

Public bodies publish their contracts in the Centralny Rejestr Umów (CRU,
https://rejestrumow.gov.pl): 2,401,566 of them on 2026-12-31, and some 24,000
more each working day. This reads it from the register's own API, over IPv4.

A run first lists what it has not listed yet of the days that are over, the
newest first: the contracts published on a day, and those whose last change was
on it (`listing`). Then it asks for the details of every contract listed that it
has no answer about, or only an answer from before the change.

Only the details name the other parties, and at the pace the register allows
(`client`) a day has time for some 18,000 of them, fewer than a working day
brings. So they are asked for by worth: the contracts of 100,000 PLN or more of
every day first, then those of the next of `TIERS`, and the smallest with the
time that is left. Of the contracts of July to September, those of 5,000 PLN or
more were 28% and held 98.6% of the money.

It keeps nothing but what the register answered, in the two logs of write-once
parts that `scrapers.cru.register` describes, and works out what is left from
them. `CruUmowy` folds them into a record per contract. So stopping is free:
Ctrl+C, SIGTERM or `--max-minutes` ends the run after the request in hand, what
was read is written, and the next run carries on.

A contract the register withdraws after it was read stays in the log: nothing
says that it is gone but a new listing of its day.

Exit codes: 0 when nothing is left to read, or the run was asked to stop; 75 -
try again later - when the time ran out, the register stopped answering, or
some of what was asked got no answer; 1 for anything else.

A run that asks anything reports to koryta.pl/admin/procesy (`stores.job_runs`).
"""

import argparse
import signal
import sys
import time
from collections import Counter
from collections.abc import Callable, Sequence
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta
from functools import partial
from pathlib import Path

from uuid_extensions import uuid7str  # type: ignore

from conductor import setup_context
from jobs.krs_odpis import one_crawler
from jobs.krs_register_owners import (
    DEADLINE,
    EXIT_TRY_LATER,
    MAX_CONSECUTIVE_FAILURES,
    stop_rule,
)
from jobs.krs_register_owners.log import ResponseLog
from jobs.rejestr_umow.client import DETAILS_EVERY, NoAnswer, Register
from jobs.rejestr_umow.listing import check_filters, list_day
from scrapers.cru.register import (
    DETAILS,
    FIRST_DAY,
    KINDS,
    LISTINGS,
    STATUS_FAILED,
    STATUS_NOT_FOUND,
    STATUS_OK,
    DetailRead,
    Known,
    Listing,
    listings,
    owed,
    read_known,
    read_listing,
)
from scrapers.stores import Context
from scrapers.stores.file import DownloadableFile
from stores import config
from stores.job_runs import ERRORS_KEPT, FinalState, JobRun
from stores.storage import Client, warsaw_tz

#: Held for the length of a run: the log is read as one crawl after another.
LOCK = Path.home() / ".cache/koryta/locks/rejestrumow.lock"

#: How long a day has to be over before it is listed.
SETTLED_AFTER = timedelta(hours=3)

#: The least worth, in PLN, of the contracts each round over the days reads.
TIERS = (100_000, 20_000, 5_000, 0)

#: How many of the contracts that gave no answer before a run asks about again,
#: the longest ago first. The rounds leave them out, so that one that never
#: answers costs a run a minute and a half and keeps no other waiting. Fewer
#: than the failures in a row that end a run.
AGAIN = 10

#: Answers per part of the log: some twenty minutes, the most a hard kill loses.
FLUSH_EVERY = 250

#: As /admin/procesy counts a run: days listed, and the contracts listed that
#: have no answer yet.
DAYS_LISTED = "days_listed"
WAITING = "waiting"


class Stopped(Exception):
    """The run ends before its work does: why, and the exit code for it."""

    def __init__(self, reason: str, code: int):
        super().__init__(reason)
        self.reason = reason
        self.code = code


def parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="koryta_rejestr_umow", description=(__doc__ or "").split("\n")[0]
    )
    parser.add_argument(
        "--max-minutes",
        type=float,
        help="Stop asking this many minutes after the start and leave the rest "
        "to the next run (exit 75). Default: no limit.",
    )
    parser.add_argument(
        "--details-every",
        type=float,
        default=DETAILS_EVERY,
        help="Seconds from one contract's details to the next. The register "
        "refuses an address that asks faster than its limit.",
    )
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="Say what is left to read; ask nothing.",
    )
    return parser


def days_over(now: datetime) -> list[date]:
    """Every day of the register that is over, the newest first."""
    last = (now - SETTLED_AFTER).date() - timedelta(days=1)
    return [last - timedelta(days=n) for n in range((last - FIRST_DAY).days + 1)]


def drop_broken_copies(ctx: Context) -> None:
    """Deletes the local copies of parts that a power cut left empty or short.

    Nothing looks at a copy again once it is there, so a run would trip over it
    at every start. Without it the part is fetched anew.
    """
    for log in (LISTINGS, DETAILS):
        for ref in ctx.io.list_files(log):
            assert isinstance(ref, DownloadableFile)
            copy = Path(config.DOWNLOADED_DIR) / ref.filename
            if copy.exists() and copy.stat().st_size != ref.size:
                print(f"{copy} is not the {ref.size} bytes of {ref.url}; fetching anew")
                copy.unlink()


@dataclass
class Left:
    """What is left to read of the days that are over."""

    known: Known
    #: The listings to make, by kind and day.
    unlisted: list[tuple[str, date]] = field(default_factory=list)
    #: The contracts listed that have to be asked about: the newest day that
    #: names each, and its worth.
    waiting: dict[str, tuple[str, float]] = field(default_factory=dict)

    def add(self, listing: Listing) -> None:
        for id_umowy, worth in owed(listing, self.known.answered).items():
            if self.waiting.get(id_umowy, ("", 0))[0] < listing.day:
                self.waiting[id_umowy] = (listing.day, worth)

    def from_worth(self, least: float) -> list[tuple[str, str]]:
        """The days and ids of the contracts worth `least`, the newest day first,
        but for the ones that gave no answer before."""
        found = [
            (day, id_umowy)
            for id_umowy, (day, worth) in self.waiting.items()
            if worth >= least and id_umowy not in self.known.failed
        ]
        return sorted(found, key=lambda item: item[0], reverse=True)

    def __str__(self) -> str:
        worths = [worth for _, worth in self.waiting.values()]
        tiers = ", ".join(
            f"{sum(worth >= least for worth in worths)} from {least} PLN"
            for least in TIERS
        )
        return f"{len(self.unlisted)} listings to make; contracts waiting: {tiers}"


def left_to_read(ctx: Context, days: Sequence[date], known: Known) -> Left:
    held = listings(ctx)
    left = Left(known)
    for day in days:
        for kind in KINDS:
            if ref := held.get((kind, day.isoformat())):
                left.add(read_listing(ctx, ref))
            else:
                left.unlisted.append((kind, day))
    return left


class Crawl:
    """One run over what is left."""

    def __init__(
        self,
        left: Left,
        register: Register,
        create: Callable[[str, bytes], str],
        run: str,
        status: JobRun | None = None,
        now: Callable[[], datetime] = lambda: datetime.now(warsaw_tz),
    ):
        self.left = left
        self.register = register
        self.create = create
        self.run = run
        self.status = status
        self.now = now
        self.log = ResponseLog(create, run, FLUSH_EVERY, prefix=DETAILS.prefix)
        self.counts: Counter[str] = Counter(
            {STATUS_OK: 0, STATUS_NOT_FOUND: 0, STATUS_FAILED: 0, DAYS_LISTED: 0}
        )
        self.counts[WAITING] = len(left.waiting)
        self.errors: list[str] = []
        self._misses = 0

    @property
    def asked(self) -> int:
        return sum(self.counts[s] for s in (STATUS_OK, STATUS_NOT_FOUND, STATUS_FAILED))

    def walk(self) -> None:
        """Reads what is left; `Stopped` when it has to end first."""
        try:
            check_filters(self.register, self.now().date())
            for kind, day in list(self.left.unlisted):
                self._report(f"lista umów z {day}")
                self._list(kind, day)
            failed = [i for i in self.left.known.failed if i in self.left.waiting]
            for id_umowy in failed[:AGAIN]:
                self._report("umowy bez odpowiedzi, jeszcze raz")
                self._read(id_umowy)
            for least in TIERS:
                which = f"umowy od {least} zł" if least else "pozostałe umowy"
                for day_named, id_umowy in self.left.from_worth(least):
                    self._report(f"{which} z {day_named}")
                    self._read(id_umowy)
        finally:
            self.log.flush()

    def _list(self, kind: str, day: date) -> None:
        try:
            listing = list_day(self.register, kind, day, self.run, self.now)
        except NoAnswer as e:
            self._miss(str(e))
            return
        self._misses = 0
        self.create(listing.part_name, listing.to_bytes())
        self.left.unlisted.remove((kind, day))
        self.left.add(listing)
        self.counts[DAYS_LISTED] += 1
        self.counts[WAITING] = len(self.left.waiting)

    def _read(self, id_umowy: str) -> None:
        body, status, error = None, STATUS_FAILED, None
        try:
            body = self.register.details(id_umowy)
            status = STATUS_OK if body else STATUS_NOT_FOUND
        except NoAnswer as e:
            error = str(e)
        read_at = self.now().isoformat(timespec="seconds")
        self.log.add(DetailRead(id_umowy, read_at, status, error, self.run, body))
        self.left.known.note(id_umowy, status, read_at[:10])
        if status != STATUS_FAILED:
            del self.left.waiting[id_umowy]
        self.counts[status] += 1
        self.counts[WAITING] = len(self.left.waiting)
        if status == STATUS_OK:
            self._misses = 0
        else:
            self._miss(error)

    def _miss(self, error: str | None) -> None:
        """Counts what brought no contract. Twenty in a row are the register's
        doing, whatever it says of each."""
        if error:
            print(error)
            if len(self.errors) < ERRORS_KEPT:
                self.errors.append(error)
        self._misses += 1
        if self._misses >= MAX_CONSECUTIVE_FAILURES:
            raise Stopped(f"{self._misses} answers in a row failed", EXIT_TRY_LATER)

    def _report(self, phase: str) -> None:
        if self.status is not None:
            self.status.progress(self.asked, counters=self.counts, phase=phase)


def run_crawl(crawl: Crawl) -> tuple[FinalState, str | None, int]:
    """Walks what is left: how the run ended, why it stopped early, its exit code."""
    try:
        crawl.walk()
    except Stopped as stop:
        refusing = stop.code and stop.reason != DEADLINE
        return "failed" if refusing else "partial", stop.reason, stop.code
    except NoAnswer as e:  # to the check of the filters, ahead of anything else
        return "failed", str(e), EXIT_TRY_LATER
    except KeyboardInterrupt:
        return "partial", "przerwany", 0
    if crawl.left.unlisted or crawl.left.waiting:
        return "partial", "część umów bez odpowiedzi", EXIT_TRY_LATER
    return "succeeded", None, 0


def main(argv: Sequence[str] | None = None) -> int:
    started = time.monotonic()
    args = parser().parse_args(argv)
    # What `setup_context` builds reads flags of its own off sys.argv.
    sys.argv = sys.argv[:1]
    with one_crawler(LOCK, "rejestrumow.gov.pl"):
        ctx, _ = setup_context()
        drop_broken_copies(ctx)
        known = read_known(ctx)
        left = left_to_read(ctx, days_over(datetime.now(warsaw_tz)), known)
        print(f"{len(known.answered)} contracts read so far; {left}")
        if args.dry_run or not (left.unlisted or left.waiting):
            return 0

        signalled = False

        def on_sigterm(signum, frame):
            nonlocal signalled
            signalled = True

        deadline = started + args.max_minutes * 60 if args.max_minutes else None
        stop_now = stop_rule(deadline, lambda: signalled)

        def before_each_request() -> None:
            reason, code = stop_now()
            if reason:
                raise Stopped(reason, code)

        run = uuid7str()
        previous = signal.signal(signal.SIGTERM, on_sigterm)
        try:
            with JobRun("rejestr_umow", run_id=run, unit="umów") as status:
                assert DETAILS.bucket is not None
                create = partial(
                    Client().create_object,
                    DETAILS.bucket,
                    content_type="application/gzip",
                )
                register = Register(
                    details_every=args.details_every, before=before_each_request
                )
                crawl = Crawl(left, register, create, run, status)
                state, reason, code = run_crawl(crawl)
                status.finish(
                    state,
                    stop_reason=reason,
                    errors=crawl.errors,
                    exit_code=code,
                    counters=crawl.counts,
                    done=crawl.asked,
                )
        finally:
            signal.signal(signal.SIGTERM, previous)
        print(f"{state}{f' ({reason})' if reason else ''}: {dict(crawl.counts)}")
        return code
