"""Download the frozen benchmark's snapshots, day by day, resumably.

The benchmark wants the state of koryta.pl on the days a decision fell on, so
this walks a date range and writes one directory per day, in the same shape
`fetch_snapshot.py` writes for a single day:

    snapshots/2026-08-03/nodes.jsonl
    snapshots/2026-08-03/audit.jsonl
    ...

Only the named collections are read: `Snapshot.collection` reads lazily, so a
day costs those five and not the export's whole twelve. `nodes` alone carries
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

    uv run python src/scripts/fetch_snapshots.py --from 2026-08-03 --to 2026-12-28

Days written next to each other can be read together by `build_benchmark.py`,
which turns the stack into one row per decision.
"""

import argparse
import datetime
import json
import pathlib

from conductor import setup_context
from scrapers.koryta.snapshot import (
    export_dates,
    is_complete,
    is_exported,
    load_snapshot,
)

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

#: Written into a day's directory once the day is finished, holding one entry
#: per requested collection: the document count, or null when the export never
#: took that collection. Its presence - not the .jsonl files - is what makes a
#: day count as done.
DONE_MARKER = "done.json"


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


def day_is_done(out: pathlib.Path, collections: list[str], force: bool) -> bool:
    """Whether `out` already holds an answer for each collection asked for.

    Read from the marker, not from the files: a collection the export never took
    leaves no file behind, and a day is finished even when the answer is "the
    export does not have it".
    """
    if force:
        return False
    marker = out / DONE_MARKER
    if not marker.is_file():
        return False
    try:
        answered = json.loads(marker.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return False
    return isinstance(answered, dict) and all(name in answered for name in collections)


def main(argv=None) -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--from", dest="start", required=True, help="First day, YYYY-MM-DD")
    parser.add_argument("--to", dest="end", required=True, help="Last day, YYYY-MM-DD")
    parser.add_argument("--every", type=int, default=1, help="Take every Nth day")
    parser.add_argument("--out-root", default="snapshots", help="Where the day directories go")
    parser.add_argument(
        "--collections",
        nargs="+",
        default=COLLECTIONS,
        help="Collections to keep (default: what the benchmark reads)",
    )
    parser.add_argument("--force", action="store_true", help="Re-fetch days already on disk")
    args = parser.parse_args(argv)

    ctx, _ = setup_context()
    stamps = list(export_dates(ctx))
    root = pathlib.Path(args.out_root)
    root.mkdir(parents=True, exist_ok=True)

    start = datetime.date.fromisoformat(args.start)
    end = datetime.date.fromisoformat(args.end)

    fetched = skipped = absent = 0
    for day in days(start, end, args.every):
        name = day.isoformat()
        out = root / name

        if day_is_done(out, args.collections, args.force):
            skipped += 1
            continue

        stamp = night_export(ctx, stamps, name)
        if stamp is None:
            print(f"{name}: no complete export", flush=True)
            absent += 1
            continue

        out.mkdir(parents=True, exist_ok=True)
        snapshot = load_snapshot(ctx, stamp)
        written: dict[str, int | None] = {}
        for collection in args.collections:
            documents = snapshot.collection(collection)
            if not documents:
                # An empty collection and one the export never took look the
                # same from here; say which it was, and remember the answer.
                written[collection] = 0 if snapshot.exports(collection) else None
                print(
                    f"{name}: {collection} empty (exported: {snapshot.exports(collection)})",
                    flush=True,
                )
                continue
            path = out / f"{collection}.jsonl"
            with open(path, "w", encoding="utf-8") as handle:
                for document in documents:
                    # Firestore timestamps, references and GeoPoints are not
                    # JSON; `default=str` writes them as their text form.
                    handle.write(json.dumps(document, default=str, ensure_ascii=False) + "\n")
            written[collection] = len(documents)
            print(f"{name}: {collection} {len(documents)}", flush=True)

        # Written last, so a run that dies halfway leaves no marker and the day
        # is taken again rather than silently counting as done.
        (out / DONE_MARKER).write_text(
            json.dumps(written, indent=1, ensure_ascii=False), encoding="utf-8"
        )
        fetched += 1

    print(
        f"done: {fetched} fetched, {skipped} already on disk, {absent} without an export",
        flush=True,
    )


if __name__ == "__main__":
    main()
