"""What `--only-changed` keeps for a company, against a snapshot of the site.

The companion to `test_payloads_only_changed.py`, which does the same for
people. Every case here is a decision
`frontend/server/api/ingest/company.post.ts` makes for itself once the payload
reaches it, and the ones that *keep* a payload matter more: a payload dropped
by mistake is a fact that never reaches the site, with nothing to notice it by.
"""

from types import SimpleNamespace
from unittest.mock import MagicMock

import pandas as pd
import pytest

from analysis.payloads import CompaniesPayloads
from analysis.payloads.site import (
    COMPANY_FIELDS,
    COMPANY_UNAPPROVED,
    NEW_COMPANY,
    NEW_FORMER_OWNER,
    NEW_FOUNDER,
    NEW_OWNER,
    NEW_SEAT,
    OWNER_BACK,
    OWNER_BODY_NODES,
    OWNER_STAKE,
    SKARB_PANSTWA_NODE_ID,
    SMALL_STAKE,
    SiteSnapshot,
)
from scrapers.stores import Context, Pipeline, ProcessPolicy

COMPANY_ID = "place-1"
OWNER_ID = "place-2"
KRS = "0000076705"
OWNER_KRS = "0000123456"


def company_node(**overrides):
    """The node a previous run of the same payload left behind."""
    node = {
        "id": COMPANY_ID,
        "type": "place",
        "name": "PKP Szybka Kolej Miejska w Trojmiescie (Gdynia)",
        "krsNumber": KRS,
        "activity": ["49.12.Z", "49.31.Z"],
        "categories": ["koleje"],
        "isPublic": True,
        "supervisoryBody": "rada_nadzorcza",
        "revision_id": "rev-1",
    }
    node.update(overrides)
    return node


def nodes(*extra, company=None):
    return pd.DataFrame.from_records(
        [
            company_node(**(company or {})),
            {
                "id": OWNER_ID,
                "type": "place",
                "name": "Wlasciciel S.A.",
                "krsNumber": OWNER_KRS,
                "revision_id": "rev-2",
            },
            {"id": "teryt2262", "type": "region", "name": "Gdynia", "teryt": "2262"},
            {"id": "teryt2263", "type": "region", "name": "Sopot", "teryt": "2263"},
            *extra,
        ]
    )


def edges(*rows):
    return pd.DataFrame.from_records(list(rows)) if rows else pd.DataFrame()


def payload(**overrides):
    """The payload `CompaniesPayloads` emits for that same company."""
    base = {
        "krs": KRS,
        "name": "PKP Szybka Kolej Miejska w Trojmiescie (Gdynia)",
        "activity": ["49.12.Z", "49.31.Z"],
        "categories": ["koleje"],
        "supervisory_body": "rada_nadzorcza",
        "is_public": True,
        "owners": [],
        "owner_teryts": [],
        "owner_skarb_panstwa": False,
        "founders": [],
        "founder_teryts": [],
        "founder_skarb_panstwa": False,
    }
    base.update(overrides)
    return base


def changes(payload_dict, *, node_rows=None, edge_rows=()):
    snapshot = SiteSnapshot(
        node_rows if node_rows is not None else nodes(), edges(*edge_rows)
    )
    return snapshot.company_changes(payload_dict)


