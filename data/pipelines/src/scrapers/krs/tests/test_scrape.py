import json
from datetime import date

import pandas as pd
import pytest

from entities.company import KRS
from entities.person import RejestrIOKey
from scrapers.krs import scrape
from scrapers.krs.list import WITHOUT_PESEL
from scrapers.krs.scrape import (
    ORG_CONNECTION_METHODS,
    REASON_INTERESTING_PERSON,
    REASON_MISSING_NAME,
    REASON_OWNED,
    REASON_PERSON_FEED,
    REASON_PUBLIC_OWNER,
    REASON_PUBLISHED_EARLIER,
    REASON_PUBLISHED_PERSON,
    REASON_REFRESH,
    REASON_UNRECORDED,
    KRSScraped,
    QueryType,
    RejestrIOQuery,
    ScrapeRejestrIO,
    compute_refresh_cutoff_date,
    cost_breakdown,
    filter_paid_by_people_changes,
    leave_to_the_odpis,
    linked_entry,
    misnamed_links,
    names_by_entry,
    published_since,
    save_org_connections,
    told_by_the_odpis,
)


def test_krs_scraped_parse_api_krs():
    url1 = "gs://koryta-pl-crawled/hostname=api-krs.ms.gov.pl/api/krs/OdpisAktualny/0000952604/date=2026-02-13"
    result1 = KRSScraped.parse(url1)
    assert result1 is not None
    assert result1.krs == "0000952604"
    assert result1.date == "2026-02-13"
    assert result1.method == QueryType.API_KRS_ODPIS_AKTUALNY_P

    url2 = "gs://koryta-pl-crawled/hostname=api-krs.ms.gov.pl/date=2025-10-26/api/krs/OdpisAktualny/0000024375"
    result2 = KRSScraped.parse(url2)
    assert result2 is not None
    assert result2.krs == "0000024375"
    assert result2.date == "2025-10-26"
    assert result2.method == QueryType.API_KRS_ODPIS_AKTUALNY_P


def test_cutoff_from_saturday_skip_2():
    """Saturday: skip Fri + Thu → Thursday."""
    assert compute_refresh_cutoff_date(date(2026, 7, 18), 2) == "2026-07-16"


def test_cutoff_from_sunday_skip_2():
    """Sunday: skip Fri + Thu → Thursday."""
    assert compute_refresh_cutoff_date(date(2026, 7, 19), 2) == "2026-07-16"


def test_cutoff_from_wednesday_skip_2():
    """Wednesday: skip Tue + Mon → Monday."""
    assert compute_refresh_cutoff_date(date(2026, 7, 15), 2) == "2026-07-13"


def test_cutoff_from_monday_skip_2():
    """Monday: skip Fri + Thu (jumps over weekend) → Thursday."""
    assert compute_refresh_cutoff_date(date(2026, 7, 13), 2) == "2026-07-09"


def test_cutoff_from_tuesday_skip_1():
    """Tuesday: skip Mon → Monday."""
    assert compute_refresh_cutoff_date(date(2026, 7, 14), 1) == "2026-07-13"


def test_cutoff_skip_0():
    """Skipping 0 days returns today's date."""
    assert compute_refresh_cutoff_date(date(2026, 7, 18), 0) == "2026-07-18"


def test_cutoff_from_friday_skip_5():
    """Friday: skip 5 work days → previous Friday."""
    assert compute_refresh_cutoff_date(date(2026, 7, 17), 5) == "2026-07-10"


def test_cutoff_from_monday_skip_1():
    """Monday: skip Fri (jumps over weekend) → Friday."""
    assert compute_refresh_cutoff_date(date(2026, 7, 13), 1) == "2026-07-10"


def _rows(*rows):
    return pd.DataFrame(rows, columns=["krs", "method", "date", "update_date"])


PAID = QueryType.REJESTRIO_ORG_KRS_POWIAZANIA_AKTUALNE.value
FREE = QueryType.API_KRS_ODPIS_AKTUALNY_P.value


def test_paid_query_waits_for_evidence_the_people_moved():
    kept = filter_paid_by_people_changes(
        _rows(("0000000001", PAID, "2026-07-01", "2026-08-11")),
        {"0000000001": "2026-07-20"},
    )
    assert list(kept["krs"]) == ["0000000001"]


def test_paid_query_is_held_back_without_it():
    kept = filter_paid_by_people_changes(
        _rows(("0000000001", PAID, "2026-07-01", "2026-08-11")),
        {"0000000001": "2026-05-27"},
    )
    assert kept.empty


