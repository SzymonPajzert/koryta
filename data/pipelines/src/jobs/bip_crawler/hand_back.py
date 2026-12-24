"""`koryta_scrape_bip hand-back`: a walk run on a team member's own machine, to
the shared cache.

    koryta_scrape_bip walk 021203 --out ~/walk --json ~/walk/report.json
    koryta_scrape_bip hand-back ~/walk/report.json --from anna --dry-run
    koryta_scrape_bip hand-back ~/walk/report.json --from anna

It writes the report and the bundles that hold the files the report credits
somebody with, under the paths the report gives them, to
``jobs/bip_crawler/walks/<who>/<UTC stamp>/`` (decision on 2026-12-23). The
report goes last: a folder that has one is whole.

The files are asset declarations, public by law and full of personal data, so
they go by no other way, and the owner empties the folder after the import. The
person needs to create objects under ``walks/`` and nothing else; the README has
the command that lets them.
"""

from __future__ import annotations

import argparse
import json
import re
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from stores.storage import SHARED_BUCKET, Client

WALKS_PREFIX = "jobs/bip_crawler/walks/"
REPORT = "report.json"


def person(text: str) -> str:
    """Who hands the walk back, as the folder is called: a short name, not an
    address."""
    if not re.fullmatch(r"[a-z0-9][a-z0-9-]{0,30}", text):
        raise argparse.ArgumentTypeError(f"{text!r}: letters a-z, digits and hyphens")
    return text


def credited_bundles(report: dict[str, Any]) -> list[str]:
    """The bundles holding a file the report credits somebody with, as paths
    under the walk's folder."""
    return sorted(
        {
            doc["bundle"]
            for candidacy in report["candidacies"]
            for doc in candidacy["docs"]
            if doc["status"] == "ok" and doc["bundle"]
        }
    )


def hand_back(
    report_path: Path, who: str, client: Client | None, now: datetime
) -> list[str]:
    """Upload the walk's report and its credited bundles; with no ``client``,
    only say what would go. Returns the gs:// paths."""
    report = json.loads(report_path.read_text(encoding="utf-8"))
    if not report.get("out"):
        raise FileNotFoundError("the walk kept no files: run it with --out")
    root = Path(report["out"])
    bundles = credited_bundles(report)
    if missing := [name for name in bundles if not (root / name).is_file()]:
        raise FileNotFoundError(
            f"{len(missing)} of {len(bundles)} bundles are not in {root}, "
            f"e.g. {missing[0]}"
        )
    size = sum((root / name).stat().st_size for name in bundles)
    found = ", ".join(f"{k} {v}" for k, v in report["outcomes"].items())
    print(f"{len(report['candidacies'])} candidacies: {found}")
    print(f"{len(bundles)} bundles with a credited file, {size / 1e6:,.1f} MB")
    if client is None:
        return []
    folder = f"{WALKS_PREFIX}{who}/{now.astimezone(timezone.utc):%Y-%m-%dT%H%M%S}Z/"
    written = [
        client.create_object_from_path(
            SHARED_BUCKET, folder + name, root / name, "application/gzip"
        )
        for name in bundles
    ]
    written.append(
        client.create_object_from_path(
            SHARED_BUCKET, folder + REPORT, report_path, "application/json"
        )
    )
    print(f"Handed back: gs://{SHARED_BUCKET}/{folder}")
    return written


def cmd_hand_back(args: argparse.Namespace) -> int:
    try:
        hand_back(
            args.report,
            args.who,
            None if args.dry_run else Client(),
            datetime.now(timezone.utc),
        )
    except FileNotFoundError as e:
        print(f"hand-back: {e}")
        return 1
    return 0


def add_parser(sub: argparse._SubParsersAction) -> None:
    command = sub.add_parser(
        "hand-back",
        help="upload a walk run on your own machine (walk --out DIR --json "
        "DIR/report.json) to the shared cache, for the import",
    )
    command.add_argument("report", type=Path, help="the walk's --json")
    command.add_argument(
        "--from",
        dest="who",
        type=person,
        required=True,
        metavar="NAME",
        help="your name for the folder: a-z, digits, hyphens",
    )
    command.add_argument(
        "--dry-run", action="store_true", help="count what would go; upload nothing"
    )
    command.set_defaults(func=cmd_hand_back)