class TestTheNode:
    def test_a_payload_that_restates_the_node_writes_nothing(self):
        assert changes(payload()) == []

    def test_a_company_the_site_does_not_have_is_new(self):
        assert changes(payload(krs="0000999999")) == [NEW_COMPANY]

    def test_a_new_name_is_a_change(self):
        assert changes(payload(name="PKP SKM")) == [COMPANY_FIELDS]

    def test_a_name_a_person_gave_is_not_overwritten(self):
        # `nameSource: "manual"` makes the ingest keep the stored name, so the
        # register's capitals and the town are not a change.
        assert (
            changes(
                payload(name="STAWY MILICKIE (Ruda Sułowska)"),
                node_rows=nodes(
                    company={"name": "Stawy Milickie", "nameSource": "manual"}
                ),
            )
            == []
        )

    def test_a_payload_without_an_ownership_answer_leaves_the_flag_alone(self):
        # `CompaniesPayloads` leaves `is_public` out where no odpis says who
        # owns the company, and the ingest then keeps what it holds.
        without = {k: v for k, v in payload().items() if k != "is_public"}
        assert changes(without) == []
        assert changes(without, node_rows=nodes(company={"isPublic": False})) == []

    def test_a_new_category_is_a_change(self):
        assert changes(payload(categories=["koleje", "szpitale"])) == [COMPANY_FIELDS]

    def test_an_emptied_category_set_is_a_change(self):
        # An empty list is a real answer - "in no sector we track" - and has to
        # reach the node, or a company could never lose a category.
        assert changes(payload(categories=[])) == [COMPANY_FIELDS]

    def test_a_category_a_person_set_is_not_overwritten(self):
        # `categoriesSource: "manual"` makes the ingest skip the field, so
        # disagreeing with it is not a change.
        assert (
            changes(
                payload(categories=["szpitale"]),
                node_rows=nodes(company={"categoriesSource": "manual"}),
            )
            == []
        )

    def test_a_status_reaches_a_page_whose_sectors_a_person_set(self):
        # The ingest lays the payload's owner and status over a person's
        # sectors (`withRegisterFactsFrom`), so a new one is a change there too.
        manual = nodes(company={"categoriesSource": "manual"})
        assert changes(
            payload(categories=["szpitale", "w-likwidacji"]), node_rows=manual
        ) == [COMPANY_FIELDS]
        assert changes(payload(categories=["szpitale"]), node_rows=manual) == []
        gone = nodes(
            company={
                "categoriesSource": "manual",
                "categories": ["koleje", "w-likwidacji"],
            }
        )
        assert changes(payload(categories=["koleje"]), node_rows=gone) == [
            COMPANY_FIELDS
        ]

    def test_an_ownership_answer_a_person_gave_is_not_overwritten(self):
        assert (
            changes(
                payload(is_public=False),
                node_rows=nodes(company={"isPublicSource": "manual"}),
            )
            == []
        )

    def test_a_payload_with_no_codes_does_not_clear_the_stored_ones(self):
        # An empty `activity` is a payload that found none, not one asserting
        # there are none, and the ingest leaves the stored list alone.
        assert changes(payload(activity=[])) == []

    def test_clearing_the_supervisory_body_is_a_change(self):
        # "" is a deletion rather than a value - see the ingest.
        assert changes(payload(supervisory_body="")) == [COMPANY_FIELDS]

    def test_clearing_a_supervisory_body_that_is_not_there_is_not(self):
        assert (
            changes(
                payload(supervisory_body=""),
                node_rows=nodes(company={"supervisoryBody": None}),
            )
            == []
        )

    def test_an_answer_on_pay_the_node_lacks_is_a_change(self):
        # Absent is "nobody said", which `false` is not.
        assert changes(payload(paid_seats="unpaid", paid_seats_reason="Statut")) == [
            COMPANY_FIELDS
        ]

    def test_the_same_answer_on_pay_is_not(self):
        stored = {"paidSeats": False, "paidSeatsReason": "Statut"}
        assert (
            changes(
                payload(paid_seats="unpaid", paid_seats_reason="Statut"),
                node_rows=nodes(company=stored),
            )
            == []
        )

    def test_a_new_reason_for_the_same_answer_is_a_change(self):
        stored = {"paidSeats": False, "paidSeatsReason": "Statut"}
        assert changes(
            payload(paid_seats="unpaid", paid_seats_reason="Statut, par. 21"),
            node_rows=nodes(company=stored),
        ) == [COMPANY_FIELDS]

    def test_withdrawing_an_answer_on_pay_is_a_change_only_where_one_is(self):
        stored = {"paidSeats": False, "paidSeatsReason": "Statut"}
        assert changes(
            payload(paid_seats="", paid_seats_reason=""),
            node_rows=nodes(company=stored),
        ) == [COMPANY_FIELDS]
        assert changes(payload(paid_seats="", paid_seats_reason="")) == []

    def test_an_answer_on_pay_a_person_gave_is_not_overwritten(self):
        stored = {
            "paidSeats": True,
            "paidSeatsReason": "Uchwała zjazdu",
            "paidSeatsSource": "manual",
        }
        assert (
            changes(
                payload(paid_seats="unpaid", paid_seats_reason="Statut"),
                node_rows=nodes(company=stored),
            )
            == []
        )

    def test_a_register_field_the_payload_omits_leaves_the_node_alone(self):
        # A payload from a pipeline that predates `legal_form` must not clear it.
        assert (
            changes(payload(), node_rows=nodes(company={"legalForm": "SPOLKA AKCYJNA"}))
            == []
        )

    def test_a_wikipedia_link_the_node_lacks_is_a_change(self):
        link = "https://pl.wikipedia.org/wiki/PKP_Szybka_Kolej_Miejska_w_Trójmieście"
        assert changes(payload(wikipedia=link)) == [COMPANY_FIELDS]
        assert (
            changes(
                payload(wikipedia=link), node_rows=nodes(company={"wikipedia": link})
            )
            == []
        )

    @pytest.mark.parametrize(
        "stored", ["https://pl.wikipedia.org/wiki/SKM_Trójmiasto", ""]
    )
    def test_a_wikipedia_link_a_person_set_or_took_off_is_not_replaced(self, stored):
        sent = payload(wikipedia="https://pl.wikipedia.org/wiki/SKM_(inna)")
        by_hand = nodes(company={"wikipedia": stored, "wikipediaSource": "manual"})
        assert changes(sent, node_rows=by_hand) == []

    def test_a_payload_with_no_article_leaves_a_stored_link_alone(self):
        # A reader can link an article the pipelines never matched.
        link = "https://pl.wikipedia.org/wiki/SKM_Trójmiasto"
        assert changes(payload(), node_rows=nodes(company={"wikipedia": link})) == []

    def test_a_node_with_no_approved_revision_is_always_written(self):
        # Approving is what points the node at a revision, so a live one with
        # nothing to point at is written whatever it says.
        live = nodes(company={"revision_id": None, "published": True})
        assert changes(payload(), node_rows=live) == [COMPANY_UNAPPROVED]


