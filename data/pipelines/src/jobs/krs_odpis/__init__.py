"""Fetch odpisy pełne from the ministry's public KRS search service.

    koryta_krs_odpis                       # the companies ScrapeRejestrIO lists
    koryta_krs_odpis --krs-file todo.tsv   # KRS numbers, one a line, TAB P|S optional
    koryta_krs_odpis --graph --changed-since 2026-09-25
                                           # every company the pipelines know that
                                           # the bulletin names since that day
    koryta_krs_odpis --graph --changed-since 2026-10-08 --overdue 20 \
        --queue --missing site --max 300   # the night's: then 20 that earlier
                                           # runs owe an answer, then the ones
                                           # the paid job owes rejestr.io for,
                                           # then the public companies with no
                                           # odpis on file, then the site's
                                           # private ones with none
    python -m jobs.krs_odpis --dry-run     # report the plan, ask nothing

The free half of what `koryta_scrape_krs_paid` buys about a company. An odpis
pełny names everybody who has sat on its organs, owned it or held its prokura,
with the register entries that began and ended each seat, and
`scrapers.krs.odpis_history` reads that into dated seats.

- `search` is the signed client for the service behind the register's search
  page, which serves the odpis unmasked;
- `store` files each document in the crawl bucket as it came, from the
  register that has the body now;
- `plan` decides which companies are asked, and in which register first;
- `crawl` asks, politely, and stops when the service tires;
- `log` keeps the run record in the shared cache.

What a run asks about: by default, every company `ScrapeRejestrIO` lists,
rebuilt first as the other KRS jobs do, with the person feeds left to the paid
job; or the KRS numbers in a file; or, with ``--graph``, every company in
`CompaniesKRS` -- the companies whose people `PeopleKRSCombined` takes from an
odpis. ``--changed-since`` keeps only those the bulletin names on or after a
day, which is the weekly refresh: the register's entries are in the odpis the
day they are made, where rejestr.io's lag them. An odpis already on file is
asked for again only when the bulletin names the entry since, or when the file
of KRS numbers says S of a body whose odpis is P's. ``--overdue``
then adds up to so many of the companies an earlier run owes an answer, the
longest waiting first: the last try got none, or no run asked while the entry
was new, and the odpis on file is still the one from before it. ``--queue``
then adds the companies whose rejestr.io connections `ScrapeRejestrIO` owes,
as the last KRS job built it - the paid job buys those only once a free odpis
was asked for and did not come - the public ones first. ``--missing
public`` then adds the graph's public companies with no odpis on file at all,
which the bulletin may never name again, the live ones before those struck off.
``--missing site`` then adds the companies the site has a page for and the
pipeline calls private, in `CompaniesLikelyPublic`'s order, so that a public
owner only the odpis names is read at all; ``--missing all`` then every other
private one. A company the service last said is in neither register is left
out. At most ``--max`` companies a run,
all of these together: the service slows down after about 1,000 documents a
run.

Stopping is free at any point: Ctrl+C or SIGTERM ends the run after the
document in hand, and a document is in the bucket before it is counted. One
crawler per IP -- the service's limits are per address -- so a second run
refuses to start while one holds the lock.

Exit codes: 0 when everything asked was answered (fetched, or in neither
register); 75 when the service stopped answering, or some companies were left
without an answer -- try again later; 130 when interrupted; 1 for anything else.
Afterwards ``koryta PeopleKRSCombined --refresh KrsOdpisSeats --refresh
KrsOdpisEntries`` parses what arrived, and `ScrapeRejestrIO` stops buying the
connections of every company whose people now come from a current odpis. One
command, not two: `koryta` builds its refresh tree for the first pipeline it
reads, so a second one named beside it is read from disk, stale.
"""

import argparse
import contextlib
import fcntl
import os
import signal
import sys
import typing
from collections import Counter
from collections.abc import Iterator, Sequence
from dataclasses import dataclass, field
from datetime import date, datetime
from functools import partial
from pathlib import Path

import pandas as pd
import requests
from uuid_extensions import uuid7str  # type: ignore

