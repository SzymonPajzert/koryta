"""What `--only-changed` keeps, against a snapshot of what koryta.pl holds.

Every case here is a decision `frontend/server/api/ingest/person.post.ts` makes
for itself when the payload reaches it. A payload dropped by mistake is a fact
that never reaches the site and nothing to notice it by, so the cases that keep
a payload matter more than the ones that drop it.
"""

from types import SimpleNamespace
from unittest.mock import MagicMock

import numpy as np
import pandas as pd
import pytest

from analysis.payloads import PeoplePayloads
from analysis.payloads.person import (
    canonical_name,
    collapsed_people,
    hyphenate_surname,
    one_register_entry,
)
from analysis.payloads.site import (
    CORRECTED_END,
    EDGE_SEMANTICS,
    ENDED_EMPLOYMENT,
    ENRICHED_CANDIDACY,
    MISSING_COMPANY,
    MOVED_CANDIDACY,
    NEW_CANDIDACY,
    NEW_EMPLOYMENT,
    NEW_PERSON,
    PERSON_FIELDS,
    UNRESOLVED_REGION,
    SiteSnapshot,
    mandate_end,
)
from entities.composite import Election, Person
from entities.kbw import UNKNOWN_END_REASON
from scrapers.koryta.download import EDGE_FIELDS, KorytaNodes
from scrapers.stores import Context, Pipeline, ProcessPolicy

PERSON_ID = "person-1"
COMPANY_ID = "place-1"


def nodes(*extra, person=None):
    """The site's nodes: one person, one company, one region, plus `extra`."""
    stored_person = {
        "id": PERSON_ID,
        "type": "person",
        "name": "Jan Kowalski",
        "parties": ["PiS"],
        "rejestrIo": "https://rejestr.io/osoby/123",
    }
    stored_person.update(person or {})
    return pd.DataFrame.from_records(
        [
            stored_person,
            {
                "id": COMPANY_ID,
                "type": "place",
                "name": "Testowa S.A.",
                "krsNumber": "0000123456",
            },
            {"id": "teryt1465", "type": "region", "name": "Warszawa", "teryt": "1465"},
            *extra,
        ]
    )


def edges(*rows):
    return pd.DataFrame.from_records(list(rows)) if rows else pd.DataFrame()


def payload(**overrides):
    """The payload `PeoplePayloads` emits for the person the site already has."""
    base = {
        "name": "Jan Kowalski",
        "content": None,
        "companies": [],
        "elections": [],
        "sources": [],
        "parties": ["PiS"],
        "wikipedia": None,
        "rejestrIo": "https://rejestr.io/osoby/123",
        "birthDate": None,
    }
    base.update(overrides)
    return base


EMPLOYMENT = {
    "krs": "0000123456",
    "role": "Prezes",
    "start": "2020-01-01",
    "end": None,
}

STORED_EMPLOYMENT = {
    "id": "edge-employed-1",
    "type": "employed",
    "source": PERSON_ID,
    "target": COMPANY_ID,
    "name": "Prezes",
    "start_date": "2020-01-01",
}

CANDIDACY = {
    "election_type": "Samorząd",
    "committee": None,
    "election_year": "2024",
    "teryt": "1465",
    "party": None,
    "party_from_committee": False,
}

STORED_CANDIDACY = {
    "id": "edge-election-1",
    "type": "election",
    "source": PERSON_ID,
    "target": "teryt1465",
    "name": "kandydatura",
    "position": "Samorząd",
    "start_date": "2024-01-01",
}


def test_a_payload_the_site_already_holds_is_dropped():
    snapshot = SiteSnapshot(nodes(), edges(STORED_EMPLOYMENT, STORED_CANDIDACY))

    assert (
        snapshot.changes(payload(companies=[EMPLOYMENT], elections=[CANDIDACY])) == []
    )


def test_a_person_the_site_does_not_have_is_kept():
    snapshot = SiteSnapshot(nodes(), edges())

    assert snapshot.changes(
        payload(name="Anna Nowak", rejestrIo="https://rejestr.io/osoby/999")
    ) == [NEW_PERSON]


def test_a_new_spelling_of_a_stored_person_is_not_a_new_person():
    """The name is not the identity, and this is the whole duplicate bug.

    The pipeline picked a name out of a `list_distinct` whose order is a hash,
    so one human was "Andrzej Golimont" one run and "Andrzej Marcin Golimont"
    the next. Reading the second as somebody new is what filed 170 people under
    two pages each; the register entry is what says they are one. The most a
    fuller spelling does to the page is give it the middle name.
    """
    snapshot = SiteSnapshot(nodes(), edges())

    assert snapshot.changes(payload(name="Jan Marek Kowalski")) == [PERSON_FIELDS]
    assert snapshot.changes(payload(name="Jan Kowalsky")) == []


def test_a_middle_name_the_page_left_out_is_kept():
    """`updatedPerson` writes it in: 492 pages were made from the short form
    of a name the register also spells in full."""
    snapshot = SiteSnapshot(nodes(person={"name": "Antoni Sikoń"}), edges())

    assert snapshot.changes(payload(name="Antoni Ignacy Sikoń")) == [PERSON_FIELDS]


@pytest.mark.parametrize(
    "sent", ["Anna Nowak-Rudnik", "Anna Maria Nowak-Rudnik", "Anna Maria Nowak Rudnik"]
)
def test_the_hyphen_of_a_double_surname_the_page_spaces_is_kept(sent):
    """`updatedPerson` writes in the hyphen PKW or Wikipedia gives, as it does
    a middle name, and the two together."""
    snapshot = SiteSnapshot(nodes(person={"name": "Anna Nowak Rudnik"}), edges())

    assert snapshot.changes(payload(name=sent)) == [PERSON_FIELDS]


@pytest.mark.parametrize(
    ("stored", "sent"),
    [
        # The page has more than the payload; a name is never shortened.
        ("Antoni Ignacy Sikoń", "Antoni Sikoń"),
        # Another spelling, which `updatedPerson` leaves to whoever wrote the
        # page's - and which would otherwise keep the payload every night.
        ("Anna Kowalska", "Anna Maria Nowak"),
        ("Kamil Barczyk", "KAMIL SEBASTIAN BARCZYK"),
        # A hyphen the page has is never spaced again, and a hyphen is never
        # cover for another word or another case.
        ("Anna Nowak-Rudnik", "Anna Nowak Rudnik"),
        ("Anna Nowak Rudnik", "Anna Nowak-Rudnicka"),
        ("Anna Nowak Rudnik", "Anna NOWAK-Rudnik"),
    ],
)
def test_a_name_the_ingest_would_not_take_is_dropped(stored, sent):
    snapshot = SiteSnapshot(nodes(person={"name": stored}), edges())

    assert snapshot.changes(payload(name=sent)) == []


def test_a_namesake_with_another_register_entry_is_a_new_person():
    """And the other direction, which matching loosely would have made worse.

    Two strangers share a name; only the register tells them apart. 36 stored
    nodes have had one overwrite the other's `rejestrIo` already.
    """
    snapshot = SiteSnapshot(nodes(), edges())

    assert snapshot.changes(payload(rejestrIo="https://rejestr.io/osoby/456")) == [
        NEW_PERSON
    ]


#: A page `/api/nodes/merge` folded into the person's. It keeps the name and the
#: register link that find it, and the merge took its edges. Its id sorts before
#: the person's, so it is the page a query on either reads first.
MERGED_AWAY = {
    "id": "person-0",
    "type": "person",
    "name": "Jan Kowalski",
    "rejestrIo": "https://rejestr.io/osoby/123",
    "merged_into": PERSON_ID,
}


