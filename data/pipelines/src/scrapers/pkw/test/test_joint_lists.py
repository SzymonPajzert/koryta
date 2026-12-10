import json
from pathlib import Path

from scrapers.pkw.elections import committee_to_party


def _site_file() -> Path:
    for parent in Path(__file__).resolve().parents:
        if (parent / "frontend" / "shared").is_dir():
            return parent / "frontend" / "shared" / "jointLists.json"
    raise AssertionError("no frontend/shared above this checkout")


def test_the_site_knows_every_joint_list():
    """A joint list's candidacy is stored without a party, so the site reads
    its parties off the committee (`possibleParties` in
    frontend/shared/twoPlaces.ts)."""
    joint_lists = {
        committee: parties
        for committee, parties in committee_to_party.items()
        if len(parties) > 1
    }
    assert json.loads(_site_file().read_text(encoding="utf-8")) == joint_lists