def snapshot_of(node_rows=None) -> SiteSnapshot:
    return SiteSnapshot(node_rows if node_rows is not None else nodes(), edges())


class TestARenameAndAPublicFlag:
    """The two changes the night's company import judges on their own
    (`jobs.company_import`): a rename, and a public company made private."""

    def test_a_new_name_is_a_rename_from_the_sites_to_the_registers(self):
        stored = company_node()["name"]

        assert snapshot_of().company_rename(payload(name="PKP SKM")) == (
            stored,
            "PKP SKM",
        )

    @pytest.mark.parametrize(
        "company",
        [
            {},  # the same name
            {"name": "Stawy Milickie", "nameSource": "manual"},
            {"name": None},  # nothing to replace: a name is filled in
        ],
    )
    def test_no_rename_where_the_ingest_writes_none_or_replaces_nothing(self, company):
        site = snapshot_of(nodes(company=company))

        assert site.company_rename(payload()) is None

    def test_no_rename_of_a_company_the_site_has_no_page_for(self):
        assert snapshot_of().company_rename(payload(krs="0000999999")) is None

    def test_the_flag_turns_where_the_payload_and_the_page_disagree(self):
        public = snapshot_of()
        private = snapshot_of(nodes(company={"isPublic": False}))

        assert public.company_is_public_change(payload(is_public=False)) is False
        assert private.company_is_public_change(payload(is_public=True)) is True

    @pytest.mark.parametrize(
        "company, sent",
        [
            ({}, True),
            ({"isPublic": False}, False),
            # A stored false is no field at all, and says private as well.
            ({"isPublic": None}, False),
            ({"isPublicSource": "manual"}, False),
            ({}, None),  # no odpis said who owns it: the flag is left alone
        ],
    )
    def test_the_flag_stays_where_the_ingest_would_leave_it(self, company, sent):
        site = snapshot_of(nodes(company=company))
        sending = payload(is_public=sent)
        if sent is None:
            del sending["is_public"]

        assert site.company_is_public_change(sending) is None


