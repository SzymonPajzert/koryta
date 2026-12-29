"""Download one Firestore export of koryta.pl and keep it, for later analysis.

The pipelines read "the export of today" (`CURRENT_DATE`) and `koryta`'s CLI
has no flag to pin a past date, so a snapshot of a day gone by is read here the
way `score_model_accuracy.py` reads exports: straight from GCS, through
`load_snapshot`, which reads every collection of one export directory and so
describes one moment in time (a day-granular `FirestoreCollection` read merges
the two exports a day and doubles every document).

    uv run koryta_snapshot --list
    uv run koryta_snapshot --day 2026-11-20
    uv run koryta_snapshot --stamp 2026-11-20T01:00:00.000Z

The `date=` namespace is a UTC timestamp, and the site is exported twice a day,
so `--day` takes the *earliest* complete export of that day - the 02:00 Warsaw
one (01:00 UTC in winter) - rather than the afternoon's. Pass `--stamp` to be
exact; `--list` prints the stamps that exist.

Without `--out` the export lands in `data/pipelines/snapshot-<stamp>`, wherever
the command was run from.
"""

import argparse
import json
import pathlib

from conductor import setup_context
from scrapers.koryta.snapshot import export_dates, is_complete, load_snapshot

#: What is worth keeping. The export also holds the site's internal
#: collections, which no analysis here reads.
#:
#: `audit` and the `declaration*` collections joined this list for the frozen
#: benchmark: a person-side snapshot shows what a page said, but not who
#: decided or through which channel - and publication is written nowhere but
#: `audit`, approval only as the revision's latest `review_user`.
COLLECTIONS = [
    "nodes",
    "edges",
    "votes",
    "extractions",
    "notes",
    "audit",
    "revisions",
    "declarationCandidacies",
    "declarationExtracts",
    "declarationPublications",
    "declarationAnswers",
    "declarationLinks",
]

#: `data/pipelines`, where a default output directory belongs. Taken from this
#: file rather than from the working directory, so that a run from anywhere
#: still writes next to the snapshots already there.
ROOT = pathlib.Path(__file__).resolve().parents[2]


def pick_day(ctx, day: str) -> str:
    """The night's export of `day`: the earliest complete stamp on it."""
    stamps = sorted(s for s in export_dates(ctx) if s.startswith(day))
    if not stamps:
        raise SystemExit(f"No export on {day}")
    for stamp in stamps:
        if is_complete(ctx, stamp):
            return stamp
    raise SystemExit(f"No complete export on {day}: {', '.join(stamps)}")


def write_collections(
    snapshot, out: pathlib.Path, collections, prefix: str = "  "
) -> dict[str, int]:
    """Write `collections` out of `snapshot` as JSONL under `out`.

    Returns the documents written, per collection. A collection the export took
    but that holds nothing is left out, as is one it never took - both are said
    aloud, because a day whose export has no `audit` is not a day that failed.
    """
    written: dict[str, int] = {}
    for name in collections:
        documents = snapshot.collection(name)
        if not documents:
            print(f"{prefix}{name}: none (exported: {snapshot.exports(name)})")
            continue
        path = out / f"{name}.jsonl"
        with open(path, "w", encoding="utf-8") as handle:
            for document in documents:
                # `default=str`: the export carries Firestore timestamps,
                # references and GeoPoints, which json cannot write as such.
                handle.write(json.dumps(document, default=str, ensure_ascii=False) + "\n")
        written[name] = len(documents)
        print(f"{prefix}{name}: {len(documents)} -> {path}")
    return written


def main(argv=None) -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--list", action="store_true", help="List the export stamps and exit")
    parser.add_argument("--stamp", help="Full export stamp, e.g. 2026-11-20T01:00:00.000Z")
    parser.add_argument("--day", help="Warsaw day; its night export is picked")
    parser.add_argument(
        "--out",
        help="Output directory (default: data/pipelines/snapshot-<stamp>)",
    )
    parser.add_argument(
        "--collections",
        nargs="+",
        help="Collections to keep (default: the benchmark set in COLLECTIONS)",
    )
    args = parser.parse_args(argv)

    ctx, _ = setup_context()

    if args.list:
        for stamp in export_dates(ctx):
            print(f"{stamp}  {'complete' if is_complete(ctx, stamp) else 'incomplete'}")
        return

    if not args.stamp and not args.day:
        raise SystemExit("Pass --stamp or --day (or --list)")

    stamp = args.stamp or pick_day(ctx, args.day)
    if not is_complete(ctx, stamp):
        raise SystemExit(f"{stamp} has no .overall_export_metadata; not a finished export")
    print(f"Reading export {stamp}")

    out = pathlib.Path(args.out) if args.out else ROOT / f"snapshot-{stamp}"
    out.mkdir(parents=True, exist_ok=True)

    snapshot = load_snapshot(ctx, stamp)
    write_collections(snapshot, out, args.collections or COLLECTIONS)

    print(f"Wrote the {stamp} snapshot to {out}")


if __name__ == "__main__":
    main()