class TestAMergedAwayPage:
    """The ingest writes onto the page a merge leads to (`lookupNodeDoc`,
    `resolveMergedNode`), so that is the page a payload is compared with.
    Compared with the merged-away one, which has no edges, every job and
    candidacy read as new: 74 people of the 2026-10-12 night's plan were judged
    that way."""

    @staticmethod
    def site(person=None):
        """`nodes`, with the merged-away page ahead of the person's."""
        return pd.concat(
            [pd.DataFrame.from_records([MERGED_AWAY]), nodes(person=person)],
            ignore_index=True,
        )

    @staticmethod
    def landing(snapshot, sent):
        found = snapshot.resolve(sent)
        return (None if found.page is None else found.page["id"], found.how)

    def test_what_the_live_page_holds_is_not_news(self):
        snapshot = SiteSnapshot(self.site(), edges(STORED_EMPLOYMENT, STORED_CANDIDACY))
        sent = payload(companies=[EMPLOYMENT], elections=[CANDIDACY])

        assert self.landing(snapshot, sent) == (PERSON_ID, "rejestrIo")
        assert snapshot.changes(sent) == []

    def test_a_link_only_the_merged_away_page_holds_is_news_for_the_live_one(self):
        """Why the merged-away page stays in the register index rather than
        being left out of it: the ingest finds it by the link, and writes the
        link onto the page it was merged into."""
        snapshot = SiteSnapshot(
            self.site(person={"rejestrIo": None}), edges(STORED_EMPLOYMENT)
        )
        sent = payload(companies=[EMPLOYMENT])

        assert self.landing(snapshot, sent) == (PERSON_ID, "rejestrIo")
        assert snapshot.changes(sent) == [PERSON_FIELDS]

    def test_a_page_id_is_judged_by_the_live_page_its_birth_date_included(self):
        """`refuseAnotherBirthDate` reads the page the merge leads to: here the
        merged-away one stores no date, and the live one another than the
        payload's."""
        snapshot = SiteSnapshot(
            self.site(person={"birthDate": "1967-09-21"}), edges(STORED_EMPLOYMENT)
        )
        sent = payload(korytaId="person-0", rejestrIo=None, companies=[EMPLOYMENT])

        assert self.landing(snapshot, sent) == (PERSON_ID, "korytaId")
        assert snapshot.changes(sent) == []
        refused = snapshot.resolve(dict(sent, birthDate="1971-03-14"))
        assert (refused.page, refused.held) == (None, True)


def test_the_page_a_lookup_reads_first_is_the_lowest_id_in_any_frame_order():
    """`limit(1)` reads the match with the lowest document id, which is where
    the ingest writes when two pages hold one register link or one name. The
    frame is in id order only while its shards' names list in it."""
    later = {
        "id": "person-2",
        "type": "person",
        "name": "Jan Kowalski",
        "rejestrIo": "https://rejestr.io/osoby/123",
    }
    frame = pd.concat([pd.DataFrame.from_records([later]), nodes()], ignore_index=True)
    snapshot = SiteSnapshot(frame, edges(STORED_EMPLOYMENT))

    assert snapshot.person_for(payload())["id"] == PERSON_ID
    assert snapshot.person_for(payload(rejestrIo=None))["id"] == PERSON_ID
    assert snapshot.changes(payload(companies=[EMPLOYMENT])) == []


def test_a_party_the_node_does_not_carry_is_kept():
    snapshot = SiteSnapshot(nodes(), edges())

    assert snapshot.changes(payload(parties=["PiS", "PSL"])) == [PERSON_FIELDS]


def test_a_party_the_node_already_carries_is_dropped():
    snapshot = SiteSnapshot(nodes(), edges())

    assert snapshot.changes(payload(parties=["PiS"])) == []


def test_a_party_added_to_a_list_a_person_stated_is_dropped():
    """`partiesSource: "manual"` and `updatedPerson` leaves the list alone.

    A person stated it, so a payload naming another party writes nothing - and
    a candidate of a coalition committee can arrive naming both its parties.
    Read as a change, each pinned person was sent night after night, taking a
    place under the upload's cap to write nothing.
    """
    snapshot = SiteSnapshot(nodes(person={"partiesSource": "manual"}), edges())

    assert snapshot.changes(payload(parties=["PiS", "PSL"])) == []


def test_a_list_a_person_stated_does_not_stop_the_rest_being_learned():
    """Only `parties` is pinned; the node still learns everything else."""
    snapshot = SiteSnapshot(nodes(person={"partiesSource": "manual"}), edges())

    assert snapshot.changes(
        payload(parties=["PiS", "PSL"], birthDate="1967-09-20")
    ) == [PERSON_FIELDS]


@pytest.mark.parametrize(
    ("marker", "sent"),
    [
        ("partiesSource", {"parties": ["PiS", "PSL"]}),
        ("wikipediaSource", {"wikipedia": "https://pl.wikipedia.org/wiki/Jan"}),
    ],
)
@pytest.mark.parametrize(
    ("value", "expected"),
    [("manual", []), (None, [PERSON_FIELDS])],
)
def test_the_marker_survives_the_trip_through_the_export(
    tmp_path, marker, sent, value, expected
):
    """What `SiteSnapshot` reads is `KorytaNodes`' output, narrowed to
    `NODE_FIELDS` and read back off disk with its dtypes. Leave the column out
    of `NODE_FIELDS` and the marker never arrives, so every pinned person is a
    change again; and the people without it, the column empty, must read as
    unpinned rather than trip over a NaN.
    """
    stored = nodes(person={marker: value} if value else {})
    path = tmp_path / "koryta_nodes.jsonl"
    stored.reindex(columns=KorytaNodes.fields).to_json(
        path, orient="records", lines=True
    )
    read = pd.read_json(path, lines=True, dtype=KorytaNodes.dtype)

    snapshot = SiteSnapshot(read, edges())

    assert snapshot.changes(payload(**sent)) == expected


def test_a_main_party_the_lists_settle_already_is_dropped():
    """One named party is its own main party (`mainPartyOf`), so a payload
    naming it writes nothing, and keeps nobody in the night's plan."""
    snapshot = SiteSnapshot(nodes(person={"parties": ["Inne", "PiS"]}), edges())

    assert snapshot.changes(payload(parties=["PiS"], mainParty="PiS")) == []


def test_a_main_party_between_two_is_kept():
    snapshot = SiteSnapshot(nodes(person={"parties": ["PSL", "PiS"]}), edges())

    assert snapshot.changes(payload(parties=["PSL"], mainParty="PSL")) == [
        PERSON_FIELDS
    ]


def test_a_main_party_the_page_holds_is_dropped():
    stored = {"parties": ["PSL", "PiS"], "mainParty": "PSL"}
    snapshot = SiteSnapshot(nodes(person=stored), edges())

    assert snapshot.changes(payload(parties=["PSL"], mainParty="PSL")) == []


def test_a_main_party_a_person_chose_is_left_alone():
    stored = {"parties": ["PSL", "PiS"], "mainParty": "PiS", "partiesSource": "manual"}
    snapshot = SiteSnapshot(nodes(person=stored), edges())

    assert snapshot.changes(payload(parties=["PSL"], mainParty="PSL")) == []


def test_a_pinned_page_without_a_main_party_takes_one():
    """A person set the list before there was a main party to choose."""
    stored = {"parties": ["PSL", "PiS"], "partiesSource": "manual"}
    snapshot = SiteSnapshot(nodes(person=stored), edges())

    assert snapshot.changes(payload(parties=["PSL"], mainParty="PSL")) == [
        PERSON_FIELDS
    ]


def test_a_main_party_the_page_does_not_hold_is_dropped():
    """A pinned list keeps out a party the payload names, main or not."""
    stored = {"parties": ["PO", "PiS"], "partiesSource": "manual"}
    snapshot = SiteSnapshot(nodes(person=stored), edges())

    assert snapshot.changes(payload(parties=["PSL"], mainParty="PSL")) == []


def test_a_rejestr_io_link_the_node_lacks_is_kept():
    """Also the fallback match: 880 people predate the pipeline sending a
    register entry, and the name is the only thing left to find them by. The
    payload is kept because it has one to give them."""
    snapshot = SiteSnapshot(nodes(person={"rejestrIo": None}), edges())

    assert snapshot.changes(payload()) == [PERSON_FIELDS]


@pytest.mark.parametrize(
    "spelled",
    ["https://rejestr.io/osoby/123/jan-kowalski", "https://rejestr.io/osoby/123/"],
)
def test_the_page_s_own_entry_spelled_another_way_is_still_learned(spelled):
    """The same entry, and the ingest writes the bare link over it."""
    snapshot = SiteSnapshot(nodes(person={"rejestrIo": spelled}), edges())

    assert snapshot.changes(payload(korytaId=PERSON_ID)) == [PERSON_FIELDS]


def test_a_birth_date_the_node_lacks_is_kept():
    snapshot = SiteSnapshot(nodes(), edges())

    assert snapshot.changes(payload(birthDate="1967-09-20")) == [PERSON_FIELDS]


def test_a_birth_date_the_node_already_carries_is_dropped():
    """`updatedPerson` fills this in and never rewrites it, so a payload that
    disagrees with a stored date writes nothing at all. A filter that counted
    the disagreement as a change would keep every one of the 106020 people the
    register has a date for, forever."""
    snapshot = SiteSnapshot(nodes(person={"birthDate": "1967-09-21"}), edges())

    assert snapshot.changes(payload(birthDate="1967-09-20")) == []