def test_free_query_does_not_wait_for_evidence_only_it_can_produce():
    """0000095675: the snapshot that would show the change is the one asked for.

    Its last register read is 2026-06-20 and its supervisor was appointed on
    2026-08-11. Gating the free read on a people change the register has not
    been re-read to see left it frozen, and the person never reached
    PeopleKRS.
    """
    kept = filter_paid_by_people_changes(
        _rows(("0000095675", FREE, "2026-06-20", "2026-08-11")),
        {"0000095675": "2026-05-27"},
    )
    assert list(kept["krs"]) == ["0000095675"]


def test_free_query_runs_for_a_company_with_no_snapshots_at_all():
    kept = filter_paid_by_people_changes(
        _rows(("0000000002", FREE, "2026-06-20", "2026-08-11")), {}
    )
    assert list(kept["method"]) == [FREE]


def test_an_empty_frame_survives_the_filter():
    assert filter_paid_by_people_changes(_rows(), {}).empty


def test_the_org_lookup_is_billed_too_and_still_waits():
    """`rejestrio_org` is not one of the connection queries, but it is bought.

    Exempting the free queries by naming the paid ones would have let this
    one through: `ORG_CONNECTION_METHODS` covers the two krs-powiazania
    calls and nothing else.
    """
    kept = filter_paid_by_people_changes(
        _rows(
            (
                "0000000001",
                QueryType.REJESTRIO_ORG.value,
                "2026-07-01",
                "2026-08-11",
            )
        ),
        {"0000000001": "2026-05-27"},
    )
    assert kept.empty


def _scraped(*rows: tuple[str, str]) -> pd.DataFrame:
    return pd.DataFrame(
        [{"krs": krs, "method": method, "date": "2026-08-27"} for krs, method in rows]
    )


class _StubScraped:
    """Stands in for the KRSAlreadyScraped dependency, which lists the bucket."""

    def __init__(self, df: pd.DataFrame):
        self.df = df

    def read_or_process(self, ctx):
        return self.df


def _with_scraped(df: pd.DataFrame) -> ScrapeRejestrIO:
    scraper = ScrapeRejestrIO()
    # Through __dict__ because that is where `Pipeline.__init__` puts a source,
    # and the stub is not a KRSAlreadyScraped.
    scraper.__dict__["already_scraped"] = _StubScraped(df)
    return scraper


def test_the_free_register_entry_does_not_count_as_scraped():
    """The api-krs odpis says nothing about who works there.

    Counting it left a company discovered in a person's feed subtracted from
    the queue the moment `scrape_krs_free` fetched its entry, so the paid call
    that would have given it people was never issued - and never would be,
    since the odpis stays in the bucket. KRS 0001243843 sat in exactly that
    state with no row in `person_krs`.
    """
    scraper = _with_scraped(
        _scraped(("0001243843", QueryType.API_KRS_ODPIS_AKTUALNY_P.value))
    )

    assert len(scraper.already_scraped_companies(None)) == 0


def test_a_company_with_its_connections_stays_out_of_the_queue():
    scraper = _with_scraped(
        _scraped(
            ("0000607833", QueryType.API_KRS_ODPIS_AKTUALNY_P.value),
            ("0000607833", QueryType.REJESTRIO_ORG_KRS_POWIAZANIA_AKTUALNE.value),
        )
    )

    assert "0000607833" in scraper.already_scraped_companies(None)


def test_the_org_lookup_is_not_a_connections_call():
    """`rejestrio_org` is bought, but it is the company's own entry.

    It carries no connections, so a company that has only that one still has
    nobody on it and is still worth the krs-powiazania pair.
    """
    scraper = _with_scraped(_scraped(("0000000001", QueryType.REJESTRIO_ORG.value)))

    assert len(scraper.already_scraped_companies(None)) == 0


def test_a_krs_read_as_a_number_is_padded_back():
    scraper = _with_scraped(
        _scraped(("4324", QueryType.REJESTRIO_ORG_KRS_POWIAZANIA_AKTUALNE.value))
    )

    assert "0000004324" in scraper.already_scraped_companies(None)


def test_refresh_outranks_the_reason_the_company_was_discovered():
    """Both are true, and only one of them is what the money buys."""
    query = RejestrIOQuery(
        krs=KRS("0000000110"),
        queries=[QueryType.REJESTRIO_ORG_KRS_POWIAZANIA_AKTUALNE],
        reasons=[REASON_OWNED, REASON_PERSON_FEED, REASON_REFRESH],
    )

    assert query.primary_reason == REASON_REFRESH