class TestTheOwners:
    def test_an_owner_the_site_has_no_edge_for_is_a_change(self):
        assert changes(payload(owners=[OWNER_KRS])) == [NEW_OWNER]

    def test_an_owner_already_linked_is_not(self):
        stored = {
            "id": "edge-1",
            "type": "owns",
            "source": OWNER_ID,
            "target": COMPANY_ID,
        }
        assert changes(payload(owners=[OWNER_KRS]), edge_rows=[stored]) == []

    def test_an_owner_the_site_does_not_track_is_skipped(self):
        # The register names 238 shareholders koryta.pl has no node for. The
        # ingest warns and moves on rather than minting one.
        assert changes(payload(owners=["0000999999"])) == []

    def test_one_owner_named_twice_is_one_edge(self):
        assert changes(payload(owners=[OWNER_KRS, OWNER_KRS])) == [NEW_OWNER]

    def test_a_jst_owner_is_resolved_through_its_teryt(self):
        assert changes(payload(owner_teryts=["2262"])) == [NEW_OWNER]

    def test_a_jst_owner_with_no_region_node_is_skipped(self):
        assert changes(payload(owner_teryts=["9999"])) == []

    def test_the_treasury_is_linked_by_node_id(self):
        treasury = {"id": SKARB_PANSTWA_NODE_ID, "type": "place", "name": "Skarb"}
        assert changes(
            payload(owner_skarb_panstwa=True), node_rows=nodes(treasury)
        ) == [NEW_OWNER]

    def test_the_treasury_is_skipped_where_the_site_has_no_such_node(self):
        # A local stack seeded by `seed-emulator.ts` has none, and the ingest
        # checks before pointing an edge at it.
        assert changes(payload(owner_skarb_panstwa=True)) == []

    def test_kowr_is_linked_by_node_id(self):
        kowr = {"id": OWNER_BODY_NODES["KOWR"], "type": "place", "name": "KOWR"}
        sent = payload(owner_bodies=["KOWR"])
        assert changes(sent, node_rows=nodes(kowr)) == [NEW_OWNER]
        assert changes(sent) == []


def owns(**fields):
    return {
        "id": "edge-1",
        "type": "owns",
        "source": OWNER_ID,
        "target": COMPANY_ID,
        **fields,
    }


class TestTheStakes:
    @pytest.mark.parametrize(
        ("stored", "sent", "expected"),
        [
            # Nothing said of a stake, there or here.
            (None, None, []),
            (12.5, 12.5, []),
            # A payload that does not know it keeps the stored one.
            (12.5, None, []),
            # Known now: 10% and less moves the owner to „Udział”.
            (None, 12.5, [OWNER_STAKE]),
            (None, 10.0, [SMALL_STAKE]),
            # Another figure, on the same side of the line and across it.
            (12.5, 40.0, [OWNER_STAKE]),
            (1.0, 2.0, [OWNER_STAKE]),
            (12.5, 9.99, [SMALL_STAKE]),
            (9.99, 12.5, [SMALL_STAKE]),
        ],
    )
    def test_a_stake_the_site_stores_otherwise_is_a_change(
        self, stored, sent, expected
    ):
        edge = owns() if stored is None else owns(share=stored)
        stakes = {} if sent is None else {"owner_shares": {OWNER_KRS: sent}}
        assert (
            changes(payload(owners=[OWNER_KRS], **stakes), edge_rows=[edge]) == expected
        )

    def test_a_new_owner_with_a_stake_is_one_change(self):
        assert changes(payload(owners=[OWNER_KRS], owner_shares={OWNER_KRS: 5.0})) == [
            NEW_OWNER
        ]

    def test_an_owner_a_person_removed_stays_removed(self):
        assert (
            changes(
                payload(owners=[OWNER_KRS], owner_shares={OWNER_KRS: 5.0}),
                edge_rows=[owns(deleted=True)],
            )
            == []
        )

    def test_a_stake_goes_by_the_owner_s_teryt_or_name_too(self):
        treasury = {"id": SKARB_PANSTWA_NODE_ID, "type": "place", "name": "Skarb"}
        stored = [
            owns(id="edge-1", source="teryt2262", share=40.0),
            owns(id="edge-2", source=SKARB_PANSTWA_NODE_ID, share=60.0),
        ]
        sent = payload(
            owner_teryts=["2262"],
            owner_skarb_panstwa=True,
            owner_shares={"2262": 9.0, "SKARB PANSTWA": 91.0},
        )
        assert changes(sent, node_rows=nodes(treasury), edge_rows=stored) == [
            OWNER_STAKE,
            SMALL_STAKE,
        ]

    def test_a_gmina_s_stake_does_not_go_onto_the_powiat_drawn_for_it(self):
        """Gmina 2262011 has no page, so the owner is drawn on Gdynia's 2262."""
        sent = payload(owner_teryts=["2262011"], owner_shares={"2262011": 9.0})
        drawn = owns(source="teryt2262")
        assert changes(sent) == [NEW_OWNER]
        assert changes(sent, edge_rows=[drawn]) == []

    def test_a_powiat_beside_its_gmina_gets_its_own_stake(self):
        sent = payload(
            owner_teryts=["2262011", "2262"],
            owner_shares={"2262011": 9.0, "2262": 40.0},
        )
        drawn = owns(source="teryt2262")
        assert changes(sent, edge_rows=[drawn]) == [OWNER_STAKE]