def test_an_empty_content_is_not_a_change():
    """`updatedPerson` learns nothing from a field the payload leaves blank."""
    snapshot = SiteSnapshot(nodes(), edges())

    assert snapshot.changes(payload(content="")) == []


@pytest.mark.parametrize("stored", ["https://pl.wikipedia.org/wiki/Jan_(poseł)", ""])
def test_a_wikipedia_link_a_person_set_or_took_off_is_not_replaced(stored):
    """`wikipediaSource: "manual"` and `updatedPerson` leaves the link alone."""
    sent = payload(wikipedia="https://pl.wikipedia.org/wiki/Jan")
    by_hand = nodes(person={"wikipedia": stored, "wikipediaSource": "manual"})
    by_pipeline = nodes(person={"wikipedia": stored})

    assert SiteSnapshot(by_hand, edges()).changes(sent) == []
    assert SiteSnapshot(by_pipeline, edges()).changes(sent) == [PERSON_FIELDS]


def test_a_link_the_pipeline_does_not_have_is_not_a_change():
    """NaN is how a pandas row says "no Wikipedia page", not a link to write.

    `map_person_payload` reads these off a frame, so an absent link arrives as
    NaN rather than None - truthy, and unequal to itself. Counted literally it
    made every person without a Wikipedia page look outdated: 4186 of the 4341
    people on koryta.pl, against 189 that would really learn one.
    """
    snapshot = SiteSnapshot(nodes(), edges())

    assert snapshot.changes(payload(wikipedia=float("nan"))) == []


def test_an_employment_at_a_company_the_site_lacks_is_kept():
    snapshot = SiteSnapshot(nodes(), edges())
    unknown = dict(EMPLOYMENT, krs="0000999999")

    assert snapshot.changes(payload(companies=[unknown])) == [MISSING_COMPANY]


def test_a_second_spell_at_one_company_is_kept():
    """Two spells differ in `start_date`, which is what makes them two facts."""
    snapshot = SiteSnapshot(nodes(), edges(STORED_EMPLOYMENT))
    second = dict(EMPLOYMENT, start="2023-05-01")

    assert snapshot.changes(payload(companies=[EMPLOYMENT, second])) == [NEW_EMPLOYMENT]


def test_a_repeated_row_is_a_second_fact_the_site_may_not_have():
    """A payload stating one spell twice states two, and one stored edge is one.

    `findEdgeOrCreate` reads a repeat as a second fact rather than a duplicate,
    so the second row goes looking for a second stored edge and does not find
    one here. What it does when there *are* two is
    `test_a_repeated_row_matches_the_second_stored_spell`.
    """
    snapshot = SiteSnapshot(nodes(), edges(STORED_EMPLOYMENT))

    assert snapshot.changes(payload(companies=[EMPLOYMENT, EMPLOYMENT])) == [
        NEW_EMPLOYMENT
    ]


def test_a_repeated_row_matches_the_second_stored_spell():
    """Two rows saying one thing, two stored edges saying it: nothing to write.

    This used to assert the opposite, mirroring an ingest that would have
    written a third edge here - `findEdgeOrCreate` counted a same-identity
    claim twice, once through `occurrence` and once by filtering it out, so the
    second row looked for index 1 of a one-element list and missed. Round-
    tripping the 31 August export found 826 groups on the site that a re-upload
    would have grown that way. The ingest now counts it once and so does this.
    """
    stored_twice = edges(
        STORED_EMPLOYMENT, dict(STORED_EMPLOYMENT, id="edge-employed-2")
    )

    assert (
        SiteSnapshot(nodes(), stored_twice).changes(
            payload(companies=[EMPLOYMENT, EMPLOYMENT])
        )
        == []
    )


def test_a_third_repeated_row_is_still_a_fact_the_site_lacks():
    """The collection settles at max(rows, stored), never below it."""
    stored_twice = edges(
        STORED_EMPLOYMENT, dict(STORED_EMPLOYMENT, id="edge-employed-2")
    )

    assert SiteSnapshot(nodes(), stored_twice).changes(
        payload(companies=[EMPLOYMENT, EMPLOYMENT, EMPLOYMENT])
    ) == [NEW_EMPLOYMENT]


def test_an_end_date_is_learned_onto_the_stored_spell():
    """`end_date` is learned later, so one spell closed since is one spell -
    and the end is written onto it, so the payload is kept.

    This used to assert the payload was dropped, mirroring an ingest that read
    the exact match as nothing to do and left the job current on the site for
    good (Anna Konieczyńska's KARR seat, closed in the register on 2026-08-25).
    """
    snapshot = SiteSnapshot(nodes(), edges(STORED_EMPLOYMENT))
    closed = dict(EMPLOYMENT, end="2024-03-01")

    assert snapshot.changes(payload(companies=[closed])) == [ENDED_EMPLOYMENT]


def test_an_end_the_site_already_holds_is_dropped():
    stored = dict(STORED_EMPLOYMENT, end_date="2024-03-01")
    snapshot = SiteSnapshot(nodes(), edges(stored))
    closed = dict(EMPLOYMENT, end="2024-03-01")

    assert snapshot.changes(payload(companies=[closed])) == []


def test_another_end_than_the_stored_one_is_kept():
    """The ingest writes the register's over one only an import wrote."""
    stored = dict(STORED_EMPLOYMENT, end_date="2024-01-31")
    snapshot = SiteSnapshot(nodes(), edges(stored))
    closed = dict(EMPLOYMENT, end="2024-03-01")

    assert snapshot.changes(payload(companies=[closed])) == [CORRECTED_END]


def test_a_spare_copy_with_an_end_of_its_own_is_left_alone():
    """The ingest ends the open copies of a job stored twice, no others."""
    stored_twice = edges(
        dict(STORED_EMPLOYMENT, end_date="2024-03-01"),
        dict(STORED_EMPLOYMENT, id="edge-employed-2", end_date="2024-06-30"),
    )
    snapshot = SiteSnapshot(nodes(), stored_twice)
    closed = dict(EMPLOYMENT, end="2024-03-01")

    assert snapshot.changes(payload(companies=[closed])) == []


def test_a_job_the_payload_sends_open_is_not_reopened():
    stored = dict(STORED_EMPLOYMENT, end_date="2024-03-01")
    snapshot = SiteSnapshot(nodes(), edges(stored))

    assert snapshot.changes(payload(companies=[EMPLOYMENT])) == []


@pytest.mark.parametrize("deleted", [True, 1.0])
def test_a_removed_job_learns_no_end(deleted):
    """The ingest leaves a removed edge as it is; `deleted` reads back off a
    frame on disk as 1.0."""
    stored = dict(STORED_EMPLOYMENT, deleted=deleted)
    snapshot = SiteSnapshot(nodes(), edges(stored))
    closed = dict(EMPLOYMENT, end="2024-03-01")

    assert snapshot.changes(payload(companies=[closed])) == []


@pytest.mark.parametrize("other", [{"end_date": "2024-03-01"}, {"deleted": True}])
def test_an_open_copy_of_a_job_stored_twice_learns_its_end(other):
    """Beside a copy that holds the end already, or one that was removed."""
    stored_twice = edges(
        dict(STORED_EMPLOYMENT, **other), dict(STORED_EMPLOYMENT, id="edge-employed-2")
    )
    snapshot = SiteSnapshot(nodes(), stored_twice)
    closed = dict(EMPLOYMENT, end="2024-03-01")

    assert snapshot.changes(payload(companies=[closed])) == [ENDED_EMPLOYMENT]


def test_a_removed_copy_beside_one_that_has_ended_is_no_change():
    stored_twice = edges(
        dict(STORED_EMPLOYMENT, deleted=True),
        dict(STORED_EMPLOYMENT, id="edge-employed-2", end_date="2024-03-01"),
    )
    snapshot = SiteSnapshot(nodes(), stored_twice)
    closed = dict(EMPLOYMENT, end="2024-03-01")

    assert snapshot.changes(payload(companies=[closed])) == []


def test_a_candidacy_that_would_learn_a_committee_is_kept():
    """Every stored candidacy predates the ingest accepting a committee."""
    snapshot = SiteSnapshot(nodes(), edges(STORED_CANDIDACY))
    with_committee = dict(
        CANDIDACY,
        committee="Komitet Wyborczy Prawo i Sprawiedliwość",
        party="PiS",
        party_from_committee=True,
    )

    assert snapshot.changes(payload(elections=[with_committee])) == [ENRICHED_CANDIDACY]