def test_a_query_nobody_explained_is_still_counted():
    query = RejestrIOQuery(
        krs=KRS("0000000110"),
        queries=[QueryType.REJESTRIO_ORG_KRS_POWIAZANIA_AKTUALNE],
    )

    assert query.primary_reason == REASON_UNRECORDED


def test_the_breakdown_rows_add_up_to_the_bill():
    """A company with two reasons is one row, or the report overstates.

    The number under it is what the run is about to spend, so it has to be the
    same number the confirmation prompt prints.
    """
    queries = [
        RejestrIOQuery(
            krs=KRS("0001243843"),
            queries=[
                QueryType.REJESTRIO_ORG_KRS_POWIAZANIA_AKTUALNE,
                QueryType.REJESTRIO_ORG_KRS_POWIAZANIA_HISTORYCZNE,
            ],
            reasons=[REASON_OWNED, REASON_PERSON_FEED],
        ),
        RejestrIOQuery(
            krs=KRS("0000000110"),
            queries=[QueryType.REJESTRIO_ORG_KRS_POWIAZANIA_AKTUALNE],
            reasons=[REASON_REFRESH],
        ),
        # Free only: no rejestr.io call, so nothing to attribute.
        RejestrIOQuery(
            krs=KRS("0000000111"),
            queries=[QueryType.API_KRS_ODPIS_AKTUALNY_P],
            reasons=[REASON_MISSING_NAME],
        ),
    ]

    report = cost_breakdown(queries, public_krs={"0001243843"})
    total = [line for line in report.splitlines() if "TOTAL" in line][0]

    assert total.split() == ["TOTAL", "2", "1", "3", "0.15"]
    assert f"{sum(q.cost() for q in queries):.2f}" == "0.15"
    assert "1 of the queries carry no paid call" in report


def test_the_breakdown_files_a_person_feed_under_its_own_reason():
    report = cost_breakdown(
        [
            RejestrIOQuery(
                person=RejestrIOKey(id="808738"),
                queries=[QueryType.REJESTRIO_OSOBY_KRS_POWIAZANIA_AKTUALNE],
                reasons=[REASON_INTERESTING_PERSON],
            )
        ],
        public_krs=set(),
    )
    row = [line for line in report.splitlines() if REASON_INTERESTING_PERSON in line][0]

    # A person has no company, so it never counts towards the public column.
    assert row.split() == [REASON_INTERESTING_PERSON, "1", "0", "1", "0.05"]


def test_the_reason_the_caller_recorded_reaches_the_query():
    queries = list(
        save_org_connections(
            already_scraped_krs=pd.DataFrame(columns=["krs", "method", "date"]),
            needs_refresh_krs=pd.DataFrame(
                columns=["krs", "method", "date", "update_date"]
            ),
            already_scraped_people={},
            connections=[KRS("0001243843")],
            names=[],
            people=[],
            company_reasons={"0001243843": {REASON_PERSON_FEED}},
        )
    )

    assert [query.reasons for query in queries] == [[REASON_PERSON_FEED]]


def test_the_queue_comes_out_in_the_same_order_every_run():
    """Its subjects arrive as sets, which iterate differently every run.

    The order is the queue's: a capped `koryta_krs_odpis` run takes the
    companies in it, so it reached a different sample of them each run, and
    two runs on the same data wrote two different files.
    """

    def queue(connections, names, people):
        return [
            query.subject_id
            for query in save_org_connections(
                already_scraped_krs=pd.DataFrame(columns=["krs", "method", "date"]),
                needs_refresh_krs=pd.DataFrame(
                    columns=["krs", "method", "date", "update_date"]
                ),
                already_scraped_people={},
                connections=[KRS(krs) for krs in connections],
                names=[KRS(krs) for krs in names],
                people=[RejestrIOKey(id=person) for person in people],
            )
        ]

    asked = queue(
        ["0000000300", "0000000100"], ["0000000900", "0000000500"], ["72", "71"]
    )

    # Each group in order of its ids, and the groups in the order they had.
    assert asked == ["0000000100", "0000000300", "0000000500", "0000000900", "71", "72"]
    assert asked == queue(
        ["0000000100", "0000000300"], ["0000000500", "0000000900"], ["71", "72"]
    )