class TestTheFormerOwners:
    def test_a_former_owner_the_site_has_no_edge_for_is_a_change(self):
        gone = [
            {"krs": OWNER_KRS, "until": "2023-06-01"},
            {"teryt": "2262", "until": "2014-03-07"},
        ]
        assert changes(payload(former_owners=gone)) == [NEW_FORMER_OWNER] * 2

    @pytest.mark.parametrize("stored", [{}, {"end_date": "2022-10-19"}])
    def test_an_owner_the_site_shows_is_not_ended_by_the_register(self, stored):
        """Gmina Barwice kept 4.5% of a company the register stopped naming it
        at, so nobody's relation is ended for them."""
        gone = [{"krs": OWNER_KRS, "until": "2023-06-01"}]
        assert changes(payload(former_owners=gone), edge_rows=[owns(**stored)]) == []

    def test_one_the_site_does_not_track_is_skipped(self):
        gone = [{"krs": "0000999999", "until": "2023-06-01"}]
        assert changes(payload(former_owners=gone)) == []

    def test_a_gmina_without_a_page_is_not_drawn_on_its_powiat(self):
        gone = [{"teryt": "2262011", "until": "2007-10-10"}]
        assert changes(payload(former_owners=gone)) == []

    @pytest.mark.parametrize("stakes", [{}, {OWNER_KRS: 40.0}])
    def test_an_owner_listed_again_loses_its_end(self, stakes):
        sent = payload(owners=[OWNER_KRS], owner_shares=stakes)
        ended = owns(end_date="2015-10-08")
        assert changes(sent, edge_rows=[ended]) == [OWNER_BACK]
        assert changes(sent, edge_rows=[ended | {"deleted": True}]) == []

    def test_a_gmina_s_ownership_takes_no_end_off_its_powiat(self):
        sent = payload(owner_teryts=["2262011"])
        ended = owns(source="teryt2262", end_date="2015-10-08")
        assert changes(sent, edge_rows=[ended]) == []


class TestTheFounders:
    """A founder is drawn as an `owns` edge marked `founder`, on the owners'
    terms: looked up the same way, skipped the same way."""

    def test_a_founder_the_site_has_no_edge_for_is_a_change(self):
        assert changes(payload(founders=[OWNER_KRS])) == [NEW_FOUNDER]

    def test_a_founder_already_linked_is_not(self):
        stored = {
            "id": "edge-1",
            "type": "owns",
            "source": OWNER_ID,
            "target": COMPANY_ID,
            "founder": True,
        }
        assert changes(payload(founders=[OWNER_KRS]), edge_rows=[stored]) == []

    def test_any_owns_edge_between_the_two_carries_it(self):
        # The ingest finds the pair's `owns` edge and writes nothing beside it,
        # so a founder already linked as an owner is no change either.
        stored = {
            "id": "edge-1",
            "type": "owns",
            "source": OWNER_ID,
            "target": COMPANY_ID,
        }
        assert changes(payload(founders=[OWNER_KRS]), edge_rows=[stored]) == []

    def test_a_gmina_founder_is_resolved_through_its_teryt(self):
        assert changes(payload(founder_teryts=["2262"])) == [NEW_FOUNDER]

    def test_the_treasury_as_founder_is_linked_by_node_id(self):
        treasury = {"id": SKARB_PANSTWA_NODE_ID, "type": "place", "name": "Skarb"}
        assert changes(
            payload(founder_skarb_panstwa=True), node_rows=nodes(treasury)
        ) == [NEW_FOUNDER]

    def test_a_founder_the_site_does_not_track_is_skipped(self):
        assert changes(payload(founders=["0000999999"])) == []


