"""Uploading a model's shortlist: what goes to the site, and what is taken back.

The score path is the one uploader that takes something off, so it is the one
whose decisions are worth a test of their own.
"""

import argparse
import json
import typing

import pandas as pd
import pytest

import uploader
from entities.composite import PersonScore
from scrapers.koryta.download import scores_on_pages
from uploader import Args, IngestRefused, ScoreUploader, score_changes

URL = "https://koryta.test/api/ingest/scores"


def score(node_id: str, value: int, model: str = "pipeline") -> PersonScore:
    return PersonScore(node_id=node_id, name=node_id, score=value, model=model)


class TestScoreChanges:
    def test_only_what_changed(self):
        # A night changes some 2,000 of 140,000 scores.
        assert score_changes([score("n1", 5), score("n2", 4)], {"n1": 5, "n2": 2}) == {
            "n2": 4
        }

    def test_a_person_the_model_dropped_loses_the_score(self):
        assert score_changes([score("kept", 2)], {"kept": 2, "gone": 3}) == {
            "gone": None
        }

    def test_a_page_without_a_score_gets_one(self):
        assert score_changes([score("new", 3)], {}) == {"new": 3}

    def test_a_partial_upload_takes_nothing_off(self):
        assert score_changes([score("n2", 3)], {"n1": 5}, retract=False) == {"n2": 3}

    def test_goes_out_as_whole_numbers(self):
        # Off a frame a score may come as a float, and the site takes integers.
        [sent] = score_changes([score("n1", typing.cast(int, 3.0))], {}).values()
        assert json.dumps(sent) == "3"


class TestScoresOnPages:
    def test_one_models_scores_by_page(self):
        people = pd.DataFrame(
            {
                "id": ["a", "b", "c"],
                "model_scores": [{"pipeline": 2, "pipeline-facts": 5}, {}, {"x": 1}],
            }
        )

        assert scores_on_pages(people, "pipeline") == {"a": 2}
        assert scores_on_pages(people, "pipeline-turnover") == {}

    def test_a_frame_that_never_kept_them_is_refused(self):
        # Read as no scores, every one would go up again and none would come off.
        with pytest.raises(ValueError, match="--refresh KorytaPeople"):
            scores_on_pages(pd.DataFrame({"id": ["a"]}), "pipeline")


class Site:
    """`/api/ingest/scores` over what the pages hold, as the endpoint keeps it."""

    def __init__(self, pages: dict[str, int | None], status_code: int = 200):
        self.pages = pages
        self.status_code = status_code
        self.requests: list[dict] = []

    def post(self, url, data=None, headers=None, timeout=None):
        assert url == URL
        assert headers["Authorization"] == "Bearer t1"
        body = json.loads(data)
        self.requests.append(body)
        answer = argparse.Namespace(status_code=self.status_code, text="nie")
        done: dict = {"written": 0, "retracted": 0, "unchanged": 0, "missing": []}
        for row in body["scores"]:
            node, wanted = row["nodeId"], row["score"]
            if node not in self.pages:
                done["missing"].append(node)
            elif self.pages[node] == wanted:
                done["unchanged"] += 1
            else:
                self.pages[node] = wanted
                done["retracted" if wanted is None else "written"] += 1
        answer.json = lambda: done
        return answer


class Tokens:
    who = "test"
    interactive = False

    def token(self) -> str:
        return "t1"

    def refresh(self) -> str:
        raise AssertionError("nothing was refused")


def uploading_to(site: Site, **args) -> ScoreUploader:
    given = {"model": None, "limit": None, "offset": 0, **args}
    return ScoreUploader(
        typing.cast(
            Args,
            argparse.Namespace(endpoint="https://koryta.test", type="score", **given),
        ),
        Tokens(),
        session=typing.cast(typing.Any, site),
    )


class TestReplaceScores:
    def test_the_counts_are_the_sites(self):
        # "again" was written since the export; "dropped" lost its score since.
        site = Site({"same": 1, "again": 4, "new": None, "gone": 3, "dropped": None})
        exported = {"same": 1, "again": 2, "gone": 3, "dropped": 2}
        rows = [score("same", 1), score("again", 4), score("new", 5)]

        outcome = uploading_to(site).replace_scores("pipeline", rows, exported)

        assert outcome == (1, 1, 2)
        [request] = site.requests
        assert request["model"] == "pipeline"
        assert {row["nodeId"] for row in request["scores"]} == {
            "again",
            "new",
            "gone",
            "dropped",
        }
        assert site.pages == {
            "same": 1,
            "again": 4,
            "new": 5,
            "gone": None,
            "dropped": None,
        }

    def test_a_person_with_no_page_is_neither_written_nor_unchanged(self, capsys):
        site = Site({"a": 1})
        rows = [score("a", 1), score("lost", 3)]

        outcome = uploading_to(site).replace_scores("pipeline", rows, {"a": 1})

        assert outcome == (0, 0, 1)
        assert "no page for lost" in capsys.readouterr().err

    def test_goes_in_requests_the_site_will_take(self):
        nodes = [f"n{i}" for i in range(uploader.SCORES_A_REQUEST + 1)]
        site = Site(dict.fromkeys(nodes))

        outcome = uploading_to(site).replace_scores(
            "pipeline", [score(node, 3) for node in nodes], {}
        )

        assert outcome == (len(nodes), 0, 0)
        assert [len(sent["scores"]) for sent in site.requests] == [
            uploader.SCORES_A_REQUEST,
            1,
        ]

    def test_nothing_changed_asks_nothing(self):
        site = Site({"a": 1})

        assert uploading_to(site).replace_scores(
            "pipeline", [score("a", 1)], {"a": 1}
        ) == (0, 0, 1)
        assert site.requests == []

    def test_a_refusal_raises_with_the_sites_answer(self):
        site = Site({"a": None}, status_code=403)

        with pytest.raises(IngestRefused, match="403 - nie for: 1 scores of pipeline"):
            uploading_to(site).replace_scores("pipeline", [score("a", 1)], {})


class TestModelOf:
    def test_takes_the_tag_the_rows_carry(self):
        assert (
            uploading_to(Site({})).model_of([score("n1", 3, "pipeline-capture")])
            == "pipeline-capture"
        )

    def test_refuses_a_run_that_mixes_models(self):
        # Reconciliation is per model: uploading two at once would take each
        # model's scores off on behalf of the other.
        with pytest.raises(ValueError, match="one model per upload"):
            uploading_to(Site({})).model_of(
                [score("n1", 3, "pipeline-capture"), score("n2", 3, "pipeline")]
            )

    def test_refuses_a_uid_the_site_would_read_as_a_person(self):
        with pytest.raises(ValueError, match="human review"):
            uploading_to(Site({}), model="pagerank").model_of(
                [score("n1", 3, "pipeline-pagerank")]
            )

    def test_an_override_wins_over_the_rows(self):
        assert (
            uploading_to(Site({}), model="pipeline-experiment").model_of(
                [score("n1", 3, "pipeline")]
            )
            == "pipeline-experiment"
        )