def test_a_company_due_a_refresh_says_so():
    """The refresh is decided here, so it is recorded here.

    Nothing upstream knows about it: `companies_to_scrape` only says how the
    company was found, and the same company can be both found and stale.
    """
    krs, method = "0000000110", ORG_CONNECTION_METHODS[0]
    queries = list(
        save_org_connections(
            already_scraped_krs=pd.DataFrame(
                [{"krs": krs, "method": method, "date": "2026-07-01"}]
            ),
            needs_refresh_krs=pd.DataFrame(
                [
                    {
                        "krs": krs,
                        "method": method,
                        "date": "2026-07-01",
                        "update_date": "2026-08-01",
                    }
                ]
            ),
            already_scraped_people={},
            connections=[],
            names=[],
            people=[],
            company_reasons={krs: {REASON_OWNED}},
        )
    )

    assert [query.reasons for query in queries] == [[REASON_OWNED, REASON_REFRESH]]
    assert queries[0].primary_reason == REASON_REFRESH


class _Frame:
    """Stands in for a pipeline source by handing back a fixed frame."""

    def __init__(self, df: pd.DataFrame):
        self.df = df

    def read_or_process(self, ctx):
        return self.df


class _NoSeeds:
    all_companies_krs: dict = {}

    def process(self, ctx):
        pass


class _NoPersonFeeds:
    """A context whose bucket holds no person feeds."""

    class io:
        @staticmethod
        def read_many(ref):
            return []


class _Blob:
    def __init__(self, content: str):
        self.content = content

    def read_string(self) -> str:
        return self.content


class _PersonFeeds:
    """A context whose bucket holds these person feeds: number -> the KRS
    numbers of the companies the feed lists."""

    def __init__(self, feeds: dict[str, list[str]]):
        blobs = [
            (
                f"hostname=rejestr.io/api/v2/osoby/{number}/krs-powiazania/"
                f"aktualnosc_aktualne/date=2026-10-06",
                _Blob(
                    json.dumps(
                        [
                            {"typ": "organizacja", "numery": {"krs": krs}}
                            for krs in listed
                        ]
                    )
                ),
            )
            for number, listed in feeds.items()
        ]

        class io:
            @staticmethod
            def read_many(ref):
                return blobs

        self.io = io


def _queue(
    companies=None,
    by_register=None,
    scraped=None,
    ctx=None,
    krs_people=(),
    pages=(),
    hardcoded=(),
):
    """`companies_to_scrape` over these sources: `krs_people` rows
    (id, name, rejestrio_type), `pages` (id, name, rejestrIo) and the ids of
    the hardcoded people."""
    scraper = ScrapeRejestrIO()
    scraper.__dict__["people"] = _Frame(
        pd.DataFrame(krs_people, columns=["id", "full_name", "rejestrio_type"])
    )
    scraper.__dict__["koryta_people"] = _Frame(
        pd.DataFrame(pages, columns=["id", "full_name", "rejestrIo"])
    )
    scraper.__dict__["hardcoded_people"] = _Frame(
        pd.DataFrame({"id": list(hardcoded)}, columns=["id"])
    )
    scraper.__dict__["hardcoded_companies"] = _NoSeeds()
    scraper.__dict__["already_scraped"] = _StubScraped(
        scraped if scraped is not None else _scraped()
    )
    scraper.__dict__["companies"] = _Frame(
        companies
        if companies is not None
        else pd.DataFrame(columns=["krs", "is_public"])
    )
    scraper.__dict__["public_by_register"] = _Frame(
        by_register if by_register is not None else pd.DataFrame(columns=["krs"])
    )
    return scraper, scraper.companies_to_scrape(ctx or _NoPersonFeeds())  # type: ignore[arg-type]


def test_a_company_only_the_register_knows_is_queued():
    """Pomorski Fundusz Pożyczkowy: no seed, no feed, no KRS-numbered owner."""
    scraper, queue = _queue(by_register=pd.DataFrame({"krs": ["0000225512"]}))

    assert "0000225512" in queue
    assert scraper.company_reasons["0000225512"] == {REASON_PUBLIC_OWNER}


def test_a_public_subsidiary_known_only_from_a_feed_is_queued():
    """The ownership door used to walk an empty graph and add nothing.

    ENEA ELEKTROWNIA POŁANIEC is in the crawl only because a parent's feed
    lists it, and `CompaniesKRS` carried the parent's public ownership down to
    it. A private company beside it stays out.
    """
    scraper, queue = _queue(
        companies=pd.DataFrame(
            {"krs": ["0001251428", "0000010120"], "is_public": [True, False]}
        )
    )

    assert "0001251428" in queue
    assert "0000010120" not in queue
    assert REASON_OWNED in scraper.company_reasons["0001251428"]


def test_a_public_company_with_its_connections_is_not_bought_again():
    _, queue = _queue(
        companies=pd.DataFrame({"krs": ["0001251428"], "is_public": [True]}),
        scraped=_scraped(
            ("0001251428", QueryType.REJESTRIO_ORG_KRS_POWIAZANIA_AKTUALNE.value)
        ),
    )

    assert "0001251428" not in queue