from analysis.likely_public import CompaniesLikelyPublic
from conductor import setup_context
from jobs.krs_common import PINNED, REFRESH_PIPELINES
from jobs.krs_odpis import crawl, search, store
from jobs.krs_odpis.log import FLUSH_EVERY, RunLog
from jobs.krs_odpis.plan import (
    MISSING,
    MISSING_ALL,
    MISSING_SITE,
    Candidate,
    Plan,
    changed_since,
    from_graph,
    from_queries,
    joined,
    overdue,
    owed_by_the_queue,
    read_krs_file,
    register_hints,
    report,
    select,
    without_odpis,
)
from scrapers.krs import odpis_files
from scrapers.krs.columns import padded_krs
from scrapers.krs.list import CompaniesKRS
from scrapers.krs.odpis_attempts import (
    RUN_BUCKET,
    RUN_LOG,
    STATUSES,
    KrsOdpisAttempts,
)
from scrapers.krs.scrape import KRSAlreadyScraped, ScrapeRejestrIO, settled_registers
from scrapers.krs.updates import KRSUpdates, latest_changes
from scrapers.stores import Context, ProcessPolicy
from stores.job_runs import ERRORS_KEPT, FinalState, JobRun
from stores.storage import CRAWLED_BUCKET, Client, warsaw_tz

#: Held for the length of a crawl, by this job and by `jobs.krs_nip`, which asks
#: the same service. The CRU crawl's scripts predate it and do not take it; do
#: not run them beside either.
LOCK = Path.home() / ".cache/koryta/locks/wyszukiwarka-krs-api.lock"

#: How many companies a run asks about at most. A clean session of the service
#: served ~1,000-2,900 documents before 2026-09-24; past that the stop rule,
#: not this cap, is what usually ends a run.
DEFAULT_MAX = 1000

EXIT_INTERRUPTED = 130


class CrawlerRunning(RuntimeError):
    """Another crawl of the service holds the lock."""


@contextlib.contextmanager
def one_crawler(path: Path = LOCK) -> Iterator[None]:
    path.parent.mkdir(parents=True, exist_ok=True)
    with open(path, "a+", encoding="utf-8") as handle:
        try:
            fcntl.flock(handle, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            raise CrawlerRunning(
                f"another crawl of {odpis_files.HOST} holds {path}: one crawler "
                f"per IP, since the service's limits are per address"
            ) from None
        try:
            yield
        finally:
            fcntl.flock(handle, fcntl.LOCK_UN)


def warsaw_day() -> str:
    return datetime.now(warsaw_tz).date().isoformat()


def iso_day(text: str) -> str:
    try:
        return date.fromisoformat(text).isoformat()
    except ValueError:
        raise argparse.ArgumentTypeError(f"not a day: {text!r} (YYYY-MM-DD)") from None


def parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="koryta_krs_odpis", description=(__doc__ or "").split("\n")[0]
    )
    source = parser.add_mutually_exclusive_group()
    source.add_argument(
        "--krs-file",
        help="KRS numbers to ask about, one a line, optionally TAB and P or S "
        "(the krs_todo.tsv shape). Default: the companies ScrapeRejestrIO lists.",
    )
    source.add_argument(
        "--graph",
        action="store_true",
        help="Ask about the companies CompaniesKRS knows, the public ones first.",
    )
    parser.add_argument(
        "--changed-since",
        type=iso_day,
        help="Only the companies the KRS bulletin names on or after this day.",
    )
    parser.add_argument(
        "--overdue",
        type=int,
        default=0,
        metavar="N",
        help="With --graph: after the companies --changed-since keeps, ask "
        "about up to N an earlier run owes an answer, the longest waiting "
        "first, under the same --max: the last try got none, or the odpis on "
        "file is from before the company's last entry. Default: %(default)s.",
    )
    parser.add_argument(
        "--queue",
        action="store_true",
        help="With --graph: after the companies --changed-since keeps, ask "
        "about the ones ScrapeRejestrIO owes rejestr.io connections for, as "
        "the last KRS job left it, under the same --max.",
    )
    parser.add_argument(
        "--missing",
        choices=MISSING,
        help="With --graph: after the companies --changed-since keeps, ask "
        "about the graph's public companies with no odpis pełny on file "
        "(public), then the site's companies the pipeline calls private, most "
        "likely public first (site), then every other private one (all), under "
        "the same --max.",
    )
    parser.add_argument(
        "--max",
        type=int,
        default=DEFAULT_MAX,
        help=f"Companies to ask about at most this run (default {DEFAULT_MAX}).",
    )
    parser.add_argument(
        "--interval",
        type=float,
        default=search.REQUEST_INTERVAL,
        help="Seconds between requests. A government service that asks for no "
        "key; keep it polite.",
    )
    parser.add_argument(
        "--flush-every",
        type=int,
        default=FLUSH_EVERY,
        help="Attempts per part of the run record - the most a hard kill loses.",
    )
    parser.add_argument(
        "--dry-run", action="store_true", help="Report the plan; ask nothing."
    )
    parser.add_argument(
        "--no-backup",
        action="store_true",
        help="Neither restore pipeline outputs from the shared cache nor upload "
        "them there, as `koryta --no-backup`. The PDFs and the run record are "
        "written either way.",
    )
    return parser


