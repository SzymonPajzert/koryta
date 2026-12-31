"""`live_pages`: which documents of an export the preview gets."""

import datetime

import pytest

from scripts import live_pages as script

LIVE = {"page", "company"}


@pytest.mark.parametrize(
    ("collection", "doc", "kept"),
    [
        ("nodes", {"published": True}, True),
        ("nodes", {"published": False}, False),
        ("nodes", {}, False),
        ("nodes", {"published": True, "deleted": True}, False),
        ("edges", {"source": "page", "target": "company"}, True),
        ("edges", {"source": "page", "target": "draft"}, False),
        ("edges", {"source": "draft", "target": "company"}, False),
        ("edges", {"source": "page", "target": "company", "deleted": True}, False),
        ("revisions", {"node_id": "page"}, True),
        ("revisions", {"node_id": "draft"}, False),
        ("revisions", {"node_id": None}, False),
        ("notes", {"nodeId": "page"}, True),
        ("notes", {"nodeId": "draft"}, False),
        ("stats", {"type": "storedAggregate"}, False),
        ("stats", {"type": "searchEntries"}, True),
        ("declarationExtracts", {}, True),
        ("qaChecks", {"itemId": "wpis", "status": "ok"}, True),
    ],
)
def test_is_kept(collection, doc, kept):
    assert script.is_kept(collection, doc, LIVE) is kept


def test_exported_times_are_utc():
    """They carry no zone, and the client would take them as local."""
    written = script.as_written(
        {"at": [datetime.datetime(2026, 12, 29, 1, 0)], "name": "Jan Testowy"}
    )
    assert written == {
        "at": [datetime.datetime(2026, 12, 29, 1, 0, tzinfo=datetime.UTC)],
        "name": "Jan Testowy",
    }


def test_a_reference_points_into_the_emulator():
    class Key:
        def kind(self):
            return "nodes"

        def id_or_name(self):
            return "page"

    written = script.as_written({"source": Key()})["source"]
    assert written.path == "nodes/page"
    assert written._client.project == "demo-koryta-pl"