def test_a_candidacy_that_would_learn_it_was_won_is_kept():
    """What the backfill turns on, and what would silently drop it.

    `--only-changed` decides what an upload would write, so a result the
    prediction does not model is a person dropped from the run that was meant
    to tell 15,681 stored candidacies what happened to them.
    """
    snapshot = SiteSnapshot(nodes(), edges(STORED_CANDIDACY))
    won = dict(CANDIDACY, elected=True)

    assert snapshot.changes(payload(elections=[won])) == [ENRICHED_CANDIDACY]


def test_a_candidacy_already_marked_won_is_dropped():
    stored = dict(STORED_CANDIDACY, elected=True)
    snapshot = SiteSnapshot(nodes(), edges(stored))
    won = dict(CANDIDACY, elected=True)

    assert snapshot.changes(payload(elections=[won])) == []


#: What PKW says of a 2024 candidate on a voters' committee's list.
BACKING = {
    "supported_by": "popierana przez partię polityczną: Prawo i Sprawiedliwość",
    "backing_parties": ["PiS"],
}


def test_a_candidacy_that_would_learn_who_backed_it_is_kept():
    """Every stored candidacy predates the ingest accepting PKW's statements,
    and nothing else about it changes."""
    snapshot = SiteSnapshot(nodes(), edges(STORED_CANDIDACY))
    backed = dict(CANDIDACY, **BACKING)

    assert snapshot.changes(payload(elections=[backed])) == [ENRICHED_CANDIDACY]


def test_a_candidacy_whose_statements_are_stored_is_dropped():
    # Off a frame read back from disk, a list is an array.
    stored = {**STORED_CANDIDACY, **BACKING, "backing_parties": np.array(["PiS"])}
    snapshot = SiteSnapshot(nodes(), edges(stored))
    backed = dict(CANDIDACY, **BACKING)

    assert snapshot.changes(payload(elections=[backed])) == []


def test_a_statement_read_differently_is_written_onto_the_same_candidacy():
    """The parties are read off a statement through a table that grows: one the
    site did not name went to „Inne” until it did. The ingest replaces the
    stored reading, on the copy that holds it, also where that copy still waits
    for a reviewer to approve its committee."""
    stored = {**STORED_CANDIDACY, **BACKING, "backing_parties": ["Inne"]}
    snapshot = SiteSnapshot(nodes(), edges(stored))
    backed = dict(CANDIDACY, **BACKING, committee="KWW Tomasza Hapunowicza")

    assert snapshot.changes(payload(elections=[backed])) == [ENRICHED_CANDIDACY]


#: Marcin Witko's 2010 in Tomaszów Mazowiecki, as the 10-12 night stored it: a
#: council seat he won and a mayoral race he lost, both „Samorząd” in his
#: powiat, so the result is all that tells the two copies apart.
WON_COPY = dict(STORED_CANDIDACY, id="edge-election-1", elected=True)
LOST_COPY = dict(STORED_CANDIDACY, id="edge-election-2")
LOST_RUN = dict(CANDIDACY, elected=False)
WON_RUN = dict(CANDIDACY, elected=True)


@pytest.mark.parametrize(
    "stored",
    [
        pytest.param([WON_COPY, LOST_COPY], id="won-copy-first"),
        pytest.param(
            [dict(LOST_COPY, id="edge-election-0"), WON_COPY], id="lost-copy-first"
        ),
    ],
)
def test_a_won_and_a_lost_run_sent_again_change_nothing(stored):
    """Each row goes back to the copy that says what it says.

    Paired by position, the lost row took whichever copy sorted first. With the
    won copy first, the won row was left the lost copy to write its win onto;
    with the lost copy first, it found nothing and was a new candidacy, the win
    stored a third time.
    """
    snapshot = SiteSnapshot(nodes(), edges(*stored))

    assert snapshot.changes(payload(elections=[LOST_RUN, WON_RUN])) == []


def test_the_won_run_keeps_the_only_copy_that_says_it_was_won():
    """One stored copy, won, and two rows: one new candidacy.

    The prediction only says that one is written, not which, so this held
    before the won rows went first too. Which one it is - the lost run, rather
    than the win stored again beside the won copy - is in `person.test.ts`.
    """
    snapshot = SiteSnapshot(nodes(), edges(WON_COPY))

    assert snapshot.changes(payload(elections=[LOST_RUN, WON_RUN])) == [NEW_CANDIDACY]


def test_a_recorded_defeat_is_not_something_the_upload_would_write():
    """`createElection` writes only a win, so predicting one would be wrong."""
    snapshot = SiteSnapshot(nodes(), edges(STORED_CANDIDACY))
    lost = dict(CANDIDACY, elected=False)

    assert snapshot.changes(payload(elections=[lost])) == []


#: A 2024 seat its holder gave up, and the run of whoever took it over.
ENDING = {"end_date": "2024-06-04", "end_reason": "zrzeczenie się mandatu"}
STORED_WON = dict(STORED_CANDIDACY, elected=True)
ENDED_RUN = dict(CANDIDACY, elected=True, **ENDING)
TAKEN_OVER_RUN = dict(CANDIDACY, elected=True, seat_from="2024-09-16")


def test_a_candidacy_that_would_learn_its_mandate_ended_is_kept():
    snapshot = SiteSnapshot(nodes(), edges(STORED_WON))

    assert snapshot.changes(payload(elections=[ENDED_RUN])) == [ENRICHED_CANDIDACY]


def test_a_candidacy_that_would_learn_why_its_mandate_ended_is_kept():
    stored = dict(STORED_WON, end_date="2024-06-04")
    snapshot = SiteSnapshot(nodes(), edges(stored))

    assert snapshot.changes(payload(elections=[ENDED_RUN])) == [ENRICHED_CANDIDACY]


def test_a_mandate_end_already_stored_is_dropped():
    snapshot = SiteSnapshot(nodes(), edges(dict(STORED_WON, **ENDING)))

    assert snapshot.changes(payload(elections=[ENDED_RUN])) == []


def test_another_stored_mandate_end_stands():
    """The ingest fills a blank end and never rewrites one - and the row stays
    on that candidacy where it adds something else, rather than being stored a
    second time beside it."""
    snapshot = SiteSnapshot(nodes(), edges(dict(STORED_WON, **ENDING)))
    later = dict(ENDED_RUN, end_date="2024-06-05")

    assert snapshot.changes(payload(elections=[later])) == []
    assert snapshot.changes(
        payload(elections=[dict(later, committee="KWW Nasza Gmina")])
    ) == [ENRICHED_CANDIDACY]


@pytest.mark.parametrize(
    ("stored", "sent", "written"),
    [
        (dict(STORED_WON, end_date="", end_reason=""), ENDED_RUN, []),
        (dict(STORED_WON, end_date="", end_reason=None), ENDED_RUN, []),
        (dict(STORED_WON, end_date=None), ENDED_RUN, [ENRICHED_CANDIDACY]),
        (dict(STORED_CANDIDACY, seat_from=""), TAKEN_OVER_RUN, []),
        (
            dict(STORED_CANDIDACY, seat_from=""),
            dict(CANDIDACY, elected=True),
            [ENRICHED_CANDIDACY],
        ),
    ],
)
def test_what_somebody_cleared_is_not_written_back(stored, sent, written):
    """The edit form stores a cleared field as "": `edges.test.ts` has the same."""
    snapshot = SiteSnapshot(nodes(), edges(stored))

    assert snapshot.changes(payload(elections=[sent])) == written


def test_an_end_saved_on_the_vote_day_does_not_hide_a_mandate_end():
    """The edit form saved the election day the row showed as its end."""
    stored = dict(STORED_WON, end_date="2024-04-07")
    snapshot = SiteSnapshot(nodes(), edges(stored))

    assert snapshot.changes(payload(elections=[ENDED_RUN])) == [ENRICHED_CANDIDACY]
    # And such an end is no news either.
    assert snapshot.changes(payload(elections=[dict(CANDIDACY, elected=True)])) == []


def test_a_seat_taken_over_is_kept():
    snapshot = SiteSnapshot(nodes(), edges(STORED_CANDIDACY))

    assert snapshot.changes(payload(elections=[TAKEN_OVER_RUN])) == [ENRICHED_CANDIDACY]


def test_a_seat_taken_over_already_stored_is_dropped():
    stored = dict(STORED_WON, seat_from="2024-09-16")
    snapshot = SiteSnapshot(nodes(), edges(stored))

    assert snapshot.changes(payload(elections=[TAKEN_OVER_RUN])) == []


