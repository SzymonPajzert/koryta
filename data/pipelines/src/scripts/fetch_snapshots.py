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

A day already on disk is skipped. The range spans five months and the download
takes hours, so stopping and starting again must not lose the days already done.

    uv run python src/scripts/fetch_snapshots.py --from 2026-08-03 --to 2026-12-28

Days written next to each other can be read together by `build_benchmark.py`,
which turns the stack into one row per decision.
"""

import argparse
import datetime
import json
import pathlib

from conductor import setup_context
from scrapers.koryta.snapshot import export_dates, is_complete, load_snapshot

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


def night_export(ctx, stamps: list[str], day: str) -> str | None:
    """The earliest complete export of `day`, or None when the day has none.

    The site is exported twice a day, so the *night* export is taken rather than
    the afternoon's - the same choice `fetch_snapshot.py` makes, so the two
    scripts write comparable days.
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

        if not args.force and all((out / f"{c}.jsonl").is_file() for c in args.collections):
            skipped += 1
            continue

        stamp = night_export(ctx, stamps, name)
        if stamp is None:
            print(f"{name}: no complete export", flush=True)
            absent += 1
            continue

        out.mkdir(parents=True, exist_ok=True)
        snapshot = load_snapshot(ctx, stamp)
        for collection in args.collections:
            documents = snapshot.collection(collection)
            if not documents:
                # An empty collection and one the export never took look the
                # same from here; say which it was.
                print(f"{name}: {collection} empty (exported: {snapshot.exports(collection)})", flush=True)
                continue
            path = out / f"{collection}.jsonl"
            with open(path, "w", encoding="utf-8") as handle:
                for document in documents:
                    # Firestore timestamps, references and GeoPoints are not
                    # JSON; `default=str` writes them as their text form.
                    handle.write(json.dumps(document, default=str, ensure_ascii=False) + "\n")
            print(f"{name}: {collection} {len(documents)}", flush=True)

        fetched += 1

    print(
        f"done: {fetched} fetched, {skipped} already on disk, {absent} without an export",
        flush=True,
    )


if __name__ == "__main__":
    main()