@dataclass
class Sources:
    """The two pipelines a plan reads besides its candidates.

    The queue's own when it built its tree, which rebuilt both and holds them
    in memory. Built afresh they read their outputs from disk again: the
    bulletin alone is 143 MB and took 26 s on 2026-10-02.
    """

    updates: KRSUpdates = field(default_factory=KRSUpdates)
    scraped: KRSAlreadyScraped = field(default_factory=KRSAlreadyScraped)
    #: The odpisy on file, from one listing of the bucket a run.
    listed: dict[str, odpis_files.StoredOdpis] | None = None

    def stored(self, ctx: Context) -> dict[str, odpis_files.StoredOdpis]:
        if self.listed is None:
            self.listed = odpis_files.stored_odpisy(ctx)
        return self.listed


def queue_candidates(ctx: Context, sources: Sources) -> list[Candidate]:
    queue = ScrapeRejestrIO()
    candidates = from_queries(queue.read_or_process_list(ctx))
    sources.updates, sources.scraped = queue.updates, queue.already_scraped
    return candidates


def graph_companies(ctx: Context) -> pd.DataFrame:
    return CompaniesKRS().read_or_process(ctx)


def newest_attempts(ctx: Context) -> dict[str, tuple[str, str]]:
    """KRS number to how the newest attempt the run record holds ended, and
    when."""
    attempts = KrsOdpisAttempts().read_or_process(ctx)
    if attempts is None or attempts.empty:
        return {}
    ended = zip(attempts["status"].astype(str), attempts["at"].astype(str))
    return dict(zip(padded_krs(attempts["krs"]), ended))


def last_attempts(ctx: Context) -> dict[str, str]:
    """KRS number to how the newest attempt the run record holds ended."""
    return {krs: status for krs, (status, _) in newest_attempts(ctx).items()}


def overdue_candidates(
    ctx: Context,
    companies: pd.DataFrame,
    sources: Sources,
    changes: dict[str, str],
    limit: int,
) -> list[Candidate]:
    stored = sources.stored(ctx)
    return overdue(companies, newest_attempts(ctx), stored, changes, limit)


def owed_candidates(
    ctx: Context, companies: pd.DataFrame, attempts: dict[str, str]
) -> list[Candidate]:
    # Read as the last KRS job left it: `main` pins it, so the bulletin
    # refreshed under this run does not rebuild it.
    queued = from_queries(ScrapeRejestrIO().read_or_process_list(ctx))
    return owed_by_the_queue(queued, companies, attempts)


def site_order(ctx: Context) -> list[str]:
    """The site's companies the pipeline calls private, most likely public first.

    `CompaniesLikelyPublic` as the night last built it, which is once a week,
    read and never rebuilt: its tree is the export's and most of the
    pipelines', far more than this step has minutes for. With no copy on
    file, or half of one from a night stopped while it wrote it, it is
    nothing, and the run asks for the public ones alone.
    """
    try:
        leads = CompaniesLikelyPublic().read(ctx)
    except (FileNotFoundError, ValueError):
        leads = None
    if leads is None or leads.empty:
        print("  [WARN] No CompaniesLikelyPublic to read: no site companies asked.")
        return []
    return list(padded_krs(leads["krs"]))