def test_the_reason_of_an_end_without_a_day_is_written_once():
    undated = dict(CANDIDACY, elected=True, end_reason=UNKNOWN_END_REASON)
    snapshot = SiteSnapshot(nodes(), edges(STORED_WON))
    assert snapshot.changes(payload(elections=[undated])) == [ENRICHED_CANDIDACY]

    stored = dict(STORED_WON, end_reason=UNKNOWN_END_REASON)
    snapshot = SiteSnapshot(nodes(), edges(stored))
    assert snapshot.changes(payload(elections=[undated])) == []


def test_a_reason_is_written_over_an_unknown_one_and_not_the_other_way_round():
    stored = dict(STORED_WON, end_reason=UNKNOWN_END_REASON)
    snapshot = SiteSnapshot(nodes(), edges(stored))
    known = dict(CANDIDACY, elected=True, end_reason=ENDING["end_reason"])
    assert snapshot.changes(payload(elections=[known])) == [ENRICHED_CANDIDACY]

    stored = dict(STORED_WON, end_reason=ENDING["end_reason"])
    snapshot = SiteSnapshot(nodes(), edges(stored))
    unknown = dict(CANDIDACY, elected=True, end_reason=UNKNOWN_END_REASON)
    assert snapshot.changes(payload(elections=[unknown])) == []


def test_the_export_carries_every_annotation_of_a_candidacy():
    """Left out, a stored annotation reads as one every payload would add."""
    assert set(EDGE_SEMANTICS["election"].annotations) <= set(EDGE_FIELDS)


# The same table as `mandateEnd` in frontend/tests/shared/electionDays.test.ts.
@pytest.mark.parametrize(
    ("end", "start", "position", "by_election", "expected"),
    [
        ("2024-06-04", "2024-01-01", "Rada powiatu", None, "2024-06-04"),
        ("2024-04-07", "2024-01-01", "Samorząd", None, None),
        ("2024-04-07", "2024-04-07", "Samorząd", None, None),
        ("2023-10-15", "2023-10-15", "Sejm", None, None),
        ("2024-03-01", "2024-01-01", "Rada gminy", None, None),
        ("2024", "2024-01-01", "Rada gminy", None, None),
        ("2024-06-09", "2024-01-01", "Parlament Europejski", None, None),
        ("2024-06-09", "2024-01-01", "Rada gminy", None, "2024-06-09"),
        ("2024-03-01", "2024-01-01", "Wójt", True, "2024-03-01"),
        ("2010-11-21", "2006-11-26", "", None, "2010-11-21"),
        ("2024-06-04", None, "Rada gminy", None, "2024-06-04"),
        ("", "2024-01-01", "Rada gminy", None, None),
        (None, "2024-01-01", "Rada gminy", None, None),
    ],
)
def test_mandate_end(end, start, position, by_election, expected):
    assert mandate_end(end, start, position, by_election) == expected


def test_a_committee_that_differs_only_in_case_is_dropped():
    """PKW writes the same committee differently from one year's file to the next."""
    stored = dict(STORED_CANDIDACY, committee="KW  Prawo i Sprawiedliwość")
    snapshot = SiteSnapshot(nodes(), edges(stored))
    same = dict(CANDIDACY, committee="kw prawo i sprawiedliwość")

    assert snapshot.changes(payload(elections=[same])) == []


def test_a_candidacy_in_another_year_is_kept():
    snapshot = SiteSnapshot(nodes(), edges(STORED_CANDIDACY))
    older = dict(CANDIDACY, election_year="2018")

    assert snapshot.changes(payload(elections=[older])) == [NEW_CANDIDACY]


def test_a_candidacy_the_stored_edge_contradicts_is_kept():
    snapshot = SiteSnapshot(nodes(), edges(STORED_CANDIDACY))
    other_office = dict(CANDIDACY, election_type="Sejm")

    assert snapshot.changes(payload(elections=[other_office])) == [NEW_CANDIDACY]


def test_a_term_only_the_reviewer_knows_is_not_a_disagreement():
    """The scrapers never send `term`; saying nothing is not saying "none"."""
    stored = dict(STORED_CANDIDACY, term="2024-2029")
    snapshot = SiteSnapshot(nodes(), edges(stored))

    assert snapshot.changes(payload(elections=[CANDIDACY])) == []


def test_an_office_the_reviewer_narrowed_down_is_not_a_disagreement():
    """The payload says "Samorząd" of every local candidacy.

    A reader who has since told the site which council it was has not
    contradicted it. Kept as a new candidacy, the upload would store the
    vague row beside theirs.
    """
    stored = dict(STORED_CANDIDACY, position="Rada gminy")
    snapshot = SiteSnapshot(nodes(), edges(stored))

    assert snapshot.changes(payload(elections=[CANDIDACY])) == []


def test_a_stored_samorzad_candidacy_learns_its_office():
    """What the pipeline sends once it carries the office out of PKW's files.

    Read as a disagreement, the named run would be a new candidacy written
    beside the stored „Samorząd” one - for every local candidacy on the site.
    """
    snapshot = SiteSnapshot(nodes(), edges(STORED_CANDIDACY))
    named = dict(CANDIDACY, election_type="Rada miasta")

    assert snapshot.changes(payload(elections=[named])) == [ENRICHED_CANDIDACY]


def test_an_office_already_named_is_not_learned_again():
    stored = dict(STORED_CANDIDACY, position="Rada miasta")
    snapshot = SiteSnapshot(nodes(), edges(stored))
    named = dict(CANDIDACY, election_type="Rada miasta")

    assert snapshot.changes(payload(elections=[named])) == []


def test_a_council_run_and_a_mayoral_run_name_their_own_copies():
    """Marcin Witko's 2010 pair, named: each row fills in one copy, and
    neither is a new candidacy."""
    snapshot = SiteSnapshot(nodes(), edges(WON_COPY, LOST_COPY))
    mayoral = dict(LOST_RUN, election_type="Prezydent")
    council = dict(WON_RUN, election_type="Rada miasta")

    assert snapshot.changes(payload(elections=[mayoral, council])) == [
        ENRICHED_CANDIDACY,
        ENRICHED_CANDIDACY,
    ]


def test_another_named_office_is_another_candidacy():
    stored = dict(STORED_CANDIDACY, position="Rada miasta")
    snapshot = SiteSnapshot(nodes(), edges(stored))
    mayoral = dict(CANDIDACY, election_type="Prezydent")

    assert snapshot.changes(payload(elections=[mayoral])) == [NEW_CANDIDACY]


def test_a_national_office_is_still_not_the_local_one():
    stored = dict(STORED_CANDIDACY, position="Senat")
    snapshot = SiteSnapshot(nodes(), edges(stored))

    assert snapshot.changes(payload(elections=[CANDIDACY])) == [NEW_CANDIDACY]


def test_a_candidacy_with_no_region_on_the_site_is_reported():
    snapshot = SiteSnapshot(nodes(), edges())
    elsewhere = dict(CANDIDACY, teryt="0201")

    assert snapshot.changes(payload(elections=[elsewhere])) == [UNRESOLVED_REGION]


def test_reporting_an_unplaceable_candidacy_does_not_keep_the_payload(
    mock_ctx, monkeypatch
):
    """The ingest drops it and says so, so uploading achieves nothing.

    It used to *throw*, and a payload that would fail is one somebody has to
    see fail - which is why this was the one reason that kept a payload without
    being a write.
    """
    snapshot = SiteSnapshot(nodes(), edges(STORED_EMPLOYMENT, STORED_CANDIDACY))
    monkeypatch.setattr(
        SiteSnapshot, "read", classmethod(lambda cls, ctx, date=None: snapshot)
    )
    person = Person(
        name="Jan Kowalski",
        companies=[],
        elections=[Election(**dict(CANDIDACY, teryt="0201"))],
        sources=[],
        parties=["PiS"],
        rejestrIo="https://rejestr.io/osoby/123",
    )

    kept = _people_payloads(only_changed=True).only_changed(mock_ctx, [person])

    assert kept == []


def test_a_candidacy_the_ingest_skips_is_dropped():
    """PKW published no districts for the 1997 Sejm, so its candidacies carry
    no TERYT, and the ingest drops one without failing."""
    snapshot = SiteSnapshot(nodes(), edges())
    sejm = dict(CANDIDACY, election_type="Sejm", election_year="1997", teryt=None)

    assert snapshot.changes(payload(elections=[sejm])) == []


def test_a_european_candidacy_without_a_district_is_reported():
    """Every European list now names its district, so one without is a fault.

    It used to be the expected case: the scrapers gave none of 2009, 2014 or
    2024 a place, and the ingest dropped all of them without a word.
    """
    snapshot = SiteSnapshot(nodes(), edges())
    european = dict(CANDIDACY, election_type="Parlament Europejski", teryt=None)

    assert snapshot.changes(payload(elections=[european])) == [UNRESOLVED_REGION]


