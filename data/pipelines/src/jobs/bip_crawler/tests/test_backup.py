"""`koryta_scrape_bip backup`: the crawl's database and the list of the files
it downloaded, to the shared cache when asked."""

from __future__ import annotations

import gzip
import json
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import pytest

from jobs.bip_crawler import build_parser
from jobs.bip_crawler.backup import (
    CREDITS,
    DOCS,
    SIZES,
    TABLES,
    backup,
    cmd_backup,
    downloaded_lines,
    dump_command,
    folder_name,
)
from stores.storage import SHARED_BUCKET

SEEN = datetime(2026, 11, 18, 21, 12, tzinfo=UTC)
BUNDLE = "hostname=bip.x.pl/crawl=20261118T211200Z-people/uid_1.tar.gz"
DOCS_ROWS = [
    ("aa", "https://bip.x.pl/a.pdf", "bip.x.pl", "application/pdf", 1000, "a.pdf")
    + (BUNDLE, "20261118T211200Z-people", SEEN),
    ("bb", "https://bip.x.pl/menu.pdf", "bip.x.pl", "application/pdf", 50, "menu.pdf")
    + (BUNDLE, "20261118T211200Z-people", SEEN),
]
CREDIT_ROWS = [
    ("aa", "k-1", "https://bip.x.pl/a.pdf", True, True, 7.5, "https://bip.x.pl/o"),
    ("aa", "k-2", "https://bip.x.pl/a.pdf?v=2", True, False, 3.0, "https://bip.x.pl/r"),
]
TABLE_ROWS = [("public", "bip_docs"), ("public", "bip_poi")]


class Postgres:
    """Answers the backup's queries as the crawl's Postgres would."""

    def __init__(self, tables: list[tuple[str, str]] = TABLE_ROWS):
        self.answers: dict[str, list[tuple[Any, ...]]] = {
            TABLES: list(tables),
            SIZES: [("bip_docs", 21_000_000, 28_299), ("bip_poi", 34_000_000, -1)],
            DOCS: DOCS_ROWS,
            CREDITS: CREDIT_ROWS,
        }

    def fetchall(self, sql: str, params: object = None) -> list[tuple]:
        return self.answers[sql]


class Shared:
    """The shared cache: what a backup writes there, by name."""

    def __init__(self) -> None:
        self.objects: dict[str, bytes] = {}

    def create_object_from_path(self, bucket, name, path, content_type) -> str:
        self.objects[name] = Path(path).read_bytes()
        return f"gs://{bucket}/{name}"

    def create_object(self, bucket, name, data, content_type) -> str:
        self.objects[name] = data
        return f"gs://{bucket}/{name}"


def test_a_run_is_one_folder_and_its_dump_names_every_table() -> None:
    now = datetime(2026, 12, 16, 18, 30, 5, tzinfo=UTC)
    assert folder_name(now) == (
        "jobs/bip_crawler/backup/date=2026-12-16/2026-12-16T183005Z/"
    )
    assert dump_command(TABLE_ROWS, Path("/w/bip.dump")) == [
        "pg_dump",
        "--format=custom",
        "--no-owner",
        "--no-privileges",
        "--file=/w/bip.dump",
        "--table=public.bip_docs",
        "--table=public.bip_poi",
    ]


def test_the_list_has_a_line_a_file_with_whom_it_was_credited_to() -> None:
    lines: list[dict[str, Any]] = downloaded_lines(DOCS_ROWS, CREDIT_ROWS)
    assert [(x["sha256"], [c["key"] for c in x["credits"]]) for x in lines] == [
        ("aa", ["k-1", "k-2"]),
        ("bb", []),
    ]
    assert lines[0]["bundle"] == BUNDLE
    assert lines[0]["first_seen"] == "2026-11-18T21:12:00+00:00"
    # A link's text names people; the list goes without it.
    assert not {"anchor", "context"} & set(lines[0]["credits"][0])
    json.dumps(lines)


def test_a_backup_dumps_in_the_crawl_folder_then_writes_both_under_one_folder(
    tmp_path, monkeypatch
) -> None:
    monkeypatch.setenv("POSTGRES_HOST", "127.0.0.1")
    monkeypatch.setenv("POSTGRES_DB", "bip")
    ran: list[tuple[list[str], dict[str, str]]] = []

    def run(command: list[str], env: dict[str, str]) -> None:
        ran.append((command, env))
        [out] = [a.removeprefix("--file=") for a in command if a.startswith("--file=")]
        assert Path(out).parent.parent == tmp_path
        Path(out).write_bytes(b"PGDMP")

    shared = Shared()
    written = backup(
        Postgres(),  # type: ignore[arg-type]
        shared,  # type: ignore[arg-type]
        tmp_path,
        datetime(2026, 12, 16, 18, 30, tzinfo=UTC),
        run,
    )

    folder = "jobs/bip_crawler/backup/date=2026-12-16/2026-12-16T183000Z/"
    assert written == [
        f"gs://{SHARED_BUCKET}/{folder}bip.dump",
        f"gs://{SHARED_BUCKET}/{folder}downloaded.jsonl.gz",
    ]
    assert shared.objects[folder + "bip.dump"] == b"PGDMP"
    part = gzip.decompress(shared.objects[folder + "downloaded.jsonl.gz"])
    assert [json.loads(line)["sha256"] for line in part.splitlines()] == ["aa", "bb"]
    [(command, env)] = ran
    assert command[-2:] == ["--table=public.bip_docs", "--table=public.bip_poi"]
    assert (env["PGHOST"], env["PGDATABASE"]) == ("127.0.0.1", "bip")
    assert list(tmp_path.iterdir()) == [], "the dump goes once it is up"


def test_a_dry_run_counts_and_writes_nothing(tmp_path, capsys) -> None:
    def run(command: list[str], env: dict[str, str]) -> None:
        raise AssertionError("a dry run dumps nothing")

    now = datetime(2026, 12, 16, tzinfo=UTC)
    assert backup(Postgres(), None, tmp_path, now, run) == []  # type: ignore[arg-type]
    out = capsys.readouterr().out
    assert "bip_docs" in out
    assert "2 tables; 2 downloaded files, 1 credited to a candidacy" in out


def test_a_schema_without_the_crawls_tables_is_not_backed_up(tmp_path) -> None:
    with pytest.raises(RuntimeError, match="no bip_"):
        backup(
            Postgres(tables=[]),  # type: ignore[arg-type]
            Shared(),  # type: ignore[arg-type]
            tmp_path,
            datetime(2026, 12, 16, tzinfo=UTC),
            lambda command, env: None,
        )


def test_backup_is_a_subcommand_of_its_own(tmp_path) -> None:
    args = build_parser().parse_args(["backup", "--dry-run", "--out", str(tmp_path)])
    assert args.func is cmd_backup
    assert args.dry_run
    assert args.out == tmp_path