def missing_candidates(
    ctx: Context, companies: pd.DataFrame, sources: Sources, scope: str
) -> list[Candidate]:
    return without_odpis(
        companies,
        sources.stored(ctx),
        last_attempts(ctx),
        private=scope == MISSING_ALL,
        site=site_order(ctx) if scope in (MISSING_SITE, MISSING_ALL) else (),
    )


def bulletin_changes(ctx: Context, sources: Sources) -> dict[str, str]:
    return latest_changes(sources.updates.read_or_process(ctx))


def make_plan(
    ctx: Context,
    candidates: Sequence[Candidate],
    changes: dict[str, str],
    today: str,
    limit: int,
    sources: Sources,
) -> Plan:
    stored = sources.stored(ctx)
    settled = settled_registers(sources.scraped.read_or_process(ctx))
    return select(candidates, stored, changes, register_hints(settled), today, limit)


def main(argv: Sequence[str] | None = None) -> int:
    args = parser().parse_args(argv)
    if (args.missing or args.overdue) and not args.graph:
        parser().error(
            "--missing and --overdue ask about the graph's companies: add --graph"
        )
    if args.queue and not args.graph:
        parser().error(
            "--queue adds the queue's companies to a graph run, and without "
            "--graph or --krs-file the run asks the queue's alone: add --graph"
        )
    if args.no_backup:
        os.environ["DISABLE_BACKUP"] = "1"
    # Pipelines read sys.argv themselves - PeoplePKW takes --limit, and anything
    # argparse abbreviates to it - so the job's own flags must not reach them.
    sys.argv = sys.argv[:1]

    # The bulletin is what says an odpis on file is out of date, so every route
    # rebuilds it. The queue's tree reaches it through KRSNeedsRefresh, with the
    # rest of REFRESH_PIPELINES, as the other KRS jobs have it. The policy
    # builds its tree for the first pipeline a run reads and for no other, so
    # on the other routes the bulletin is read before anything else.
    queue = not (args.krs_file or args.graph)
    refresh = set(REFRESH_PIPELINES) if queue else {"KRSUpdates"}
    if args.missing or args.queue or args.overdue:
        # The fold of this job's own record, which grows with every run.
        refresh.add("KrsOdpisAttempts")
    # The queue's people half is the paid job's, so its merge is held: rebuilt
    # under this job it was 42 s and most of a 10 GB peak on 2026-10-02.
    pinned = set(PINNED)
    if args.queue:
        # The bulletin refreshed would rebuild the queue too: REFRESH_PIPELINES'
        # tree, ~6 min of the paid step's 7 on 2026-10-06. The night's krs_free
        # has built it minutes before, and the paid step builds it again after.
        pinned.add("ScrapeRejestrIO")
    ctx, _ = setup_context(policy=ProcessPolicy(refresh, exclude_refresh=pinned))
    sources = Sources()
    if queue:
        candidates, source = queue_candidates(ctx, sources), "ScrapeRejestrIO"
    changes = bulletin_changes(ctx, sources)
    if args.krs_file:
        candidates, source = read_krs_file(Path(args.krs_file)), args.krs_file
    elif args.graph:
        companies = graph_companies(ctx)
        candidates, source = from_graph(companies), "CompaniesKRS"
    if args.changed_since:
        candidates = changed_since(candidates, changes, args.changed_since)
        source += f" the bulletin names since {args.changed_since}"
    if args.overdue:
        named = len(candidates)
        late = overdue_candidates(ctx, companies, sources, changes, args.overdue)
        candidates = joined(candidates, late)
        more = len(candidates) - named
        source += f", then {more:,} more an earlier run owes an answer"
    if args.queue:
        named = len(candidates)
        owed = owed_candidates(ctx, companies, last_attempts(ctx))
        candidates = joined(candidates, owed)
        more = len(candidates) - named
        source += f", then {more:,} more the paid job owes rejestr.io for"
    if args.missing:
        named = len(candidates)
        gap = missing_candidates(ctx, companies, sources, args.missing)
        candidates = joined(candidates, gap)
        more = len(candidates) - named
        source += f", then {more:,} more ({args.missing}) with no odpis on file"
    plan = make_plan(ctx, candidates, changes, warsaw_day(), args.max, sources)
    print(report(plan, candidates, source))
    if args.dry_run or not plan.asks:
        return 0
    with one_crawler():
        return run(plan, args.interval, args.flush_every)


