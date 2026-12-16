"""`koryta_scrape_bip backup`: the crawl's Postgres and the list of the
declarations it downloaded, to the shared cache, when asked.

    koryta_scrape_bip backup             # dump, list, write both
    koryta_scrape_bip backup --dry-run   # count what would go; write nothing
    run_chunk.sh 95 20 --backup          # the same after a chunk

The people mode and the declarations job keep everything in one Postgres on
predator: each candidacy's outcome, whose each downloaded file is, the cut's
crops, what the upload sent the site. The files sit in bundles on predator's
disk. Decision on 2026-12-16: back up the database and the list of the files,
not the files, and only when asked. A run writes one folder,
``jobs/bip_crawler/backup/date=<UTC day>/<UTC stamp>Z/``:

- ``bip.dump``: every ``bip_*`` table of the crawl's schema, as
  ``pg_dump --format=custom``. Into an empty database:
  ``pg_restore --no-owner --dbname=<db> bip.dump``.
- ``downloaded.jsonl.gz``: a line a downloaded file (``bip_docs``: sha256,
  address, host, type, size, bundle, crawl) with the candidacies it was
  credited to (``bip_poi_docs``: key, address, named, first name, score,
  page). Enough to fetch a file again while its BIP still has it. No link
  texts: they name people.

The dump holds names and the crops, with the birth dates on them, so it is as
private as the night's people lists in the same bucket.
"""

from __future__ import annotations

import argparse
import gzip
import json
import os
import subprocess
import tempfile
import typing
from collections.abc import Callable, Iterable, Sequence
from datetime import datetime, timezone
from pathlib import Path

from scrapers.common.pg import PostgresClient, env_connection
from stores.storage import SHARED_BUCKET, Client

BACKUP_PREFIX = "jobs/bip_crawler/backup/"
DUMP = "bip.dump"
DOWNLOADED = "downloaded.jsonl.gz"

#: The crawl's and the declarations job's tables, in the schema they use.
TABLES = r"""
SELECT schemaname, tablename FROM pg_tables
WHERE schemaname = current_schema() AND tablename LIKE 'bip\_%'
ORDER BY tablename
"""
SIZES = """
SELECT c.relname, pg_total_relation_size(c.oid), c.reltuples::bigint
FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = current_schema() AND c.relkind = 'r' AND c.relname LIKE 'bip%'
"""
DOCS = """
SELECT sha256, url, host, content_type, size, filename, bundle, crawl_id, first_seen
FROM bip_docs ORDER BY sha256
"""
CREDITS = """
SELECT sha256, key, url, named, first_name, score, page_url
FROM bip_poi_docs WHERE status = 'ok' AND sha256 <> ''
ORDER BY sha256, key, url
"""

#: Runs a command (argv) in an environment; raises when it fails.
Runner = Callable[[list[str], dict[str, str]], None]


def folder_name(now: datetime) -> str:
    """`now`, an aware datetime, as a run's folder: sorted by name, the
    folders are in the order they were written."""
    utc = now.astimezone(timezone.utc)
    return f"{BACKUP_PREFIX}date={utc:%Y-%m-%d}/{utc:%Y-%m-%dT%H%M%S}Z/"


def dump_command(tables: Iterable[tuple[str, str]], path: Path) -> list[str]:
    """pg_dump of exactly ``tables`` (schema, name) into ``path``, restorable
    into another database by another owner."""
    return [
        "pg_dump",
        "--format=custom",
        "--no-owner",
        "--no-privileges",
        f"--file={path}",
        *(f"--table={schema}.{table}" for schema, table in tables),
    ]


def downloaded_lines(
    docs: Iterable[Sequence[typing.Any]], credits: Iterable[Sequence[typing.Any]]
) -> list[dict[str, object]]:
    """A line a downloaded file (``DOCS``), with the candidacies it was
    credited to (``CREDITS``); none for a file nobody was credited."""
    by_file: dict[str, list[dict[str, object]]] = {}
    for sha256, key, url, named, first_name, score, page_url in credits:
        by_file.setdefault(sha256, []).append(
            {
                "key": key,
                "url": url,
                "named": named,
                "first_name": first_name,
                "score": score,
                "page_url": page_url,
            }
        )
    lines: list[dict[str, object]] = []
    for sha256, url, host, kind, size, filename, bundle, crawl_id, seen in docs:
        lines.append(
            {
                "sha256": sha256,
                "url": url,
                "host": host,
                "content_type": kind,
                "size": size,
                "filename": filename,
                "bundle": bundle,
                "crawl_id": crawl_id,
                "first_seen": seen.isoformat() if isinstance(seen, datetime) else seen,
                "credits": by_file.get(sha256, []),
            }
        )
    return lines


def downloaded_part(lines: Iterable[dict[str, object]]) -> bytes:
    text = "".join(
        json.dumps(line, sort_keys=True, ensure_ascii=False) + "\n" for line in lines
    )
    return gzip.compress(text.encode("utf-8"), mtime=0)


def run_command(command: list[str], env: dict[str, str]) -> None:
    subprocess.run(command, env=env, check=True)


def backup(
    pg: PostgresClient,
    client: Client | None,
    work: Path,
    now: datetime,
    run: Runner = run_command,
) -> list[str]:
    """Dump the crawl's tables into ``work`` and list its files, then write
    both under one folder in the shared cache; with no ``client``, count them
    and write nothing. Returns the gs:// paths written."""
    tables = [(str(schema), str(table)) for schema, table in pg.fetchall(TABLES)]
    sizes = {
        str(name): (int(size), int(rows)) for name, size, rows in pg.fetchall(SIZES)
    }
    for _, table in tables:
        size, rows = sizes.get(table, (0, 0))
        print(f"  {table:<16} {size / 1e6:9,.1f} MB  ~{max(rows, 0):,} rows")
    lines = downloaded_lines(pg.fetchall(DOCS), pg.fetchall(CREDITS))
    credited = sum(bool(line["credits"]) for line in lines)
    print(
        f"{len(tables)} tables; {len(lines):,} downloaded files, "
        f"{credited:,} credited to a candidacy"
    )
    if client is None:
        return []
    if not tables:
        raise RuntimeError("no bip_* tables in the crawl's schema: nothing to dump")
    folder = folder_name(now)
    work.mkdir(parents=True, exist_ok=True)
    # In the crawl's folder, not /tmp: on predator that is memory.
    with tempfile.TemporaryDirectory(prefix="bip-backup-", dir=work) as tmp:
        dump = Path(tmp) / DUMP
        run(dump_command(tables, dump), {**os.environ, **env_connection()})
        print(f"dumped {dump.stat().st_size / 1e6:,.1f} MB")
        written = [
            client.create_object_from_path(
                SHARED_BUCKET, folder + DUMP, dump, "application/octet-stream"
            ),
            client.create_object(
                SHARED_BUCKET,
                folder + DOWNLOADED,
                downloaded_part(lines),
                "application/gzip",
            ),
        ]
    for url in written:
        print(f"Wrote {url}")
    return written


def cmd_backup(args: argparse.Namespace) -> int:
    pg = PostgresClient.from_env(max_size=1)
    try:
        backup(
            pg,
            None if args.dry_run else Client(),
            Path(args.out),
            datetime.now(timezone.utc),
        )
    except FileNotFoundError as e:
        print(f"backup: {e} (pg_dump of the server's version must be installed)")
        return 1
    except subprocess.CalledProcessError as e:
        print(f"backup: pg_dump failed with exit {e.returncode}; nothing written")
        return 1
    finally:
        pg.close()
    return 0