MAZOWIECKIE = {"id": "teryt14", "type": "region", "name": "mazowieckie", "teryt": "14"}

#: A 2019 European run, in district 4, whose seat is Warszawa.
EUROPEAN = dict(
    CANDIDACY,
    election_type="Parlament Europejski",
    election_year="2019",
    teryt="14",
)

#: The same run as the 2019 list's residence column filed it: under the
#: candidate's home powiat, here the city of Warszawa.
EUROPEAN_AT_HOME = dict(
    STORED_CANDIDACY,
    id="edge-european-1",
    position="Parlament Europejski",
    start_date="2019-01-01",
)


def test_a_european_candidacy_filed_under_the_home_powiat_moves():
    """The ingest moves it to the district rather than storing the run twice."""
    snapshot = SiteSnapshot(nodes(MAZOWIECKIE), edges(EUROPEAN_AT_HOME))

    assert snapshot.changes(payload(elections=[EUROPEAN])) == [MOVED_CANDIDACY]


def test_a_european_run_already_in_its_district_moves_nothing():
    """Paweł Tomasz Kurek's 2024 run is stored twice under his home powiat. Once
    one copy is in the district, the other stays where it is, for a reviewer."""
    in_district = dict(EUROPEAN_AT_HOME, id="edge-european-2", target="teryt14")
    snapshot = SiteSnapshot(nodes(MAZOWIECKIE), edges(EUROPEAN_AT_HOME, in_district))

    assert snapshot.changes(payload(elections=[EUROPEAN])) == []


def test_a_misfiled_run_for_another_committee_is_not_moved():
    """A committee that disagrees is somebody else's run, not this one misfiled."""
    elsewhere = dict(EUROPEAN_AT_HOME, committee="KW Inny Komitet")
    snapshot = SiteSnapshot(nodes(MAZOWIECKIE), edges(elsewhere))
    european = dict(EUROPEAN, committee="KW Prawo i Sprawiedliwość")

    assert snapshot.changes(payload(elections=[european])) == [NEW_CANDIDACY]


def test_a_removed_misfiled_run_is_not_moved():
    """A removed edge stays as its reviewer left it, and the district gets the run."""
    removed = dict(EUROPEAN_AT_HOME, deleted=True)
    snapshot = SiteSnapshot(nodes(MAZOWIECKIE), edges(removed))

    assert snapshot.changes(payload(elections=[EUROPEAN])) == [NEW_CANDIDACY]


def test_a_european_row_never_moves_another_office_s_run():
    """A 2019 Sejm run at home is no copy of the European run of that year."""
    sejm_at_home = dict(EUROPEAN_AT_HOME, position="Sejm")
    snapshot = SiteSnapshot(nodes(MAZOWIECKIE), edges(sejm_at_home))

    assert snapshot.changes(payload(elections=[EUROPEAN])) == [NEW_CANDIDACY]


LODZKIE = {"id": "teryt10", "type": "region", "name": "łódzkie", "teryt": "10"}
LODZ = {"id": "teryt1061", "type": "region", "name": "Łódź", "teryt": "1061"}

#: Michał Jerzy Sobczak's 2023 Sejm run as the pipeline places it now: district
#: 9, filed under łódzkie.
SEJM = dict(
    CANDIDACY,
    election_type="Sejm",
    election_year="2023",
    teryt="10",
    committee=(
        "KOALICYJNY KOMITET WYBORCZY TRZECIA DROGA POLSKA 2050 SZYMONA HOŁOWNI"
        " - POLSKIE STRONNICTWO LUDOWE"
    ),
    party_from_committee=True,
)

#: The same run as his June upload filed it: under Łódź, where PKW's list says
#: he lives.
SEJM_AT_HOME = dict(
    STORED_CANDIDACY,
    id="edge-sejm-1",
    target="teryt1061",
    position="Sejm",
    start_date="2023-01-01",
)


def test_a_sejm_run_filed_under_the_home_powiat_moves():
    """Stored beside it instead, as the 09-12 upload did, the run shows twice."""
    snapshot = SiteSnapshot(nodes(LODZKIE, LODZ), edges(SEJM_AT_HOME))

    assert snapshot.changes(payload(elections=[SEJM])) == [MOVED_CANDIDACY]


def test_a_senate_run_filed_under_the_home_powiat_moves():
    at_home = dict(SEJM_AT_HOME, position="Senat")
    snapshot = SiteSnapshot(nodes(LODZKIE, LODZ), edges(at_home))
    senate = dict(SEJM, election_type="Senat")

    assert snapshot.changes(payload(elections=[senate])) == [MOVED_CANDIDACY]


def test_a_2023_run_stored_without_its_office_moves():
    """2023 held only the Sejm's and the Senate's election, so a bare 2023 run
    is the parliamentary one: Hubert Papaj's under Jelenia Góra was."""
    bare = {k: v for k, v in SEJM_AT_HOME.items() if k != "position"}
    snapshot = SiteSnapshot(nodes(LODZKIE, LODZ), edges(bare))

    assert snapshot.changes(payload(elections=[SEJM])) == [MOVED_CANDIDACY]


def test_a_2019_run_stored_without_its_office_is_not_taken_for_the_sejm_s():
    """2019 held the European election as well, so a bare 2019 run could be
    either, and the district gets a copy of its own."""
    bare = {k: v for k, v in SEJM_AT_HOME.items() if k != "position"}
    bare["start_date"] = "2019-01-01"
    snapshot = SiteSnapshot(nodes(LODZKIE, LODZ), edges(bare))
    sejm = dict(SEJM, election_year="2019")

    assert snapshot.changes(payload(elections=[sejm])) == [NEW_CANDIDACY]


def test_a_sejm_run_at_a_home_in_another_wojewodztwo_is_not_moved():
    """Warszawa against a run in łódzkie: two places in one election, which
    could as well be a namesake's, and a reviewer's to look at."""
    at_warszawa = dict(SEJM_AT_HOME, target="teryt1465")
    snapshot = SiteSnapshot(nodes(LODZKIE, LODZ), edges(at_warszawa))

    assert snapshot.changes(payload(elections=[SEJM])) == [NEW_CANDIDACY]


def test_a_sejm_run_already_in_its_district_moves_nothing():
    """The runs stored twice before the ingest moved them are the migration's
    to fold (merge-national-runs-stored-twice.ts), not the next send's."""
    in_district = dict(
        SEJM_AT_HOME, id="edge-sejm-2", target="teryt10", committee=SEJM["committee"]
    )
    snapshot = SiteSnapshot(nodes(LODZKIE, LODZ), edges(SEJM_AT_HOME, in_district))

    assert snapshot.changes(payload(elections=[SEJM])) == []


def test_a_person_with_no_id_column_is_not_indexed():
    """An export row without a document id is not a node anything can point at."""
    snapshot = SiteSnapshot(
        pd.DataFrame.from_records(
            [{"id": "", "type": "person", "name": "Jan Kowalski"}]
        ),
        edges(),
    )

    assert snapshot.changes(payload()) == [NEW_PERSON]


class _FixedPipeline(Pipeline):
    filename = "mock"

    def __init__(self, data):
        super().__init__()
        self.data = pd.DataFrame(data)

    def process(self, ctx: Context) -> pd.DataFrame:
        return self.data

    def read_or_process(self, ctx: Context) -> pd.DataFrame:
        return self.data


EXTRACTED_PEOPLE = [
    {
        "krs_name": "Jan Kowalski",
        "rejestrio_id": ["123"],
        "employment": [
            {
                "employed_krs": "0000123456",
                "employed_role": "Prezes",
                "employed_start": "2020-01-01",
            }
        ],
        "elections": [
            {
                "election_type": "samorządu",
                "party": None,
                "election_year": 2024,
                "teryt_powiat": ["1465"],
            }
        ],
    },
    {
        "krs_name": "Anna Nowak",
        "rejestrio_id": ["456"],
        "employment": [],
        "elections": [],
    },
]


@pytest.fixture
def mock_ctx():
    ctx = MagicMock(spec=Context)
    ctx.refresh_policy = ProcessPolicy.with_default()
    ctx.io = MagicMock()
    return ctx


