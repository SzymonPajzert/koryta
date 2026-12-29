"""What a fetched snapshot actually holds: fields per collection, and the gaps.

`fetch_snapshot.py` writes one export's collections as JSONL. This reads them
back and prints, per collection, how many documents there are and the union of
their top-level fields - so a benchmark can be built against what the export
carries rather than against what the code hopes it carries.

    uv run python src/scripts/snapshot_fields.py snapshot-2026-12-27

`EXPECTED` names the fields a benchmark of the publication/rejection procedure
needs, by collection. A plain string is required; a tuple is any-of, one of
which has to be present for the column it stands for. The names were checked
against the 2026-11-20 export, so a miss now means the site changed a field
rather than that a name was guessed - which is what the first run found.

`declarationLinks` is not in `WANTED`: the export of 2026-11-20 does not carry
it (the scheduled export names it, but the collection had not shipped yet, or
is empty). It holds links readers found by hand, which the crawl fetches, and
nothing in the benchmark reads it.
"""

import argparse
import json
import pathlib
from collections import Counter

#: Every collection a benchmark wants a file for, whether or not it lands.
WANTED = [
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
]

#: The fields read, by collection. A tuple is any-of. Verified against the
#: 2026-11-20 export (`snapshot-2026-11-20T03:00:09.046Z`); the guesses that
#: were wrong - `node_id`, `personId`, `autoPublished` - are exactly the ones
#: the first run flagged, which is what this table is for.
EXPECTED: dict[str, list] = {
    "nodes": [
        "name",
        "parties",
        "rejestrIo",
        "birthDate",
        "deleted",
        "delete_reason",
        "merged_into",
        "stats",
        "published",
        ("revision_id", "revisions"),
        "publishedDate",
    ],
    "edges": ["type", "source", "target", "start_date", "deleted", "elected"],
    "votes": ["userUid", "categoryVotes", ("nodeId", "extractionId")],
    "extractions": ["personNodeId", "articleUrl", "fact_type", "createdAt"],
    "notes": ["nodeId", "sources", "createdAt"],
    # The decision and who made it: publication is written nowhere else, so
    # this collection is the benchmark's only source of a channel.
    "audit": ["action", "at", "target_id", "user", "collection"],
    # The approval history. The person link is `node_id`, not `nodeId`;
    # `review_user`/`review_time` carry the verdict and when it was made.
    "revisions": ["node_id", "status", "review_user", "review_time"],
    "declarationCandidacies": ["key", "status", "reason", "personIds", "office", "year"],
    "declarationExtracts": ["sha256", "status", "outcome", "personIds", "decision"],
    # The automatic channel: `autoPublished`/`handPublished` say how the page
    # went up and `personId` (not `personNodeId`) is the person it is about.
    "declarationPublications": [
        "personId",
        "status",
        "reason",
        "autoPublished",
        "handPublished",
        "publishedAt",
        "heldAt",
    ],
    "declarationAnswers": ["extractId", "uid", "value", "verdict", "at"],
}


def read_fields(path: pathlib.Path) -> tuple[int, set[str], Counter]:
    """A JSONL file's document count, the union of its fields, and their counts."""
    fields: set[str] = set()
    per: Counter = Counter()
    n = 0
    with open(path, encoding="utf-8") as handle:
        for line in handle:
            line = line.strip()
            if not line:
                continue
            document = json.loads(line)
            n += 1
            for key in document:
                per[key] += 1
            fields |= set(document)
    return n, fields, per


def gaps(name: str, present: set[str]) -> list[str]:
    """The fields `name` is expected to carry and does not, as-or-listed."""
    missing = []
    for want in EXPECTED.get(name, []):
        options = want if isinstance(want, tuple) else (want,)
        if not any(option in present for option in options):
            missing.append(" | ".join(options))
    return missing


def main(argv=None) -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", help="A directory fetch_snapshot.py wrote")
    args = parser.parse_args(argv)

    root = pathlib.Path(args.directory)
    if not root.is_dir():
        raise SystemExit(f"No such directory: {root}")

    present_files = {path.stem: path for path in root.glob("*.jsonl")}
    problems = 0

    for name in WANTED:
        path = present_files.get(name)
        if path is None:
            print(f"\n=== {name} — BRAK PLIKU (zbiór nie wszedł do snapshotu) ===")
            problems += len(EXPECTED.get(name, [])) or 1
            continue

        n, fields, per = read_fields(path)
        print(f"\n=== {name} — {n} dokumentów ===")
        for field in sorted(fields):
            share = (per[field] / n * 100) if n else 0.0
            print(f"  {field:28} {per[field]:8d} ({share:5.1f}%)")

        missing = gaps(name, fields)
        if missing:
            problems += len(missing)
            print(f"  BRAKUJE: {', '.join(missing)}")

    extras = sorted(set(present_files) - set(WANTED))
    if extras:
        print(f"\nPliki spoza listy: {', '.join(extras)}")

    print(f"\nBrakujące pola łącznie: {problems}")
    if problems:
        raise SystemExit(1)


if __name__ == "__main__":
    main()
