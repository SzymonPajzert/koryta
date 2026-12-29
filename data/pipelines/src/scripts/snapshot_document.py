"""Show one document of a snapshot, so that a nested field can be read.

`snapshot_fields.py` names the top-level fields; this opens one and prints it.
It is what answers whether `nodes.stats` already carries the counts that would
otherwise be read from `edges` (157k documents a day, the biggest thing the
benchmark drags out of every export).

    cd data/pipelines
    uv run python src/scripts/snapshot_document.py snapshot-2026-11-20T03:00:09.046Z nodes stats

Without a field it prints the first document whole. With one, the first
document that has it, so a sparse field is still seen.
"""

import argparse
import json
import pathlib


def main(argv=None) -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", help="A directory fetch_snapshot.py wrote")
    parser.add_argument("collection", help="e.g. nodes")
    parser.add_argument(
        "field",
        nargs="?",
        help="Print only this field of the first document that has it",
    )
    parser.add_argument("--limit", type=int, default=6000, help="Characters to print")
    args = parser.parse_args(argv)

    path = pathlib.Path(args.directory) / f"{args.collection}.jsonl"
    if not path.is_file():
        raise SystemExit(f"Nie ma pliku: {path}")

    with open(path, encoding="utf-8") as handle:
        for line in handle:
            line = line.strip()
            if not line:
                continue
            document = json.loads(line)
            if args.field:
                if args.field not in document:
                    continue
                document = document[args.field]
            text = json.dumps(document, indent=2, ensure_ascii=False, default=str)
            print(text[: args.limit])
            return

    raise SystemExit(f"Nie znalazłem dokumentu z polem {args.field!r}")


if __name__ == "__main__":
    main()