#: BB INVEST, which only the feed bought at /osoby/2900081 lists - the osoba
#: of that number's, bought for an Anna Hetman without a PESEL.
BB_INVEST = "0000921420"
HETMAN_WITHOUT_PESEL = ("2900081", "Anna Hetman", WITHOUT_PESEL)


def test_a_feed_bought_for_an_entry_without_a_pesel_queues_nothing(capsys):
    scraper, queue = _queue(
        ctx=_PersonFeeds({"2900081": [BB_INVEST], "614388": ["0000002790"]}),
        krs_people=[HETMAN_WITHOUT_PESEL, ("614388", "Anna Hetman", "osoba")],
    )

    assert BB_INVEST not in queue
    assert scraper.company_reasons == {"0000002790": {REASON_PERSON_FEED}}
    assert "left unread: ['2900081']" in capsys.readouterr().out


@pytest.mark.parametrize(
    ("pages", "hardcoded", "krs_people"),
    [
        # A page links it: an osoba no crawled company lists yet.
        ([("page", "Maciej Tuszakowski", "https://rejestr.io/osoby/2900081")], [], []),
        # The hardcoded list names it.
        ([], ["2900081"], []),
        # An osoba of the crawl has the number too, and the feed is theirs.
        ([], [], [("2900081", "Marcin Piżuch", "osoba")]),
    ],
)
def test_a_feed_whose_number_is_an_osoba_s_is_read(pages, hardcoded, krs_people):
    _, queue = _queue(
        ctx=_PersonFeeds({"2900081": [BB_INVEST]}),
        krs_people=[HETMAN_WITHOUT_PESEL, *krs_people],
        pages=pages,
        hardcoded=hardcoded,
    )

    assert BB_INVEST in queue


def test_a_page_named_as_the_entry_without_a_pesel_vouches_for_no_feed():
    _, queue = _queue(
        ctx=_PersonFeeds({"2900081": [BB_INVEST]}),
        krs_people=[HETMAN_WITHOUT_PESEL],
        pages=[("page", "Anna Hetman", "https://rejestr.io/osoby/2900081")],
    )

    assert BB_INVEST not in queue


# ------------------------------------------------ what the odpis tells for free
AKTUALNE = QueryType.REJESTRIO_ORG_KRS_POWIAZANIA_AKTUALNE
HISTORYCZNE = QueryType.REJESTRIO_ORG_KRS_POWIAZANIA_HISTORYCZNE


def test_an_odpis_tells_until_the_bulletin_names_the_company_again():
    odpis_on = "2026-09-24"
    told = told_by_the_odpis(
        {
            "0000000029": odpis_on,
            "0000000031": odpis_on,
            "0000000041": odpis_on,
            "0000000043": odpis_on,
        },
        {
            "0000000029": "2026-09-23",  # before the odpis: in it
            "0000000031": odpis_on,  # the same day: maybe after the fetch
            "0000000041": "2026-09-30",  # since
            "0000000099": "2026-09-01",  # no odpis at all
        },
    )
    # 0000000043 the bulletin never named: nothing has moved since the odpis.
    assert told == {"0000000029", "0000000043"}


def test_the_odpis_takes_the_company_feeds_and_nothing_else():
    """The free api-krs pair and the person feeds are no odpis's to replace."""
    told, untold = "0000000029", "0000000031"
    paid_only = "0000000041"
    queries = [
        RejestrIOQuery(
            krs=KRS(told),
            queries=[QueryType.API_KRS_ODPIS_AKTUALNY_P, AKTUALNE, HISTORYCZNE],
            reasons=[REASON_REFRESH],
        ),
        RejestrIOQuery(
            krs=KRS(paid_only), queries=[AKTUALNE, HISTORYCZNE], reasons=[REASON_OWNED]
        ),
        RejestrIOQuery(krs=KRS(untold), queries=[AKTUALNE], reasons=[REASON_OWNED]),
        RejestrIOQuery(
            person=RejestrIOKey(id="808738"),
            queries=[QueryType.REJESTRIO_OSOBY_KRS_POWIAZANIA_AKTUALNE],
        ),
    ]

    kept = list(leave_to_the_odpis(queries, {told, paid_only}))

    assert [(q.subject_id, q.queries, q.reasons) for q in kept] == [
        (told, [QueryType.API_KRS_ODPIS_AKTUALNY_P], [REASON_REFRESH]),
        (untold, [AKTUALNE], [REASON_OWNED]),
        ("808738", [QueryType.REJESTRIO_OSOBY_KRS_POWIAZANIA_AKTUALNE], []),
    ]
    assert sum(q.cost() for q in kept) == 0.10


