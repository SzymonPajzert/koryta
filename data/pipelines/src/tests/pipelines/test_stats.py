import pytest

from analysis.stats import Statistics
from conductor import setup_context

#: Reads the output of a pipeline (`read_or_process`): `data`, out of the
#: default run.
pytestmark = pytest.mark.data


@pytest.fixture
def ctx():
    return setup_context()[0]


@pytest.fixture
def stats(ctx):
    stats = Statistics()
    return stats.read_or_process(ctx)


def test_expected_people(stats):
    assert stats[stats["good"]]["count"].sum() > 7000
    assert stats[stats["good"] & stats["wiki_name"]]["count"].sum() > 450