class TestTheSeat:
    def test_an_unrecorded_seat_is_a_change(self):
        assert changes(payload(teryt_code="2262")) == [NEW_SEAT]

    def test_a_recorded_seat_is_not(self):
        stored = {
            "id": "edge-1",
            "type": "seat",
            "source": "teryt2262",
            "target": COMPANY_ID,
        }
        assert changes(payload(teryt_code="2262"), edge_rows=[stored]) == []

    def test_a_seat_still_stored_as_an_owns_edge_counts(self):
        # Until `split-seat-edges.ts` retypes them, a seat written before the
        # `owns`/`seat` split is an `owns` edge, and the ingest declines to
        # write a `seat` beside it.
        stored = {
            "id": "edge-1",
            "type": "owns",
            "source": "teryt2262",
            "target": COMPANY_ID,
        }
        assert changes(payload(teryt_code="2262"), edge_rows=[stored]) == []

    def test_a_seat_stored_in_another_region_is_left_alone(self):
        # 13 companies disagree with the register about where they sit. The
        # ingest reports it and writes nothing, so neither is this a change.
        stored = {
            "id": "edge-1",
            "type": "seat",
            "source": "teryt2263",
            "target": COMPANY_ID,
        }
        assert changes(payload(teryt_code="2262"), edge_rows=[stored]) == []

    def test_a_seat_an_admin_removed_is_not_a_competing_claim(self):
        stored = {
            "id": "edge-1",
            "type": "seat",
            "source": "teryt2263",
            "target": COMPANY_ID,
            "deleted": True,
        }
        assert changes(payload(teryt_code="2262"), edge_rows=[stored]) == [NEW_SEAT]

    def test_a_seat_code_finer_than_a_powiat_falls_back_to_one(self):
        # `get_teryt` returns a gmina's six digits without its kind, which match
        # no region node - the site records a seat at powiat level.
        assert changes(payload(teryt_code="226201")) == [NEW_SEAT]

    def test_a_seat_the_ingest_cannot_place_writes_nothing(self):
        assert changes(payload(teryt_code="9999")) == []


class TestARetiredPage:
    """`lookupCompanyByKrs`: the ingest steps over a removed or merged-away page
    holding the number, and so does the planner."""

    def frame(self, *rows):
        return pd.DataFrame.from_records(list(rows))

    def test_a_removed_page_sorting_first_is_not_the_one_compared(self):
        removed = company_node(
            id="place-0", name="Duplikat", deleted=True, revision_id=None
        )
        assert changes(payload(), node_rows=self.frame(removed, company_node())) == []

    def test_a_merged_away_page_answers_with_the_page_it_was_merged_into(self):
        tombstone = company_node(
            id="place-0", deleted=True, merged_into=COMPANY_ID, revision_id=None
        )
        snapshot = SiteSnapshot(self.frame(tombstone, company_node()), edges())

        assert snapshot.companies[KRS] == COMPANY_ID
        assert snapshot.company_changes(payload()) == []

    def test_a_survivor_without_the_number_is_given_it(self):
        tombstone = company_node(
            id="place-0", deleted=True, merged_into=COMPANY_ID, revision_id=None
        )
        survivor = company_node()
        del survivor["krsNumber"]
        snapshot = SiteSnapshot(self.frame(tombstone, survivor), edges())

        assert snapshot.companies[KRS] == COMPANY_ID
        assert snapshot.company_changes(payload()) == [COMPANY_FIELDS]

    def test_a_number_only_a_removed_page_holds_stays_with_that_page(self):
        removed = company_node(deleted=True)
        snapshot = SiteSnapshot(self.frame(removed), edges())

        assert snapshot.companies[KRS] == COMPANY_ID
        assert snapshot.company_changes(payload()) == []