def test_the_queue_reads_what_the_site_takes_from_an_odpis():
    """Off `PeopleKRSCombined`'s rows, against a bulletin read back from disk."""
    scraper = ScrapeRejestrIO()
    scraper.__dict__["people_combined"] = _Frame(
        pd.DataFrame(
            {
                "employed_krs": ["0000000029", "0000000031", "0000000041"],
                "crawled_on": ["2026-10-02", "2026-10-02", "2026-09-01"],
                "source": ["odpis", "odpis", "rejestr.io"],
            }
        )
    )
    scraper.__dict__["updates"] = _Frame(
        pd.DataFrame(
            {"krs": [29, 31], "date": pd.to_datetime(["2026-09-30", "2026-10-02"])}
        )
    )

    assert scraper.companies_told_by_the_odpis(None) == {"0000000029"}  # type: ignore[arg-type]


def _people(pages, votes, krs_people=(), merged=(), published=(), public_before=()):
    """`people_to_scrape` over these pages, votes and register rows, as the
    entries it queues: `published` the ids of the pages published now, and
    `public_before` of those already public on `PUBLISHED_SINCE`. A register
    row is (id, name) or (id, name, rejestrio_type)."""
    scraper = ScrapeRejestrIO()
    scraper.__dict__["hardcoded_people"] = _Frame(pd.DataFrame(columns=["id"]))
    people = pd.DataFrame(pages, columns=["id", "full_name", "rejestrIo"])
    people["is_public"] = people["id"].isin(list(published))
    scraper.__dict__["koryta_people"] = _Frame(people)
    scraper.__dict__["public_before"] = lambda ctx: pd.DataFrame(
        {"id": list(public_before)}, columns=["id"]
    )
    scraper.__dict__["koryta_votes"] = _Frame(
        pd.DataFrame(votes, columns=["person_koryta_id", "interesting"])
    )
    scraper.__dict__["people"] = _Frame(
        pd.DataFrame(
            [(*row, None)[:3] for row in krs_people],
            columns=["id", "full_name", "rejestrio_type"],
        )
    )
    scraper.__dict__["people_all"] = _Frame(
        pd.DataFrame(merged, columns=["koryta_name", "rejestrio_id"])
    )
    queued = scraper.people_to_scrape(None)  # type: ignore[arg-type]
    return scraper, {str(person.id) for person in queued}


OWCZAREKS = [
    ("270186", "Krzysztof Owczarek"),
    ("395543", "Krzysztof Owczarek"),
    ("688265", "Krzysztof Owczarek"),
]


def test_a_vote_buys_the_entry_the_page_links_and_none_of_its_namesakes():
    """One vote on Krzysztof Owczarek's page bought four Krzysztof Owczareks."""
    scraper, queued = _people(
        pages=[("page", "Krzysztof Owczarek", "https://rejestr.io/osoby/270186")],
        votes=[("page", 1)],
        krs_people=OWCZAREKS,
        merged=[("Krzysztof Owczarek", ["395543"])],
    )

    assert queued == {"270186"}
    assert scraper.person_reasons == {"270186": {REASON_INTERESTING_PERSON}}


def test_a_page_without_a_link_is_still_matched_by_name():
    """The name is all it has, so every namesake goes to a reviewer."""
    _, queued = _people(
        pages=[("page", "Krzysztof Owczarek", None)],
        votes=[("page", 1)],
        krs_people=OWCZAREKS,
    )

    assert queued == {"270186", "395543", "688265"}


def test_a_page_spelling_a_middle_name_still_gets_the_entry_it_links():
    """The register writes "Bartosz Polaczek", so a name match found nobody."""
    _, queued = _people(
        pages=[
            (
                "page",
                "Bartosz Miłosz Polaczek",
                "https://rejestr.io/osoby/1509017",
            )
        ],
        votes=[("page", 1)],
        krs_people=[("1509017", "Bartosz Polaczek")],
    )

    assert queued == {"1509017"}


def test_only_a_vote_for_interesting_buys_anything():
    _, queued = _people(
        pages=[("page", "Krzysztof Owczarek", "https://rejestr.io/osoby/270186")],
        votes=[("page", 0), ("a page the export lacks", 1)],
        krs_people=OWCZAREKS,
    )

    assert queued == set()