def _people_payloads(
    only_changed: bool = False,
    on_koryta: bool = False,
    not_on_koryta: bool = False,
) -> PeoplePayloads:
    pipeline = Pipeline.create(PeoplePayloads)
    pipeline.people = _FixedPipeline(EXTRACTED_PEOPLE)  # type: ignore[assignment]
    # The flags come off the process's own argv, which a test does not have.
    pipeline.__dict__["args"] = SimpleNamespace(
        only_changed=only_changed,
        on_koryta=on_koryta,
        not_on_koryta=not_on_koryta,
        koryta_date=None,
    )
    return pipeline


def test_the_pipeline_emits_every_payload_by_default(mock_ctx, monkeypatch):
    monkeypatch.setattr(
        SiteSnapshot, "read", classmethod(lambda cls, ctx, date=None: 1 / 0)
    )

    assert len(_people_payloads(only_changed=False).process(mock_ctx)) == 2


def test_the_pipeline_drops_the_payloads_the_site_already_holds(mock_ctx, monkeypatch):
    """The whole path: an extracted row, the payload built from it, the match.

    Worth running end to end because the two halves agree on field names and
    nothing else - `changes` reads `election_type` after `get_election_type`
    has rewritten it, and a rename on either side would silently keep or drop
    every payload rather than fail.
    """
    snapshot = SiteSnapshot(nodes(), edges(STORED_EMPLOYMENT, STORED_CANDIDACY))
    monkeypatch.setattr(
        SiteSnapshot, "read", classmethod(lambda cls, ctx, date=None: snapshot)
    )

    result = _people_payloads(only_changed=True).process(mock_ctx)

    assert list(result["name"]) == ["Anna Nowak"]


def test_the_pipeline_keeps_only_the_people_the_site_has(mock_ctx, monkeypatch):
    snapshot = SiteSnapshot(nodes(), edges())
    monkeypatch.setattr(
        SiteSnapshot, "read", classmethod(lambda cls, ctx, date=None: snapshot)
    )

    result = _people_payloads(on_koryta=True).process(mock_ctx)

    assert list(result["name"]) == ["Jan Kowalski"]


def test_the_pipeline_keeps_only_the_people_the_site_lacks(mock_ctx, monkeypatch):
    """The same path as `--on-koryta`, read the other way round. End to end
    because the two flags are only each other's complement if they resolve a
    payload to a page by the same fields, and nothing but a run over a real
    payload checks that."""
    snapshot = SiteSnapshot(nodes(), edges())
    monkeypatch.setattr(
        SiteSnapshot, "read", classmethod(lambda cls, ctx, date=None: snapshot)
    )

    result = _people_payloads(not_on_koryta=True).process(mock_ctx)

    assert list(result["name"]) == ["Anna Nowak"]


def test_the_pipeline_compares_a_spell_extract_repeats_once(mock_ctx, monkeypatch):
    """A spell Extract states twice is one row by the time it is compared.

    Robert Marian Soszyński's Polskie LNG board seat, as every plan from
    2026-10-06 to 2026-10-10 carried it: from 2015-08-28, once ending that day
    and once on 2016-03-14. Against the one edge the site should hold, the
    second row read as a spell the site lacks (`NEW_EMPLOYMENT`) and kept the
    payload - and the ingest, which stores a row per row, wrote it a second
    time. `one_row_per_spell` sends it once, so there is nothing to write.
    """
    seat = {
        "employed_krs": "0000123456",
        "employed_role": "Prezes",
        "employed_start": "2020-01-01",
    }
    pipeline = _people_payloads(only_changed=True)
    pipeline.people = _FixedPipeline(  # type: ignore[assignment]
        [
            {
                "krs_name": "Jan Kowalski",
                "rejestrio_id": ["123"],
                "employment": [
                    dict(seat, employed_end="2020-01-01"),
                    dict(seat, employed_end="2024-03-01"),
                ],
                "elections": [],
            }
        ]
    )
    snapshot = SiteSnapshot(
        nodes(), edges(dict(STORED_EMPLOYMENT, end_date="2024-03-01"))
    )
    monkeypatch.setattr(
        SiteSnapshot, "read", classmethod(lambda cls, ctx, date=None: snapshot)
    )

    assert pipeline.process(mock_ctx).empty


def test_a_column_another_document_fills_is_not_a_value_here():
    """Every row of an export carries every column the collection has.

    A person node arrives with a `krsNumber` of NaN because some place node has
    one, and indexing that would put people in the company lookup.
    """
    snapshot = SiteSnapshot(nodes(), edges())

    assert snapshot.companies == {"0000123456": COMPANY_ID}
    assert snapshot.regions == {"1465": "teryt1465"}
    assert list(snapshot.people) == ["https://rejestr.io/osoby/123"]
    assert list(snapshot.people_by_name) == ["Jan Kowalski"]


class TestOneRegisterEntry:
    """Which rejestr.io entry a row that carries several is filed under.

    A row carrying two is two people: `create_people_table` groups namesakes of
    the same age on purpose and cannot tell them from strangers. Nothing here
    undoes that - the point is only that the choice does not *move*, because
    `/api/ingest/person` now identifies a person by their register entry, and an
    entry that changes between runs opens a second page for them.
    """

    def test_the_only_entry_is_the_answer(self):
        assert one_register_entry(["1956879"]) == "1956879"

    def test_the_choice_does_not_depend_on_the_order_it_arrives_in(self):
        """duckdb's `list_distinct` returns a hash order, not the input order,
        so the same set reaches this function differently on different runs."""
        assert one_register_entry(["1956879", "383093"]) == one_register_entry(
            ["383093", "1956879"]
        )

    def test_entries_sort_as_numbers_rather_than_as_text(self):
        assert one_register_entry(["1956879", "383093"]) == "383093"

    def test_a_non_numeric_entry_still_sorts_somewhere_stable(self):
        assert one_register_entry(["abc", "123"]) == "123"
        assert one_register_entry(["abc", "abd"]) == "abc"

    def test_somebody_only_an_odpis_names_has_no_entry(self):
        assert one_register_entry([]) is None

    def test_a_collapsed_row_is_reported_rather_than_dropped(self):
        collapsed_people.clear()
        one_register_entry(["1956879", "383093"])
        one_register_entry(["123"])

        assert dict(collapsed_people) == {"383093, 1956879": 1}
        collapsed_people.clear()


class TestCanonicalName:
    """Which spelling a person whose sources disagree gets called on the site."""

    def test_the_middle_name_is_kept(self):
        assert (
            canonical_name(["Andrzej Marcin Golimont", "Andrzej Golimont"])
            == "Andrzej Marcin Golimont"
        )

    def test_the_most_given_names_win(self):
        assert (
            canonical_name(
                ["Jan Maria Kowalski", "Jan Kowalski", "Jan Maria Józef Kowalski"]
            )
            == "Jan Maria Józef Kowalski"
        )

    def test_a_shouted_short_form_still_gains_its_middle_name(self):
        """Kamil Barczyk's page was made "KAMIL BARCZYK" from these two (report
        ZPDRstUlzvztjywjtym2), and the middle name had to be typed in by hand.
        The capitals are `format_person_name`'s to undo; this keeps the name."""
        assert (
            canonical_name(["KAMIL BARCZYK", "Kamil Sebastian Barczyk"])
            == "Kamil Sebastian Barczyk"
        )

    def test_another_surname_is_not_preferred_for_being_longer(self):
        """A maiden name with a middle name is longer, and is not the name the
        short form picked: nobody's surname changes for a middle name."""
        assert canonical_name(["Anna Kowalska", "Anna Maria Nowak"]) == "Anna Kowalska"

    def test_a_surname_typed_twice_is_not_a_middle_name(self):
        assert canonical_name(["Mirosław Dywan Dywan", "Mirosław Dywan"]) == (
            "Mirosław Dywan"
        )

    def test_the_choice_does_not_depend_on_the_order_it_arrives_in(self):
        """`full_name` is a `list_distinct`, so the order is a hash."""
        assert canonical_name(["Andrzej Golimont", "Andrzej Marcin Golimont"]) == (
            canonical_name(["Andrzej Marcin Golimont", "Andrzej Golimont"])
        )

    def test_the_register_shouting_does_not_win(self):
        """A bare sort would take the capitals, which sort first."""
        assert (
            canonical_name(["GRZEGORZ GWOZDZ", "Grzegorz Gwozdz"]) == "Grzegorz Gwozdz"
        )

    def test_a_single_spelling_is_left_alone(self):
        assert canonical_name(["Teresa Maria Bogiel"]) == "Teresa Maria Bogiel"

    def test_nothing_to_choose_from_is_no_name(self):
        assert canonical_name([]) is None
        assert canonical_name(["", "   "]) is None