class _FixedPipeline(Pipeline):
    filename = "mock"

    def __init__(self, data):
        super().__init__()
        self.data = pd.DataFrame(data)

    def should_refresh_with_logic(self, ctx: Context) -> bool:
        return False

    def process(self, ctx: Context) -> pd.DataFrame:
        return self.data

    def read_or_process(self, ctx: Context) -> pd.DataFrame:
        self._cached_result = self.data
        return self.data


ENRICHED_COMPANIES = [
    {
        "krs": KRS,
        "name": "PKP Szybka Kolej Miejska w Trojmiescie",
        "city": "Gdynia",
        "activity": ["49.12.Z", "49.31.Z"],
        "is_public": True,
    },
    {
        "krs": OWNER_KRS,
        "name": "Wlasciciel",
        "city": "Gdynia",
        "activity": ["49.12.Z"],
        "is_public": True,
    },
]


@pytest.fixture
def mock_ctx():
    ctx = MagicMock(spec=Context)
    ctx.refresh_policy = ProcessPolicy.with_default()
    ctx.io = MagicMock()
    return ctx


def _companies_payloads(only_changed: bool, monkeypatch) -> CompaniesPayloads:
    pipeline = Pipeline.create(CompaniesPayloads)
    pipeline.companies = _FixedPipeline(ENRICHED_COMPANIES)  # type: ignore[assignment]
    monkeypatch.setattr(
        "analysis.payloads.company.KorytaCompanies",
        lambda *args, **kwargs: _FixedPipeline([{"krs": KRS}, {"krs": OWNER_KRS}]),
    )
    # The flags come off the process's own argv, which a test does not have.
    pipeline.__dict__["args"] = SimpleNamespace(
        only_changed=only_changed, koryta_date=None, public_without_page=False
    )
    return pipeline


def test_the_pipeline_emits_every_payload_by_default(mock_ctx, monkeypatch):
    monkeypatch.setattr(
        SiteSnapshot, "read", classmethod(lambda cls, ctx, date=None: 1 / 0)
    )

    result = _companies_payloads(False, monkeypatch).process(mock_ctx)

    assert set(result["krs"]) == {KRS, OWNER_KRS}


def test_the_pipeline_drops_the_companies_the_site_already_matches(
    mock_ctx, monkeypatch
):
    """The whole path, because the two halves agree on field names and nothing
    else: `company_changes` reads `is_public` and `teryt_code` as the payload
    spells them, and a rename on either side would silently keep or drop every
    company rather than fail."""
    site = nodes(
        company={
            "name": "PKP Szybka Kolej Miejska w Trojmiescie (Gdynia)",
            "categories": ["koleje"],
            "supervisoryBody": None,
        }
    )
    snapshot = SiteSnapshot(site, edges())
    monkeypatch.setattr(
        SiteSnapshot, "read", classmethod(lambda cls, ctx, date=None: snapshot)
    )

    result = _companies_payloads(True, monkeypatch).process(mock_ctx)

    # The owner's node says nothing the payload says, so it is kept; the
    # company the site already matches is dropped.
    assert list(result["krs"]) == [OWNER_KRS]


def test_a_struck_off_company_is_not_turned_private(mock_ctx, monkeypatch):
    """MAZOWIECKI REGIONALNY FUNDUSZ POŻYCZKOWY, the case this was found by.

    Public on the site since August, and struck off since, so api-krs answers
    204 and the merge knows the company from rejestr.io alone: no odpis, no
    owner, `is_public` false by default. The payload used to send that false,
    which the ingest would have written over the site's true. It now says
    nothing about ownership, so here there is nothing to upload at all."""
    struck_off = {
        **ENRICHED_COMPANIES[0],
        "is_public": False,
        "sources": [{"source": "rejestr-io", "source_krs": "rejestr.io"}],
    }
    pipeline = _companies_payloads(True, monkeypatch)
    pipeline.companies = _FixedPipeline([struck_off])  # type: ignore[assignment]
    site = nodes(company={"supervisoryBody": None, "isPublic": True})
    snapshot = SiteSnapshot(site, edges())
    monkeypatch.setattr(
        SiteSnapshot, "read", classmethod(lambda cls, ctx, date=None: snapshot)
    )

    result = pipeline.process(mock_ctx)

    assert list(result["krs"]) == []