def test_a_page_published_since_the_day_buys_what_a_vote_would():
    """Nobody voted, but a reviewer put the page live."""
    scraper, queued = _people(
        pages=[("page", "Krzysztof Owczarek", "https://rejestr.io/osoby/270186")],
        votes=[],
        krs_people=OWCZAREKS,
        published=["page"],
    )

    assert queued == {"270186"}
    assert scraper.person_reasons == {"270186": {REASON_PUBLISHED_PERSON}}


def test_a_published_page_without_a_link_is_matched_by_name_as_a_voted_one_is():
    scraper, queued = _people(
        pages=[("page", "Krzysztof Owczarek", None)],
        votes=[],
        krs_people=OWCZAREKS,
        published=["page"],
    )

    assert queued == {"270186", "395543", "688265"}
    assert set(map(frozenset, scraper.person_reasons.values())) == {
        frozenset({REASON_PUBLISHED_PERSON})
    }


def test_a_page_public_on_the_day_already_buys_the_one_entry_it_links():
    _, queued = _people(
        pages=[("page", "Krzysztof Owczarek", "https://rejestr.io/osoby/270186")],
        votes=[],
        krs_people=OWCZAREKS,
        published=["page"],
        public_before=["page"],
    )

    assert len(queued) == 1


def test_a_page_voted_and_published_is_billed_as_voted():
    """The published row of the bill is what publishing adds to the votes."""
    scraper, _ = _people(
        pages=[("page", "Krzysztof Owczarek", "https://rejestr.io/osoby/270186")],
        votes=[("page", 1)],
        krs_people=OWCZAREKS,
        published=["page"],
    )
    query = RejestrIOQuery(
        person=RejestrIOKey(id="270186"),
        queries=[QueryType.REJESTRIO_OSOBY_KRS_POWIAZANIA_AKTUALNE],
        reasons=sorted(scraper.person_reasons["270186"]),
    )

    assert scraper.person_reasons["270186"] == {
        REASON_INTERESTING_PERSON,
        REASON_PUBLISHED_PERSON,
    }
    assert query.primary_reason == REASON_INTERESTING_PERSON


def test_published_since_is_published_now_and_not_on_the_day():
    pages = pd.DataFrame(
        {
            "id": ["new", "old", "draft", "taken down"],
            # As a frame read without its dtypes has it: the string "False"
            # is not a published page.
            "is_public": [True, True, "False", False],
        }
    )
    before = pd.DataFrame({"id": ["old", "taken down"]})

    assert published_since(pages, before) == {"new"}
    assert published_since(pages, None) == {"new", "old"}
    # A day when no page was public: written as no rows, read back as no
    # columns either.
    assert published_since(pages, pd.DataFrame()) == {"new", "old"}


def test_without_a_day_every_published_page_counts(monkeypatch):
    monkeypatch.setattr(scrape, "PUBLISHED_SINCE", None)

    assert ScrapeRejestrIO().public_before(None) is None  # type: ignore[arg-type]


def test_an_earlier_page_without_a_link_asks_for_nobody():
    """By its name it would buy every namesake."""
    scraper, queued = _people(
        pages=[
            ("linked", "Jan Wzorowy", "https://rejestr.io/osoby/9000401"),
            ("unlinked", "Adam Wzorowy", None),
        ],
        votes=[],
        krs_people=[("9000401", "Jan Wzorowy"), ("9000402", "Adam Wzorowy")],
        merged=[("Adam Wzorowy", ["9000402"])],
        published=["linked", "unlinked"],
        public_before=["linked", "unlinked"],
    )

    assert queued == {"9000401"}
    assert scraper.person_reasons == {"9000401": {REASON_PUBLISHED_EARLIER}}


def test_an_earlier_page_somebody_voted_for_is_asked_for_by_name_too():
    _, queued = _people(
        pages=[("page", "Adam Wzorowy", None)],
        votes=[("page", 1)],
        krs_people=[("9000402", "Adam Wzorowy"), ("9000403", "Adam Wzorowy")],
        published=["page"],
        public_before=["page"],
    )

    assert queued == {"9000402", "9000403"}


@pytest.mark.parametrize(
    ("link", "entry"),
    [
        ("https://rejestr.io/osoby/270186", "270186"),
        ("https://rejestr.io/osoby/270186/", "270186"),
        ("https://rejestr.io/osoby/270186/krzysztof-owczarek", "270186"),
        ("https://rejestr.io/krs/0000012345", None),
        ("", None),
        (None, None),
        (float("nan"), None),
    ],
)
def test_the_entry_a_link_names(link, entry):
    assert linked_entry(link) == entry


