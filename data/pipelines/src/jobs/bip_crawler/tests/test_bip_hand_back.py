"""`koryta_scrape_bip hand-back`: a walk run on a team member's machine, to the
shared cache."""

from __future__ import annotations

import json
from datetime import UTC, datetime
from pathlib import Path

import pytest

from jobs.bip_crawler import build_parser
from jobs.bip_crawler.hand_back import cmd_hand_back, hand_back
from stores.storage import SHARED_BUCKET

NOW = datetime(2026, 12, 28, 10, 5, 0, tzinfo=UTC)
FOLDER = "jobs/bip_crawler/walks/anna/2026-12-28T100500Z/"
CREDITED = "hostname=bip.x.pl/crawl=20261228T095000Z-people/uid_1.tar.gz"
UNCREDITED = "hostname=bip.x.pl/crawl=20261228T095000Z-people/uid_2.tar.gz"


class Shared:
    """The shared cache, as somebody who may only create objects sees it."""

    def __init__(self) -> None:
        self.objects: dict[str, bytes] = {}

    def create_object_from_path(self, bucket, name, path, content_type) -> str:
        assert bucket == SHARED_BUCKET and name not in self.objects
        self.objects[name] = Path(path).read_bytes()
        return f"gs://{bucket}/{name}"


def doc(bundle: str, status: str = "ok") -> dict:
    return {"status": status, "bundle": bundle, "url": "https://bip.x.pl/a.pdf"}


@pytest.fixture
def walked(tmp_path) -> Path:
    """What `walk 021203 --out DIR --json DIR/report.json` leaves."""
    for name in (CREDITED, UNCREDITED):
        (tmp_path / name).parent.mkdir(parents=True, exist_ok=True)
        (tmp_path / name).write_bytes(name.encode())
    report = {
        "out": str(tmp_path),
        "outcomes": {"found": 1, "not_found": 1},
        "units": [],
        "candidacies": [
            # Two files in one bundle, and one that did not come down.
            {"key": "k-1", "docs": [doc(CREDITED), doc(CREDITED), doc("", "failed")]},
            {"key": "k-2", "docs": []},
        ],
    }
    path = tmp_path / "report.json"
    path.write_text(json.dumps(report), encoding="utf-8")
    return path


def test_the_report_and_the_credited_bundles_go_up_the_report_last(walked):
    shared = Shared()

    written = hand_back(walked, "anna", shared, NOW)  # type: ignore[arg-type]

    # A menu's file nobody was credited with stays on the person's machine.
    assert list(shared.objects) == [FOLDER + CREDITED, FOLDER + "report.json"]
    assert shared.objects[FOLDER + CREDITED] == CREDITED.encode()
    assert written[-1] == f"gs://{SHARED_BUCKET}/{FOLDER}report.json"


def test_a_dry_run_says_what_would_go_and_uploads_nothing(walked, capsys):
    assert hand_back(walked, "anna", None, NOW) == []

    said = capsys.readouterr().out
    assert "2 candidacies: found 1, not_found 1" in said
    assert "1 bundles with a credited file" in said


def test_a_walk_that_lost_a_bundle_is_not_handed_back(walked, monkeypatch, capsys):
    (walked.parent / CREDITED).unlink()
    shared = Shared()
    monkeypatch.setattr("jobs.bip_crawler.hand_back.Client", lambda: shared)

    args = build_parser().parse_args(["hand-back", str(walked), "--from", "anna"])

    assert cmd_hand_back(args) == 1
    assert shared.objects == {}
    assert "1 of 1 bundles are not in" in capsys.readouterr().out


def test_a_walk_run_without_out_has_nothing_to_hand_back(walked):
    report = json.loads(walked.read_text(encoding="utf-8"))
    del report["out"]
    walked.write_text(json.dumps(report), encoding="utf-8")

    with pytest.raises(FileNotFoundError, match="run it with --out"):
        hand_back(walked, "anna", None, NOW)


@pytest.mark.parametrize("name", ["Anna", "anna@example.com", "../found", ""])
def test_the_name_is_a_folder_not_an_address(name, walked):
    with pytest.raises(SystemExit):
        build_parser().parse_args(["hand-back", str(walked), "--from", name])
