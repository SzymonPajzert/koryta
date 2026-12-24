"""The command line of the rejestrumow.gov.pl scraper.

    python -m jobs.rejestr_umow.main --max-records 20   # a quick smoke test
    python -m jobs.rejestr_umow.main                    # the search, then the details
    python -m jobs.rejestr_umow.main --search-only      # the list of contracts alone
    python -m jobs.rejestr_umow.main --details-only     # details of those listed
"""
from __future__ import annotations

import argparse
import logging
from datetime import datetime, timedelta
from pathlib import Path
from typing import Any, Optional

from jobs.rejestr_umow import config
from jobs.rejestr_umow.scraper.client import ApiClient
from jobs.rejestr_umow.scraper.runner import run
from jobs.rejestr_umow.scraper.storage import (
    AgreementRepository,
    JsonAgreementRepository,
    SqlAgreementRepository,
)

# How the API takes a date in the request body, e.g. "2026.07.01".
API_DATE_FORMAT = "%Y.%m.%d"


def _api_date(value: str) -> str:
    """The date as the API takes it, from YYYY-MM-DD, YYYY.MM.DD or DD.MM.YYYY."""
    for fmt in ("%Y-%m-%d", "%Y.%m.%d", "%d.%m.%Y"):
        try:
            return datetime.strptime(value, fmt).strftime(API_DATE_FORMAT)
        except ValueError:
            continue
    raise argparse.ArgumentTypeError(f"Not a date: {value!r} (use YYYY-MM-DD)")


def build_filters(args: argparse.Namespace) -> Optional[dict[str, Any]]:
    """The search's filters, from the publication dates and the województwo:

        {"menuGlowne": {"dataPublikacjiOd": "2026.07.01",
                        "dataPublikacjiDo": "2026.07.02"},
         "jsfp": {"wojewodztwo": "MAZOWIECKIE"}}

    or None where no filter was given. --today and --yesterday set both dates
    to that day.
    """
    date_from = args.date_from
    date_to = args.date_to
    if args.today:
        day = datetime.now().strftime(API_DATE_FORMAT)
        date_from = date_to = day
    elif args.yesterday:
        day = (datetime.now() - timedelta(days=1)).strftime(API_DATE_FORMAT)
        date_from = date_to = day

    filters: dict[str, Any] = {}

    menu: dict[str, Any] = {}
    if date_from:
        menu["dataPublikacjiOd"] = date_from
    if date_to:
        menu["dataPublikacjiDo"] = date_to
    if menu:
        filters["menuGlowne"] = menu

    if args.wojewodztwo:
        filters["jsfp"] = {"wojewodztwo": args.wojewodztwo}

    return filters or None


def parse_args() -> argparse.Namespace:
    p = argparse.ArgumentParser(
        description="Scraper of Rejestr Umów (rejestrumow.gov.pl)"
    )
    p.add_argument("--page-size", type=int, default=config.PAGE_SIZE,
                   help="Contracts on a page of the search "
                        f"(default {config.PAGE_SIZE})")
    p.add_argument("--max-records", type=int, default=None,
                   help="Stop the search after this many contracts (for tests)")
    p.add_argument("--max-details", type=int, default=None,
                   help="Fetch the details of at most this many contracts a run")
    p.add_argument("--offset", type=int, default=0,
                   help="Where in the search to start, to resume one")
    p.add_argument("--incremental", action="store_true",
                   help="Stop the search at the first contract already stored "
                        "(takes the newest to come first)")
    p.add_argument("--from", dest="date_from", type=_api_date, default=None,
                   metavar="YYYY-MM-DD",
                   help="Only contracts published on this day or later")
    p.add_argument("--to", dest="date_to", type=_api_date, default=None,
                   metavar="YYYY-MM-DD",
                   help="Only contracts published on this day or earlier")
    p.add_argument("--today", action="store_true",
                   help="Only contracts published today (not with --from/--to)")
    p.add_argument("--yesterday", action="store_true",
                   help="Only contracts published yesterday "
                        "(not with --from/--to/--today)")
    p.add_argument("--wojewodztwo", type=str, default=None,
                   metavar="WOJEWODZTWO",
                   help="Only contracts of this województwo, e.g. MAZOWIECKIE "
                        "(jsfp.wojewodztwo in the request)")
    p.add_argument("--sort-key", type=str, default=None,
                   help="Sort key passed to the API")
    p.add_argument("--data-dir", type=Path, default=config.DATA_DIR,
                   help="Folder of the JSON output (the json backend)")
    p.add_argument("--storage", choices=("json", "db"), default="db",
                   help="Where to write: the database (default) or JSON files")
    p.add_argument("--dsn", type=str, default=config.DATABASE_URL,
                   help="DSN of the database (the db backend)")
    p.add_argument("--throttle", type=float, default=config.THROTTLE_SECONDS,
                   help="Pause between requests, in seconds")

    mode = p.add_mutually_exclusive_group()
    mode.add_argument("--search-only", action="store_true",
                      help="Only the search")
    mode.add_argument("--details-only", action="store_true",
                      help="Only the details")

    p.add_argument("-v", "--verbose", action="store_true", help="Log at DEBUG")
    args = p.parse_args()
    if args.today and args.yesterday:
        p.error("--today and --yesterday exclude each other")
    if (args.today or args.yesterday) and (args.date_from or args.date_to):
        p.error("--today/--yesterday cannot go with --from/--to")
    return args


def make_repository(args: argparse.Namespace) -> AgreementRepository:
    """The repository of the chosen backend (json | db)."""
    if args.storage == "db":
        return SqlAgreementRepository(dsn=args.dsn)
    return JsonAgreementRepository(data_dir=args.data_dir)


def main() -> None:
    args = parse_args()
    logging.basicConfig(
        level=logging.DEBUG if args.verbose else logging.INFO,
        format="%(asctime)s %(levelname)s %(name)s: %(message)s",
    )

    do_search = not args.details_only
    do_details = not args.search_only

    with ApiClient(throttle=args.throttle) as client, \
            make_repository(args) as repo:
        run(
            client,
            repo,
            do_search=do_search,
            do_details=do_details,
            page_size=args.page_size,
            filters=build_filters(args),
            sort_key=args.sort_key,
            start_offset=args.offset,
            max_records=args.max_records,
            stop_on_existing=args.incremental,
            max_details=args.max_details,
        )


if __name__ == "__main__":
    main()