class TestHyphenatedSurname:
    """A double surname the register writes with a space takes the hyphen of the
    PKW records and the Wikipedia article matched to the person (Szymon,
    2026-10-11): "Władysław Kosiniak Kamysz" is "Władysław Kosiniak-Kamysz"."""

    def test_pkw_s_hyphen_joins_the_register_s_space(self):
        assert (
            hyphenate_surname("Władysław Kosiniak Kamysz", ["kosiniak-kamysz"])
            == "Władysław Kosiniak-Kamysz"
        )

    def test_the_middle_name_is_kept(self):
        assert (
            canonical_name(
                ["Antoni Ignacy Nowak Rudnik", "Antoni Nowak Rudnik"], ["nowak-rudnik"]
            )
            == "Antoni Ignacy Nowak-Rudnik"
        )

    def test_a_spelling_the_register_hyphenated_still_gains_the_middle_name(self):
        """Without PKW's hyphen the short "Anna Nowak-Rudnik" had no fuller
        form: "Anna Maria Nowak Rudnik" ends in another word."""
        spellings = ["Anna Maria Nowak Rudnik", "Anna Nowak-Rudnik"]

        assert canonical_name(spellings) == "Anna Nowak-Rudnik"
        assert canonical_name(spellings, ["nowak-rudnik"]) == "Anna Maria Nowak-Rudnik"

    @pytest.mark.parametrize(
        ("spellings", "expected"),
        [
            # The record ends only the longer spelling. Hyphenated first, it
            # lost its word count to "Anna Rudnik" and the alphabet chose that,
            # the surname's first half gone.
            (["Anna Zawada Rudnik", "Anna Rudnik"], "Anna Zawada-Rudnik"),
            # Another surname in one spelling: hyphenated first, "Anna
            # Zawada-Rudnik" was the shorter and replaced "Maria".
            (["Anna Maria Rudnik", "Anna Zawada Rudnik"], "Anna Maria Rudnik"),
        ],
    )
    def test_the_hyphen_changes_only_the_separator_of_the_choice(
        self, spellings, expected
    ):
        """The register's spellings choose, not the hyphenated ones, so a
        spelling the record does not end is not a word longer for it."""
        surnames = ["zawada-rudnik"]

        assert canonical_name(spellings, surnames) == expected
        assert canonical_name(spellings, surnames) == hyphenate_surname(
            canonical_name(spellings) or "", surnames
        )

    @pytest.mark.parametrize("surname", ["pakuła - błoch", "pakuła – błoch"])
    def test_a_hyphen_typed_loosely_is_a_hyphen(self, surname):
        assert hyphenate_surname("Iwona Pakuła Błoch", [surname]) == (
            "Iwona Pakuła-Błoch"
        )

    @pytest.mark.parametrize(
        "surnames", [["nowak rudnik", "nowak-rudnik"], ["nowak-rudnik", "nowak rudnik"]]
    )
    def test_a_hyphen_from_any_source_wins_whatever_the_order(self, surnames):
        assert hyphenate_surname("Anna Nowak Rudnik", surnames) == "Anna Nowak-Rudnik"

    def test_only_the_separator_changes(self):
        """The words, their case and their order are the register's - the
        capitals are `format_person_name`'s to undo."""
        assert hyphenate_surname("ANNA NOWAK RUDNIK", ["nowak-rudnik"]) == (
            "ANNA NOWAK-RUDNIK"
        )
        three_parts = hyphenate_surname(
            "Jan Nowak Kowalski Rudnik", ["nowak-kowalski rudnik"]
        )
        assert three_parts == "Jan Nowak-Kowalski Rudnik"

    @pytest.mark.parametrize(
        ("name", "surnames"),
        [
            # A surname no source hyphenates.
            ("Piotr van der Coghen", ["van der coghen"]),
            ("Anna Nowak Rudnik", ["nowak rudnik", None, float("nan")]),
            # Other words than the name ends in.
            ("Anna Nowak Rudnik", ["nowak-rudnicka"]),
            ("Anna Rudnik", ["nowak-rudnik"]),
            ("Anna Nowak Rudnik Kowalska", ["nowak-rudnik"]),
            # Nothing left for a first name.
            ("Nowak Rudnik", ["nowak-rudnik"]),
            # Written with the hyphen already.
            ("Anna Nowak-Rudnik", ["nowak-rudnik"]),
            ("Anna Nowak Rudnik", []),
        ],
    )
    def test_nothing_else_is_joined(self, name, surnames):
        assert hyphenate_surname(name, surnames) == name

    def test_the_payload_takes_the_hyphen_of_pkw_or_wikipedia(self):
        """`people_merged` carries the matched records' surnames as
        `pkw_last_names` and `wiki_last_name`."""

        def name_of(**fields) -> str:
            row = pd.Series(
                {
                    "full_name": ["Władysław Marcin Kosiniak Kamysz"],
                    "rejestrio_id": ["1"],
                    "employment": [],
                    "elections": [],
                    **fields,
                }
            )
            pipeline = Pipeline.create(PeoplePayloads)
            return pipeline.map_person_payload(ctx=None, row=row).name  # type: ignore[arg-type]

        assert name_of() == "Władysław Marcin Kosiniak Kamysz"
        assert name_of(pkw_last_names=["kosiniak-kamysz"]) == (
            "Władysław Marcin Kosiniak-Kamysz"
        )
        assert name_of(pkw_last_names=[], wiki_last_name="kosiniak-kamysz") == (
            "Władysław Marcin Kosiniak-Kamysz"
        )


#: Michał Jerzy Sobczak's 2024 sejmik run as the payload places it: łódzkie.
SEJMIK = dict(
    CANDIDACY,
    election_type="Sejmik",
    election_year="2024",
    teryt="10",
    committee="KKW TRZECIA DROGA PSL-PL2050 SZYMONA HOŁOWNI",
    party_from_committee=True,
)

#: The same run as his June upload stored it: „Samorząd”, under Łódź.
SEJMIK_AT_HOME = dict(
    STORED_CANDIDACY,
    id="edge-sejmik-1",
    target="teryt1061",
    position="Samorząd",
    start_date="2024-01-01",
)


def test_a_sejmik_run_stored_at_home_moves_when_it_is_the_year_s_only_local_run():
    """Nothing else local that year, so the „Samorząd” copy at home can only be
    the sejmik run."""
    snapshot = SiteSnapshot(nodes(LODZKIE, LODZ), edges(SEJMIK_AT_HOME))

    assert snapshot.changes(payload(elections=[SEJMIK])) == [MOVED_CANDIDACY]


def test_a_samorzad_copy_beside_another_local_run_of_the_year_stays():
    """With a council run in Łódź that year as well, the „Samorząd” copy there
    could be either run; the council row names it, and the sejmik gets its own."""
    snapshot = SiteSnapshot(nodes(LODZKIE, LODZ), edges(SEJMIK_AT_HOME))
    council = dict(SEJMIK, election_type="Rada miasta", teryt="1061")

    assert snapshot.changes(payload(elections=[SEJMIK, council])) == [
        NEW_CANDIDACY,
        ENRICHED_CANDIDACY,
    ]


def test_a_bare_2024_copy_is_not_taken_for_the_sejmik_s():
    """2024 held the European election as well, so a copy with no office could
    be that run."""
    bare = {k: v for k, v in SEJMIK_AT_HOME.items() if k != "position"}
    snapshot = SiteSnapshot(nodes(LODZKIE, LODZ), edges(bare))

    assert snapshot.changes(payload(elections=[SEJMIK])) == [NEW_CANDIDACY]


def test_a_bare_2018_copy_is_the_sejmik_run_of_a_year_with_one_election():
    bare = {k: v for k, v in SEJMIK_AT_HOME.items() if k != "position"}
    bare["start_date"] = "2018-01-01"
    snapshot = SiteSnapshot(nodes(LODZKIE, LODZ), edges(bare))

    assert snapshot.changes(
        payload(elections=[dict(SEJMIK, election_year="2018")])
    ) == [MOVED_CANDIDACY]


def test_a_sejmik_run_already_under_its_wojewodztwo_moves_nothing():
    """The 09-12 upload's „Samorząd” copy under łódzkie is the sejmik's: the
    row names it there, and the copy at home is the migration's to fold."""
    in_place = dict(SEJMIK_AT_HOME, id="edge-sejmik-2", target="teryt10")
    snapshot = SiteSnapshot(nodes(LODZKIE, LODZ), edges(SEJMIK_AT_HOME, in_place))

    assert snapshot.changes(payload(elections=[SEJMIK])) == [ENRICHED_CANDIDACY]
