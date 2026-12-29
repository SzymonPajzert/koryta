"""Download the frozen benchmark's snapshots, day by day, resumably.

The benchmark wants the state of koryta.pl on the days a decision fell on, so
this walks a date range and writes one directory per day, in the same shape
`fetch_snapshot.py` writes for a single day:

    snapshots/2026-08-03/nodes.jsonl
    snapshots/2026-08-03/votes.jsonl
    ...
    snapshots/2026-12-28/audit.jsonl    # the last day carries the whole log

Only the named collections are read: `Snapshot.collection` reads lazily, so a
day costs those four and not the export's whole twelve. `nodes` alone carries
the person and the precomputed `stats` that replaces `edges`, `extractions` and
`notes`; `votes` is fetched in full because `stats` keeps only a boolean of the
human votes.

`audit` is read only on the last day of the range. It is the append-only log of
moderator decisions, so the last export carries every decision ever made -
including those from before `audit` joined the export's `collectionIds`, which
is why the August and September exports have no `audit` at all. Taking it every
day would re-read the same growing log 148 times.

A day already accounted for is skipped: every collection asked for is either
written as a file, or one the export never took. The two are told apart with
`is_exported`, so a day is not fetched again just because the export had no
`audit` - and a day that lost a collection to a failed download is fetched
again, which a marker would have hidden.

`--overwrite` fetches every day again and deletes each day's directory before
writing it, so what is left is the export and nothing else. Nothing here fetches
a day in a loop: a day is either taken once, or taken once more for a reason
that is said aloud.

    uv run koryta_snapshot_range --from 2026-08-03 --to 2026-12-28

Days written next to each other can be read together by `build_benchmark.py`,
which turns the stack into one row per decision.
"""

import argparse
import datetime
import pathlib
import shutil

from conductor import setup_context
from scrapers.koryta.snapshot import (
    export_dates,
    is_complete,
    is_exported,
    load_snapshot,
)
from scripts.fetch_snapshot import write_collections

#: `data/pipelines`, where the snapshots belong. Taken from this file rather
#: than from the working directory, so that a run from anywhere writes next to
#: the snapshots already there instead of into whatever directory the shell
#: happens to be in.
ROOT = pathlib.Path(__file__).resolve().parents[2]

#: What the benchmark reads. `nodes` holds the person and the precomputed
#: `stats`; `audit` holds the decision itself; `votes` holds the human votes
#: that `stats` only summarises as a boolean; and the two `declaration*`
#: collections hold the BIP channel.
COLLECTIONS = [
    "nodes",
    "audit",
    "votes",
    "declarationCandidacies",
    "declarationPublications",
]

#: Collections whose export holds the whole history rather than one day of it.
#: `audit` is the log of moderator decisions and its documents are never
#: rewritten, so the export taken on the last day of a range carries every
#: decision in it - including the ones from before `audit` was added to the
#: export's `collectionIds`. Read once, not daily.
CUMULATIVE = ["audit"]


def night_export(ctx, stamps: list[str], day: str) -> str | None:
    """The earliest complete export of `day`, or None when the day has none.

    The export runs at 02:00 Warsaw, and ran twice a day until 2026-11-20, so
    the *night* export is taken rather than the afternoon's - the same choice
    `fetch_snapshot.py` makes, so the two scripts write comparable days.
    """
    for stamp in sorted(stamp for stamp in stamps if stamp.startswith(day)):
        if is_complete(ctx, stamp):
            return stamp
    return None


def days(start: datetime.date, end: datetime.date, every: int):
    """`start`, then every `every`-th day, through `end`."""
    day = start
    while day <= end:
        yield day
        day += datetime.timedelta(days=every)


def daily(collections: list[str]) -> list[str]:
    """`collections` minus the ones the last day of the range covers alone."""
    return [name for name in collections if name not in CUMULATIVE]


def last_day(start: datetime.date, end: datetime.date, every: int) -> datetime.date:
    """The last day `days(start, end, every)` yields."""
    return start + datetime.timedelta(days=((end - start).days // every) * every)


def day_is_done(ctx, out: pathlib.Path, stamp: str, collections: list[str]) -> bool:
    """Whether `out` accounts for every collection asked for.

    A file means the documents were written. No file means either that the
    export never took the collection or that the download failed, and
    `is_exported` tells the two apart - only the second means the day has to be
    taken again.
    """
    for collection in collections:
        if (out / f"{collection}.jsonl").is_file():
            continue
        if is_exported(ctx, stamp, collection):
            return False
    return True


def main(argv=None) -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--from", dest="start", required=True, help="First day, YYYY-MM-DD")
    parser.add_argument("--to", dest="end", required=True, help="Last day, YYYY-MM-DD")
    parser.add_argument("--every", type=int, default=1, help="Take every Nth day")
    parser.add_argument(
        "--out-root",
        default=str(ROOT / "snapshots"),
        help="Where the day directories go (default: data/pipelines/snapshots)",
    )
    parser.add_argument(
        "--collections",
        nargs="+",
        default=COLLECTIONS,
        help="Collections to keep (default: what the benchmark reads)",
    )
    parser.add_argument(
        "--overwrite",
        action="store_true",
        help="Fetch every day again, deleting each day already on disk first",
    )
    args = parser.parse_args(argv)

    ctx, _ = setup_context()
    stamps = list(export_dates(ctx))
    root = pathlib.Path(args.out_root)
    root.mkdir(parents=True, exist_ok=True)

    start = datetime.date.fromisoformat(args.start)
    end = datetime.date.fromisoformat(args.end)
    final = last_day(start, end, args.every)

    fetched = skipped = absent = 0
    for day in days(start, end, args.every):
        name = day.isoformat()
        out = root / name
        # The cumulative collections ride along with the last day, whose export
        # is the one that holds the whole history.
        wanted = args.collections if day == final else daily(args.collections)

        stamp = night_export(ctx, stamps, name)
        if stamp is None:
            print(f"{name}: no complete export", flush=True)
            absent += 1
            continue

        if not args.overwrite and day_is_done(ctx, out, stamp, wanted):
            skipped += 1
            continue

        if out.is_dir():
            # Overwriting takes the day as it comes, so nothing survives from an
            # older reading of the same export - a collection that is gone now
            # would otherwise keep sitting there as if it were still part of it.
            shutil.rmtree(out)
        out.mkdir(parents=True, exist_ok=True)

        snapshot = load_snapshot(ctx, stamp)
        write_collections(snapshot, out, wanted, prefix=f"{name}  ")

        fetched += 1

    print(
        f"done: {fetched} fetched, {skipped} already on disk, {absent} without an export",
        flush=True,
    )


if __name__ == "__main__":
    main()
