"""Where the scores graded come from, on each side of the day they left the votes."""

from unittest.mock import Mock, patch

import pandas as pd

from scrapers.koryta.download import FirestoreCollection
from scripts import score_model_accuracy as accuracy


def vote(uid: str, value: int, updated_at: str | None = None) -> dict:
    return {
        "node_id": "a",
        "uid": uid,
        "interesting": value,
        "updated_at": updated_at,
    }


def test_scores_are_votes_in_older_exports_and_on_the_pages_in_newer_ones():
    before, after = "2026-12-22T01:00:28Z", "2026-12-24T01:00:29Z"
    exports = {
        before: [vote("pipeline", 4)],
        # The document is still there, out of date; the page has the score.
        after: [
            vote("pipeline", 4),
            vote("reader", 3, "2026-12-24T09:00:00.000Z"),
        ],
    }

    def pages(self, ctx):
        assert (self.collection_name, self.date) == ("nodes", after)
        stats = {"votes": {"interesting": 2, "models": {"pipeline": 2}}}
        return pd.DataFrame([{"id": "a", "name": "A", "stats": stats}])

    with (
        patch.object(accuracy, "vote_blobs", lambda ctx, since: exports),
        patch.object(accuracy, "read_export", lambda ctx, rows: rows),
        patch.object(FirestoreCollection, "process", pages),
    ):
        frame = accuracy.panel(Mock(), "2026-12-22")

    scores = frame[frame.uid == "pipeline"]
    assert list(scores.interesting) == [4, 2]
    # And a reader is paired with the score their page showed.
    [verdict] = accuracy.verdicts(frame, {"a": "A"})
    assert (verdict.verdict, verdict.scores) == (3, {"pipeline": 2})
