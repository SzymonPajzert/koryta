"""What the audit log says about the decisions the benchmark is about.

Reads the audit.jsonl and the two declaration files of a fetched snapshot and
prints: how far back the decisions go, how many there are, on how many days they
fall, and what kinds of action they are. Cheap on purpose - it answers "which
window is worth fetching" before any of the big collections is downloaded.

    uv run koryta_snapshot_decisions snapshots/2026-11-20

The timestamps come out of the export as Firestore timestamps, which json
cannot write as such and `fetch_snapshot` writes as strings, so the day is taken
from the first ten characters of the string rather than parsed.
"""

import argparse
import json
import pathlib
from collections import Counter


def load(path: pathlib.Path) -> list[dict]:
    """A JSONL file's rows, or nothing when the collection is not in the snapshot."""
    if not path.is_file():
        return []
    rows = []
    with open(path, encoding="utf-8") as handle:
        for line in handle:
            line = line.strip()
            if line:
                rows.append(json.loads(line))
    return rows


def day_of(value) -> str:
    """The day part of a timestamp, however the export wrote it."""
    text = value if isinstance(value, str) else str(value)
    return text[:10]


def histogram(title: str, counts: Counter, total: int, top: int = 12) -> None:
    print(f"\n  {title}:")
    for value, count in counts.most_common(top):
        print(f"    {value:32} {count:8d} ({count / total * 100:5.1f}%)")
    if len(counts) > top:
        print(f"    ... and {len(counts) - top} more")


def report_audit(rows: list[dict]) -> None:
    print(f"\n=== audit — {len(rows)} entries ===")
    if not rows:
        return

    when = [str(row["at"]) for row in rows if row.get("at")]
    if when:
        print(f"Time range:        {min(when)[:19]}")
        print(f"                   .. {max(when)[:19]}")

    days = {day_of(value) for value in when}
    print(f"Distinct days:     {len(days)}")
    print(f"Distinct people:   {len({row.get('target_id') for row in rows})}  (target_id)")

    if when:
        months = Counter(day_of(value)[:7] for value in when)
        print("\n  Decisions per month:")
        for month in sorted(months):
            count = months[month]
            bar = "#" * min(60, count // max(1, max(months.values()) // 60 or 1))
            print(f"    {month}  {count:7d}  {bar}")

    histogram("Actions", Counter(str(row.get("action")) for row in rows), len(rows))
    histogram("Collections", Counter(str(row.get("collection")) for row in rows), len(rows))
    histogram("Who decided", Counter(str(row.get("user")) for row in rows), len(rows))


def report_publications(rows: list[dict]) -> None:
    print(f"\n=== declarationPublications — {len(rows)} rows ===")
    if not rows:
        return

    when = [str(row["createdAt"]) for row in rows if row.get("createdAt")]
    if when:
        print(f"Time range:        {min(when)[:19]}")
        print(f"                   .. {max(when)[:19]}")

    years = Counter(day_of(value)[:7] for value in when)
    print("\n  Rows per month:")
    for month in sorted(years):
        print(f"    {month}  {years[month]:7d}")

    histogram("Status", Counter(str(row.get("status")) for row in rows), len(rows))
    histogram("Reason", Counter(str(row.get("reason")) for row in rows), len(rows))

    auto = sum(1 for row in rows if row.get("autoPublished"))
    hand = sum(1 for row in rows if row.get("handPublished"))
    pressed = sum(1 for row in rows if row.get("pressedBy"))
    held = sum(1 for row in rows if row.get("heldAt"))
    print(f"\n  autoPublished:     {auto}")
    print(f"  handPublished:     {hand}")
    print(f"  pressedBy:         {pressed}")
    print(f"  heldAt:            {held}")


def report_candidacies(rows: list[dict]) -> None:
    print(f"\n=== declarationCandidacies — {len(rows)} rows ===")
    if not rows:
        return

    when = [str(row["createdAt"]) for row in rows if row.get("createdAt")]
    if when:
        print(f"Time range:        {min(when)[:19]}")
        print(f"                   .. {max(when)[:19]}")

    histogram("Status", Counter(str(row.get("status")) for row in rows), len(rows))
    histogram("Reason", Counter(str(row.get("reason")) for row in rows), len(rows))
    histogram("Year", Counter(str(row.get("year")) for row in rows), len(rows))


def main(argv=None) -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", help="A directory fetch_snapshot.py wrote")
    args = parser.parse_args(argv)

    root = pathlib.Path(args.directory)
    if not root.is_dir():
        raise SystemExit(f"No such directory: {root}")

    report_audit(load(root / "audit.jsonl"))
    report_publications(load(root / "declarationPublications.jsonl"))
    report_candidacies(load(root / "declarationCandidacies.jsonl"))

    print("\nDone.")


if __name__ == "__main__":
    main()