@pytest.mark.parametrize(
    ("page", "registered"),
    [
        ("Tomasz Jerzy Kotajny", "Tomasz Kotajny"),  # a middle name
        ("Igor Radziewicz Winnicki", "IGOR RADZIEWICZ WINNICKI"),  # capitals
        ("Barbara Misterska-Dragan", "Barbara Misterska Dragan"),  # a hyphen
        ("Grzegorz Gwóźdź", "Grzegorz Gwozdz"),  # no Polish letters
    ],
)
def test_a_name_written_otherwise_is_not_another_name(page, registered):
    linked = {"1": {"id": "page", "full_name": page}}

    assert misnamed_links(linked, {"1": [registered]}) == []


def test_a_link_to_another_name_is_bought_as_linked_and_named_in_the_log(capsys):
    """A wrong link is a reviewer's to fix; buying its namesakes would not."""
    _, queued = _people(
        pages=[("page", "Krzysztof Owczarek", "https://rejestr.io/osoby/999")],
        votes=[("page", 1)],
        krs_people=[*OWCZAREKS, ("999", "Adam Nowak")],
    )

    assert queued == {"999"}
    assert (
        "Krzysztof Owczarek (page page) links rejestr.io/osoby/999: Adam Nowak"
        in capsys.readouterr().out
    )


def test_an_entry_the_register_rows_lack_has_no_name_to_disagree_with():
    linked = {"1124887": {"id": "page", "full_name": "Janusz Pancerz"}}

    assert misnamed_links(linked, {}) == []


# ------------------------------------------------- entries without a PESEL
#: rejestr.io numbers its entries without a PESEL apart from its osoby: 2697087
#: is both, two people (2026-10-09).
STANCZUK = ("2697087", "Grzegorz Stańczuk", "osoba")
COHEN = ("2697087", "Lior Cohen", WITHOUT_PESEL)


def test_a_name_never_buys_an_entry_without_a_pesel(capsys):
    """2900081 is an Anna Hetman without a PESEL, on a board in 2001-2003.
    Bought by the name of the PO politician's page, its feed listed BB INVEST,
    a company neither of them sat in."""
    _, queued = _people(
        pages=[("page", "Anna Hetman", None)],
        votes=[("page", 1)],
        krs_people=[
            ("614388", "Anna Hetman", "osoba"),
            ("2900081", "Anna Hetman", WITHOUT_PESEL),
        ],
    )

    assert queued == {"614388"}
    assert "Entries without a PESEL not bought: 1 ['2900081']" in (
        capsys.readouterr().out
    )


def test_a_number_two_entries_share_is_bought_for_its_osoba_alone():
    _, for_the_osoba = _people(
        pages=[("page", "Grzegorz Stańczuk", None)],
        votes=[],
        krs_people=[COHEN, STANCZUK],
        published=["page"],
    )
    _, for_the_other = _people(
        pages=[("page", "Lior Cohen", None)],
        votes=[],
        krs_people=[COHEN, STANCZUK],
        published=["page"],
    )

    assert for_the_osoba == {"2697087"}
    assert for_the_other == set()


def test_a_link_its_page_names_as_the_entry_without_a_pesel_buys_nothing():
    """/osoby/2697087 is Grzegorz Stańczuk's feed, not Lior Cohen's."""
    _, queued = _people(
        pages=[("page", "Lior Cohen", "https://rejestr.io/osoby/2697087")],
        votes=[("page", 1)],
        krs_people=[COHEN, STANCZUK],
    )

    assert queued == set()


def test_a_link_to_a_number_known_only_without_a_pesel_still_names_an_osoba(
    capsys,
):
    """Maciej Tuszakowski's page links 2788562, which `PeopleKRS` knows only as
    Monika Ruggli without a PESEL: an osoba no crawled company lists. Nor is
    her name another name for the link to be checked against."""
    _, queued = _people(
        pages=[("page", "Maciej Tuszakowski", "https://rejestr.io/osoby/2788562")],
        votes=[("page", 1)],
        krs_people=[("2788562", "Monika Ruggli", WITHOUT_PESEL)],
    )

    assert queued == {"2788562"}
    assert "Monika Ruggli" not in capsys.readouterr().out


def test_a_register_row_without_a_type_is_an_osoba():
    """`PeopleKRS` took no other shape until it recorded which a row was."""
    osoba, without_pesel = names_by_entry(
        pd.DataFrame({"id": ["270186"], "full_name": ["Krzysztof Owczarek"]})
    )

    assert osoba == {"270186": {"Krzysztof Owczarek"}}
    assert without_pesel == {}