def run_state(result: crawl.Result) -> FinalState:
    """How a run ended, for /admin/procesy. Twenty attempts in a row with no
    answer is the service refusing; stopping because it slowed down, or
    leaving companies the gateway ate for the next run, is how this job is
    meant to end on a busy day."""
    if result.stopped.endswith(crawl.REFUSING):
        return "failed"
    return "partial" if result.code else "succeeded"


def run(
    plan: Plan,
    interval: float,
    flush_every: int,
    client: typing.Any | None = None,
    session: typing.Any | None = None,
    status: JobRun | None = None,
) -> int:
    """Ask about every company in the plan, keeping each document and each attempt."""
    client = client or Client()
    session = session or requests.Session()
    record_id = uuid7str()
    # The page at /admin/procesy shows the run under the run record's own id,
    # so the one can be found from the other.
    status = status or JobRun(
        "krs_odpis", run_id=record_id, unit="firm", total=len(plan.asks)
    )
    attempts: Counter[str] = Counter(dict.fromkeys(STATUSES, 0))
    asked: set[str] = set()

    def record(outcome: crawl.Outcome) -> None:
        log.add(outcome)
        attempts[outcome.status] += 1
        asked.add(outcome.krs)
        status.progress(len(asked), counters=attempts)

    log = RunLog(
        partial(client.create_object, RUN_BUCKET, content_type="application/gzip"),
        record_id,
        flush_every,
    )
    put = partial(client.create_object, CRAWLED_BUCKET, content_type="application/pdf")

    def fetch(ask):
        return store.fetch_and_store(
            ask.krs, ask.registers, put, warsaw_day(), session=session
        )

    stop = False

    def on_sigterm(signum, frame):
        nonlocal stop
        stop = True

    # Everything from the start on is inside the handlers, the last flush of
    # the run record included: a part failing to write once the crawl had
    # returned used to skip every `finish`, and left the run "running" until
    # the page called it stalled. `finish` keeps its first call, so a crawl
    # interrupted and then recorded is still the partial run it was.
    status.start()
    try:
        previous = signal.signal(signal.SIGTERM, on_sigterm)
        try:
            result = crawl.crawl(
                plan.asks, fetch, record, interval, should_stop=lambda: stop
            )
        finally:
            log.flush()
            signal.signal(signal.SIGTERM, previous)
    except KeyboardInterrupt:
        print("Interrupted; what was fetched is in the bucket")
        status.finish(
            "partial",
            stop_reason="przerwany",
            exit_code=EXIT_INTERRUPTED,
            done=len(asked),
        )
        return EXIT_INTERRUPTED
    except BaseException as problem:
        status.finish(
            "failed",
            stop_reason=f"raised {type(problem).__name__}",
            errors=[repr(problem)],
            done=len(asked),
        )
        raise

    final = Counter(o.status for o in result.final().values())
    errors = [f"{o.krs}: {o.error}" for o in result.final().values() if o.error]
    status.finish(
        run_state(result),
        stop_reason=result.stopped or None,
        errors=errors[:ERRORS_KEPT],
        exit_code=result.code,
        counters={**dict.fromkeys(STATUSES, 0), **final},
        done=len(result.final()),
    )
    print(
        f"Asked about {len(result.final()):,} companies: {dict(final)}"
        + (f"; stopped: {result.stopped}" if result.stopped else "")
    )
    print(
        f"{log.attempts_written:,} attempts recorded in {len(log.written)} parts "
        f"under gs://{RUN_BUCKET}/{RUN_LOG.prefix}"
    )
    if final.get("fetched"):
        print(
            "Parse them: koryta PeopleKRSCombined "
            "--refresh KrsOdpisSeats --refresh KrsOdpisEntries"
        )
    return result.code
