"""People mode on big BIPs: a budget by unit size, the seekers' own council
first, walks that start from declaration URLs known before walking, and pages
drawn by a script rendered first."""

from __future__ import annotations

import gzip
import json
import threading
import time
from collections import Counter
from pathlib import Path
from typing import cast

import pytest

from jobs.bip_crawler import people as people_mode
from jobs.bip_crawler.people import (
    DECLARATIONS_BONUS,
    RENDER_TURNS,
    PeopleOptions,
    PeopleSearch,
    apply_unit_starts,
    load_known_urls,
    read_unit_starts,
)
from jobs.bip_crawler.people_list import to_search
from jobs.bip_crawler.tests.test_bip import FakeFrontier
from jobs.bip_crawler.tests.test_people_mode_review import PDF, Web, html, row
from scrapers.bip.classify import normalize_url
from scrapers.bip.people import (
    SOMEBODY_ELSE,
    Seeker,
    link_score,
    office_terms,
    says_declarations,
    somebody_else,
    stem,
)
from scrapers.bip.units import UnitSeed
from scrapers.common.fetch import HttpResult
from scrapers.common.links import LinkContext, extract_link_contexts
from scrapers.common.ratelimit import HostTokenBucket
from scrapers.stores import BipQueue, with_outcomes
from stores.bip_bundles import LocalBundleStore
from stores.bip_people import MemoryBipPeopleStore


def search(
    tmp_path: Path,
    sites,
    rows,
    *,
    known=None,
    scopes=None,
    render=None,
    clock=time.monotonic,
    first_names=frozenset(),
    **options,
):
    web = Web(sites)
    store = MemoryBipPeopleStore()
    listed = rows
    seeds = {
        r.unit: UnitSeed(
            r.unit,
            bip_urls=[f"https://{(scopes or {}).get(r.unit, r.unit + '.pl')}"],
            scopes=[(scopes or {}).get(r.unit, r.unit + ".pl")],
        )
        for r in rows
    }
    people = PeopleSearch(
        store,
        cast("BipQueue", FakeFrontier([])),
        LocalBundleStore(tmp_path / "b"),
        seeds,
        PeopleOptions(workers=1, **options),
        fetch=web.fetch,
        limiter=HostTokenBucket(0),
        sleep=lambda s: None,
        known=known,
        render=render,
        clock=clock,
        first_names=first_names,
    )
    people.run(
        to_search(
            with_outcomes(listed, store.searched()),
            refresh=False,
            max_priority=None,
            limit=None,
        )
    )
    return people, store, web


def test_the_budget_grows_with_the_units_candidacies(tmp_path):
    people, _, _ = search(tmp_path, {}, [])
    assert people._budget(1) == 150
    assert people._budget(30) == 450
    assert people._budget(500) == 1000


def test_a_menu_link_carries_the_sections_above_it():
    menu = (
        "<ul><li><a href='/rg'>Rada Gminy</a><ul>"
        "<li><a href='/sk'>Skład Rady Gminy</a><ul>"
        "<li><a href='/sk9'>IX Kadencja 2024-2029</a><ul>"
        "<li><a href='/sk9/piksa'>Natalia Piksa</a></li></ul></li></ul></li>"
        "<li><a href='/om'>Oświadczenia majątkowe radnych</a><ul>"
        "<li><a href='/om9'>IX Kadencja 2024-2029</a><ul>"
        "<li><a href='/om9/piksa'>Natalia Piksa</a> <a href='/om9/p.pdf'>pobierz</a>"
        "</li></ul></li></ul></li></ul></li></ul>"
    )
    _, links = extract_link_contexts(menu, "https://bip.x.pl/")
    path = {x.url.rsplit("/", 1)[1]: x.path for x in links}
    assert path["rg"] == ""
    assert (
        path["piksa"]
        == "Rada Gminy > Oświadczenia majątkowe radnych > IX Kadencja 2024-2029"
    )
    # A second link of a list item stands under its first.
    assert path["p.pdf"].endswith("IX Kadencja 2024-2029 > Natalia Piksa")


def test_a_link_scores_by_the_menu_sections_above_it():
    # Brzeg's "Rok 2024" stands under seven sections of its menu; under the
    # council's declarations it ranked 446th of 891 (10-31).
    council = office_terms(["Rada miasta"])

    def score(path: str, anchor: str = "Rok 2024") -> float:
        return link_score(
            LinkContext("https://x.pl/5", anchor, path=path), [], 1, council
        )

    declarations = (
        "Rada Miejska Brzegu > Oświadczenia majątkowe radnych > Kadencja 2024-2029"
    )
    staff = "Urząd Miasta > Oświadczenia majątkowe > Pracownicy"
    protocols = "Rada Miejska Brzegu > Protokoły z sesji > Kadencja 2024-2029"
    assert score(declarations) > score(staff) > score(protocols)
    # Neither a section of sales nor a tender under declarations is lifted.
    assert score("Gospodarka > Sprzedaż majątku") == score(protocols)
    assert score(declarations, "Przetargi") == score(protocols, "Przetargi")


def test_a_declarations_pages_own_links_come_first(tmp_path):
    # Żelazków: the session archive's pages name the council (+5); the year
    # sections linked from the declarations page alone scored like any link.
    sessions = "".join(
        f'<a href="/sesja/{i}">Sesja Rady Gminy {i}</a>' for i in range(5)
    )
    sites = {
        "https://u1.pl": html(
            "BIP", sessions + '<a href="/om">Oświadczenia majątkowe</a>'
        ),
        "https://u1.pl/om": html(
            "Oświadczenia majątkowe",
            '<a href="/om/2025">Za rok 2025</a><a href="/przetargi">Przetargi</a>',
        ),
        "https://u1.pl/om/2025": html(
            "Za rok 2025", '<a href="/f/nowak.pdf">Jan Nowak - oświadczenie</a>'
        ),
        "https://u1.pl/f/nowak.pdf": (200, "application/pdf", PDF + b"n"),
    }
    _, store, web = search(
        tmp_path,
        sites,
        [row("n", "u1", "Jan", "Nowak")],
        unit_pages=3,
        pages_per_candidacy=1,
        sitemaps=False,
    )
    assert store.outcomes["n"].status == "found"
    assert not any("/sesja/" in url or "przetargi" in url for url in web.calls)


def test_a_declarations_pages_bonus_lifts_no_section_of_tenders():
    frontier = people_mode._Frontier([("x.pl", "")])
    links = [
        LinkContext("https://x.pl/2025", "Za rok 2025"),
        LinkContext("https://x.pl/przetargi", "Przetargi"),
    ]
    frontier.follow(links, [], 2, None, DECLARATIONS_BONUS)
    queued = {url: -score for score, _, _, url in frontier.heap}
    assert queued == {"https://x.pl/2025": DECLARATIONS_BONUS}


def test_the_seekers_own_council_is_walked_first():
    council = LinkContext(
        "https://x.pl/rm", "Oświadczenia majątkowe radnych Rady Miasta"
    )
    staff = LinkContext("https://x.pl/pr", "Oświadczenia majątkowe pracowników urzędu")
    districts = LinkContext("https://x.pl/dz", "Oświadczenia majątkowe rad dzielnic")
    city = office_terms(["Rada miasta"])
    assert link_score(council, [], 1, city) > link_score(staff, [], 1, city)
    district = office_terms(["Rada dzielnicy"])
    assert link_score(districts, [], 1, district) > link_score(districts, [], 1, city)
    assert office_terms(["nobody knows"]) is None


def test_a_seekers_own_page_comes_before_the_menus_around_it():
    # Gdańsk (11-01): each year's councillors are links to their own pages,
    # under titles that all read alike; the council's and the president's
    # menu links came first, 840 pages of them.
    bejm = Seeker.of("b", "Łukasz", "Bejm")
    city = office_terms(["Rada miasta", "Prezydent"])
    own = LinkContext(
        "https://bip.gdansk.pl/prawo-lokalne/Bejm-Lukasz-Kacper,a,263769",
        "Bejm Łukasz Kacper",
    )
    for label in ("Rada Miasta Gdańska", "Prezydent Miasta Gdańska"):
        menu = LinkContext("https://bip.gdansk.pl/link/1/x", label)
        assert link_score(own, [bejm], 3, city) > link_score(menu, [bejm], 3, city)
    surname = LinkContext("https://bip.gdansk.pl/prawo-lokalne/Bejm,a,1", "Bejm")
    assert link_score(surname, [bejm], 3, city) < link_score(own, [bejm], 3, city)


def test_a_page_a_declarations_link_leads_to_is_a_declarations_page(tmp_path):
    # Gdańsk (11-01): every page titled alike; "Oświadczenia - 2024 rok" leads
    # to the year's offices, its "Radni Miasta" to the councillors' own pages,
    # which ranked below the next year's offices.
    title = "BIP Urząd Miasta"
    offices = "".join(
        f'<li><a href="/2024/{i}">{name} Miasta</a></li>'
        for i, name in enumerate(("Sekretarz", "Skarbnik"))
    )
    sites = {
        "https://u1.pl": html(
            title,
            '<h2>Oświadczenia majątkowe</h2><a href="/2024">Oświadczenia - 2024 rok</a>'
            '<a href="/2023">Oświadczenia - 2023 rok</a>',
        ),
        "https://u1.pl/2024": html(
            title,
            '<h2>Oświadczenia - 2024 rok</h2><ul><li><a href="/2024/radni">'
            f"Radni Miasta</a></li>{offices}</ul>",
        ),
        "https://u1.pl/2024/radni": html(
            title,
            '<ul><li><a href="/osoba/bejm">Bejm Łukasz Kacper</a></li>'
            '<li><a href="/osoba/lis">Lis Ewa</a></li></ul>',
        ),
        "https://u1.pl/osoba/bejm": html(
            title,
            '<h3>Bejm Łukasz Kacper</h3><a href="/f/bejm.pdf">Oświadczenie (pdf)</a>',
        ),
        "https://u1.pl/f/bejm.pdf": (200, "application/pdf", PDF + b"b"),
        "https://u1.pl/2024/0": html(title, "nic"),
        "https://u1.pl/2024/1": html(title, "nic"),
    }
    _, store, web = search(
        tmp_path,
        sites,
        [row("b", "u1", "Łukasz", "Bejm")],
        unit_pages=6,
        pages_per_candidacy=0,
        sitemaps=False,
    )
    assert store.outcomes["b"].status == "found"
    assert "https://u1.pl/2023" not in web.calls


def test_a_link_that_says_declarations_marks_the_page_it_leads_to():
    frontier = people_mode._Frontier([("x.pl", "")])
    links = [
        LinkContext("https://x.pl/radni", "Radni Miasta", heading="Oświadczenia 2024"),
        LinkContext("https://x.pl/om", "Oświadczenia majątkowe"),
        LinkContext("https://x.pl/rada", "Rada Miasta"),
    ]
    frontier.follow(links, [], 1)
    assert frontier.declared == {"https://x.pl/radni", "https://x.pl/om"}
    # A tender under a declarations heading says nothing of declarations.
    tender = LinkContext(
        "https://x.pl/z", "Zamówienia publiczne", heading="Oświadczenia"
    )
    assert not says_declarations(tender)


def test_a_known_file_finds_a_person_the_menu_hides(tmp_path):
    sites = {
        "https://u1.pl": html("BIP", '<a href="/przetargi">Przetargi</a>'),
        "https://u1.pl/pliki/oswiadczenie-majatkowe-ewa-lis-2024.pdf": (
            200,
            "application/pdf",
            PDF + b"lis",
        ),
    }
    known = {"u1.pl": ["https://u1.pl/pliki/oswiadczenie-majatkowe-ewa-lis-2024.pdf"]}
    _, store, _ = search(tmp_path, sites, [row("lis", "u1", "Ewa", "Lis")], known=known)
    assert store.outcomes["lis"].status == "found"
    (doc,) = store.person_docs("lis")
    assert doc.page_url == "known-urls"


def test_a_known_page_starts_the_walk(tmp_path):
    sites = {
        "https://u1.pl": html("BIP", '<a href="/przetargi">Przetargi</a>'),
        "https://u1.pl/rada/oswiadczenia-majatkowe": html(
            "Oświadczenia majątkowe radnych",
            '<a href="/f/1.pdf">Ewa Lis - oświadczenie majątkowe za 2024</a>',
        ),
        "https://u1.pl/f/1.pdf": (200, "application/pdf", PDF + b"1"),
    }
    known = {"u1.pl": ["https://u1.pl/rada/oswiadczenia-majatkowe"]}
    _, store, _ = search(tmp_path, sites, [row("lis", "u1", "Ewa", "Lis")], known=known)
    assert store.outcomes["lis"].status == "found"


@pytest.mark.parametrize(
    "sitemap",
    [
        "https://u1.pl/sitemap-index.xml",
        # CONCEPT Intermedia's SAM3 (bip.powiat.olecko.pl, 11-13), read
        # against the host: as written it reached none.
        "/sitemap-index.xml",
    ],
)
def test_a_sitemap_leads_to_the_declarations(tmp_path, sitemap):
    index = (
        "<sitemapindex><sitemap><loc>https://u1.pl/sm-news.xml</loc></sitemap>"
        "<sitemap><loc>https://u1.pl/sm-oswiadczenia.xml.gz</loc></sitemap>"
        "</sitemapindex>"
    )
    pages = (
        "<urlset><url><loc>https://u1.pl/aktualnosci/1</loc></url>"
        "<url><loc>https://u1.pl/oswiadczenia-majatkowe-radnych</loc></url></urlset>"
    )
    sites = {
        "https://u1.pl": html("BIP", '<a href="/przetargi">Przetargi</a>'),
        "https://u1.pl/robots.txt": (
            200,
            "text/plain",
            f"User-agent: *\nSitemap: {sitemap}\n".encode(),
        ),
        "https://u1.pl/sitemap-index.xml": (200, "application/xml", index.encode()),
        "https://u1.pl/sm-oswiadczenia.xml.gz": (
            200,
            "application/gzip",
            gzip.compress(pages.encode()),
        ),
        "https://u1.pl/oswiadczenia-majatkowe-radnych": html(
            "Oświadczenia majątkowe radnych",
            '<a href="/f/1.pdf">Ewa Lis - oświadczenie majątkowe za 2024</a>',
        ),
        "https://u1.pl/f/1.pdf": (200, "application/pdf", PDF + b"1"),
    }
    _, store, web = search(tmp_path, sites, [row("lis", "u1", "Ewa", "Lis")])
    assert store.outcomes["lis"].status == "found"
    # The declarations' sitemap is read; the news one is not needed.
    assert "https://u1.pl/sm-oswiadczenia.xml.gz" in web.calls


def test_known_urls_stay_inside_a_shared_platforms_path(tmp_path):
    sites = {
        "https://bip.x.pl/u1": html("BIP", '<a href="/u1/przetargi">Przetargi</a>'),
        "https://bip.x.pl/u2/oswiadczenie-majatkowe-ewa-lis.pdf": (
            200,
            "application/pdf",
            PDF + b"other",
        ),
    }
    known = {"bip.x.pl": ["https://bip.x.pl/u2/oswiadczenie-majatkowe-ewa-lis.pdf"]}
    _, store, web = search(
        tmp_path,
        sites,
        [row("lis", "u1", "Ewa", "Lis")],
        known=known,
        scopes={"u1": "bip.x.pl/u1"},
    )
    assert store.outcomes["lis"].status == "not_found"
    assert not any("/u2/" in c for c in web.calls)


def test_known_urls_are_read_by_host(tmp_path):
    path = tmp_path / "urls.jsonl"
    path.write_text(
        "\n".join(
            [
                json.dumps({"url": "https://www.bip.u1.pl/oswiadczenia/lis.pdf"}),
                json.dumps(
                    {"url": "https://bip.u1.pl/przetargi/1", "category": "inne"}
                ),
                json.dumps(
                    {"url": "https://bip.u1.pl/dok/77", "category": "oswiadczenia"}
                ),
                "not json",
            ]
        )
    )
    assert load_known_urls(path) == {
        "bip.u1.pl": [
            "https://www.bip.u1.pl/oswiadczenia/lis.pdf",
            "https://bip.u1.pl/dok/77",
        ]
    }


SHELL = (
    200,
    "text/html",
    b'<html><head><script src="/static/js/main.js"></script></head>'
    b'<body><nav><a href="/">Home</a></nav><div id="root"></div></body></html>',
)
JS_SITE = {
    "https://u1.pl": SHELL,
    "https://u1.pl/om": SHELL,
    "https://u1.pl/api/files/7": (200, "application/pdf", PDF + b"7"),
}
DRAWN = {
    "https://u1.pl": html("BIP", '<a href="/om">Oświadczenia majątkowe</a>'),
    "https://u1.pl/om": html(
        "Oświadczenia majątkowe radnych",
        '<a href="/api/files/7">Ewa Lis - oświadczenie majątkowe za 2024</a>',
    ),
}


def test_a_page_a_script_draws_is_read_once_rendered(tmp_path):
    drawn: list[str] = []

    def render(url: str) -> tuple[HttpResult, int]:
        drawn.append(url)
        status, kind, body = DRAWN[normalize_url(url).rstrip("/")]
        return HttpResult(url, status, kind, body), 0

    rows = [row("lis", "u1", "Ewa", "Lis")]
    _, store, _ = search(tmp_path, JS_SITE, rows, render=render, sitemaps=False)
    assert store.outcomes["lis"].status == "found"
    assert [normalize_url(u).rstrip("/") for u in drawn] == [
        "https://u1.pl",
        "https://u1.pl/om",
    ]


KATOWICE_MENU = '<a href="/menu/uchwala.pdf">Rewitalizacja - uchwała</a>' + "".join(
    f'<a href="/m{i}">Menu {i}</a>' for i in range(8)
)
KATOWICE_PERSON = (
    "<h2>Ewa Lis</h2>"
    '<div class="col-md-12 osw5343" style="margin-bottom: 30px;">{box}</div>'
    + KATOWICE_MENU
)
KATOWICE_URL = "https://u1.pl/oswiadczeniamajatkowe/osw_osoba.aspx?OsobaID=5343"
KATOWICE = {
    "https://u1.pl": html(
        "Oświadczenia majątkowe",
        f'<a href="{KATOWICE_URL}">Ewa Lis</a>',
    ),
    KATOWICE_URL: html("Strona podstawowa", KATOWICE_PERSON.format(box="")),
    "https://u1.pl/files/1.pdf": (200, "application/pdf", PDF + b"1"),
    "https://u1.pl/menu/uchwala.pdf": (200, "application/pdf", PDF + b"2"),
}


def test_a_box_a_script_fills_gives_the_person_its_files_not_the_menus(tmp_path):
    drawn: list[str] = []

    def render(url: str) -> tuple[HttpResult, int]:
        drawn.append(url)
        box = '<ul><li><a href="/files/1.pdf">Oświadczenie za 2025</a></li></ul>'
        page = html("Strona podstawowa", KATOWICE_PERSON.format(box=box))
        return HttpResult(url, *page[:1], "text/html", page[2]), 0

    rows = [row("lis", "u1", "Ewa", "Lis")]
    _, store, _ = search(tmp_path, KATOWICE, rows, render=render, sitemaps=False)
    assert drawn == [KATOWICE_URL]
    assert store.outcomes["lis"].status == "found"
    assert {url for _, url in store.docs} == {"https://u1.pl/files/1.pdf"}


def test_unrendered_a_script_drawn_bip_shows_nothing(tmp_path):
    rows = [row("lis", "u1", "Ewa", "Lis")]
    _, store, _ = search(tmp_path, JS_SITE, rows, sitemaps=False)
    assert (store.outcomes["lis"].status, store.outcomes["lis"].reason) == (
        "not_found",
        "no_declarations",
    )


def test_checked_starts_replace_what_the_lists_had():
    seeds = {
        "020101": UnitSeed(
            "020101", ["http://www.boleslawiec.pl"], [], ["boleslawiec.pl"]
        ),
        "120000": UnitSeed("120000", ["https://bip.x.pl/umwm"], [], ["bip.x.pl/umwm"]),
    }
    starts = [
        {
            "unit": "020101",
            "bip_url": "https://bip.um.boleslawiec.pl/",
            "declarations_url": "https://bip.um.boleslawiec.pl/oswiadczenia-majatkowe",
        },
        {
            "unit": "140000",
            "bip_url": "https://bip.mazovia.pl/",
            "declarations_url": "",
        },
        {
            "unit": "180509",
            "bip_url": "https://samorzad.gov.pl/web/gmina-skolyszyn",
            "declarations_url": "",
        },
        {
            # Tychy: a year a page, chosen in a form, none linking the next.
            "unit": "247701",
            "bip_url": "https://bip.umtychy.pl/",
            "declarations_url": "https://bip.umtychy.pl/om/2026 "
            "https://bip.umtychy.pl/om/2025",
        },
    ]
    assert apply_unit_starts(seeds, starts) == 4
    assert seeds["247701"].bip_urls == [
        "https://bip.umtychy.pl/om/2026",
        "https://bip.umtychy.pl/om/2025",
        "https://bip.umtychy.pl/",
    ]
    assert seeds["020101"].bip_urls == [
        "https://bip.um.boleslawiec.pl/oswiadczenia-majatkowe",
        "https://bip.um.boleslawiec.pl/",
    ]
    assert seeds["020101"].scopes == ["bip.um.boleslawiec.pl"]
    assert seeds["140000"].bip_urls == ["https://bip.mazovia.pl/"]
    assert seeds["180509"].scopes == ["samorzad.gov.pl/web/gmina-skolyszyn"]
    # Untouched units keep what the lists had.
    assert seeds["120000"].scopes == ["bip.x.pl/umwm"]


def test_the_checked_in_starts_parse(tmp_path):
    for start in read_unit_starts():
        assert len(start["unit"]) == 6 and start["unit"].isdigit()
        assert start["bip_url"].startswith(("http://", "https://"))
        for url in start["declarations_url"].split():
            assert url.startswith(("http://", "https://")), start["unit"]
    assert read_unit_starts(tmp_path / "missing.csv") == []


class CountingLimiter:
    def __init__(self) -> None:
        self.turns: list[str] = []

    def acquire(self, host: str) -> bool:
        self.turns.append(host)
        return True

    def next_available_in(self, host: str) -> float:
        return 0.0


def test_a_render_pays_a_turn_for_each_request_to_the_host(tmp_path):
    limiter = CountingLimiter()
    people = PeopleSearch(
        MemoryBipPeopleStore(),
        cast("BipQueue", FakeFrontier([])),
        LocalBundleStore(tmp_path / "b"),
        {},
        PeopleOptions(),
        limiter=cast("HostTokenBucket", limiter),
        sleep=lambda s: None,
        render=lambda url: (HttpResult(url, 200, "text/html", b"<html></html>"), 3),
    )
    people._drawn("https://u1.pl/om")
    assert limiter.turns == ["u1.pl"] * 4


def drawing(tmp_path, asked: int) -> tuple[PeopleSearch, CountingLimiter]:
    limiter = CountingLimiter()
    people = PeopleSearch(
        MemoryBipPeopleStore(),
        cast("BipQueue", FakeFrontier([])),
        LocalBundleStore(tmp_path / "b"),
        {},
        PeopleOptions(),
        limiter=cast("HostTokenBucket", limiter),
        sleep=lambda s: None,
        render=lambda url: (HttpResult(url, 200, "text/html", b"<html></html>"), asked),
    )
    return people, limiter


def test_a_render_that_keeps_polling_pays_a_capped_bill(tmp_path):
    people, limiter = drawing(tmp_path, 1500)
    people._drawn("https://u1.pl/om")
    assert len(limiter.turns) == 1 + RENDER_TURNS
    assert "u1.pl" in people._render_off


def test_no_render_turns_are_paid_past_the_deadline(tmp_path):
    people, limiter = drawing(tmp_path, 30)
    people.deadline = time.monotonic() - 1
    people._drawn("https://u1.pl/om")
    assert limiter.turns == ["u1.pl"]


def test_a_host_whose_render_polls_is_not_rendered_again(tmp_path):
    shell = (
        b'<html><body><div id="root"></div><script src="/a.js"></script></body></html>'
    )
    sites = {
        "https://u1.pl": (200, "text/html", shell),
        "https://u1.pl/rada": (200, "text/html", shell),
    }
    drawn = (
        "<html><head><title>BIP</title></head><body>"
        '<a href="/rada">Rada - oświadczenia majątkowe</a></body></html>'
    ).encode()
    rendered: list[str] = []

    def render(url: str):
        rendered.append(url)
        return HttpResult(url, 200, "text/html", drawn), 1500

    _, _, web = search(
        tmp_path, sites, [row("lis", "u1", "Ewa", "Lis")], render=render, sitemaps=False
    )
    assert any(c.endswith("/rada") for c in web.calls)  # read, as its HTML
    assert [u.rstrip("/") for u in rendered] == ["https://u1.pl"]


def test_a_retry_of_a_big_unit_gets_a_big_units_pages(tmp_path, monkeypatch):
    asked: list[int] = []
    original = PeopleSearch._budget

    def budget(self, candidacies):
        asked.append(candidacies)
        return original(self, candidacies)

    monkeypatch.setattr(PeopleSearch, "_budget", budget)
    sites = {"https://u1.pl": html("BIP", "")}
    rows = [row(f"r{i}", "u1", "Ewa", f"Lis{i}") for i in range(10)]
    web = Web(sites)
    store = MemoryBipPeopleStore()
    listed = rows
    people = PeopleSearch(
        store,
        cast("BipQueue", FakeFrontier([])),
        LocalBundleStore(tmp_path / "b"),
        {"u1": UnitSeed("u1", bip_urls=["https://u1.pl"], scopes=["u1.pl"])},
        PeopleOptions(workers=1, sitemaps=False),
        fetch=web.fetch,
        limiter=HostTokenBucket(0),
        sleep=lambda s: None,
        unit_sizes={"u1": 60},
    )
    people.run(
        to_search(
            with_outcomes(listed, store.searched()),
            refresh=False,
            max_priority=None,
            limit=None,
        )
    )
    assert asked == [60] and original(people, 60) == 900


def test_a_drawn_page_elsewhere_keeps_the_fetched_pages_links(tmp_path):
    sites = {
        "https://u1.pl": SHELL,
        "https://u1.pl/om": html(
            "Oświadczenia majątkowe radnych",
            '<a href="/f/1.pdf">Ewa Lis - oświadczenie majątkowe za 2024</a>',
        ),
        "https://u1.pl/f/1.pdf": (200, "application/pdf", PDF + b"1"),
    }

    def render(url: str) -> tuple[HttpResult, int]:
        # The script sends the browser to a cookie wall on another host.
        return HttpResult(
            "https://consent.example/", 200, "text/html", b"<html></html>"
        ), 0

    shell_with_link = (
        200,
        "text/html",
        SHELL[2].replace(b'<div id="root">', b'<a href="/om">x</a><div id="root">'),
    )
    sites["https://u1.pl"] = shell_with_link
    rows = [row("lis", "u1", "Ewa", "Lis")]
    _, store, _ = search(tmp_path, sites, rows, render=render, sitemaps=False)
    assert store.outcomes["lis"].status == "found"


def test_a_broken_gzip_sitemap_is_skipped_not_fatal(tmp_path):
    whole = gzip.compress(b"<urlset><url><loc>https://u1.pl/x</loc></url></urlset>")
    sites = {
        "https://u1.pl": html("BIP", '<a href="/om">Oświadczenia majątkowe</a>'),
        "https://u1.pl/robots.txt": (
            200,
            "text/plain",
            b"Sitemap: https://u1.pl/sm.xml.gz\n",
        ),
        "https://u1.pl/sm.xml.gz": (200, "application/gzip", whole[:-6]),
        "https://u1.pl/om": html(
            "Oświadczenia majątkowe radnych",
            '<a href="/f/1.pdf">Ewa Lis - oświadczenie majątkowe za 2024</a>',
        ),
        "https://u1.pl/f/1.pdf": (200, "application/pdf", PDF + b"1"),
    }
    _, store, _ = search(tmp_path, sites, [row("lis", "u1", "Ewa", "Lis")])
    assert store.outcomes["lis"].status == "found"


def test_known_id_addresses_are_not_walked_as_pages(tmp_path):
    # bip.podkarpackie.pl: every known address is an attachment behind an ?id=.
    attachment = (
        "https://u1.pl/component/govarticle?id=1000&task=article.downloadAttachment"
    )
    sites = {
        "https://u1.pl": html("BIP", '<a href="/om">Oświadczenia majątkowe</a>'),
        "https://u1.pl/om": html(
            "Oświadczenia majątkowe radnych",
            '<a href="/f/1.pdf">Ewa Lis - oświadczenie majątkowe za 2024</a>',
        ),
        "https://u1.pl/f/1.pdf": (200, "application/pdf", PDF + b"1"),
        attachment: (200, "application/pdf", PDF + b"other"),
    }
    rows = [row("lis", "u1", "Ewa", "Lis")]
    _, store, web = search(
        tmp_path, sites, rows, known={"u1.pl": [attachment]}, sitemaps=False
    )
    assert store.outcomes["lis"].status == "found"
    assert not any("govarticle" in c for c in web.calls)


def test_known_files_never_end_a_walk_before_it_starts(tmp_path):
    known = {
        "u1.pl": [
            f"https://u1.pl/pliki/oswiadczenie-majatkowe-ewa-lis-{year}.pdf"
            for year in (2022, 2023, 2024)
        ]
    }
    sites = {"https://u1.pl": html("BIP", "")}  # the old files are gone
    rows = [row("lis", "u1", "Ewa", "Lis")]
    people, store, web = search(tmp_path, sites, rows, known=known, sitemaps=False)
    assert "https://u1.pl" in [c.rstrip("/") for c in web.calls]  # the BIP was asked
    assert store.outcomes["lis"].status == "not_found"


def test_a_file_spelt_twice_counts_and_comes_down_once(tmp_path):
    files = [
        "http://u1.pl/f/oswiadczenie-majatkowe-ewa-lis-2024.pdf",
        "https://u1.pl/f/oswiadczenie-majatkowe-ewa-lis-2024.pdf",
        "https://www.u1.pl/f/oswiadczenie-majatkowe-ewa-lis-2024.pdf",
    ]
    links = "".join(
        f'<a href="{u}">Ewa Lis - oświadczenie majątkowe</a>' for u in files
    )
    sites = {
        "https://u1.pl": html("Oświadczenia majątkowe radnych", links),
        **{u: (200, "application/pdf", PDF + b"1") for u in files},
    }
    rows = [row("lis", "u1", "Ewa", "Lis")]
    _, store, web = search(tmp_path, sites, rows, sitemaps=False)
    assert store.outcomes["lis"].status == "found"
    assert len([c for c in web.calls if c.endswith(".pdf")]) == 1


def test_a_shared_hosts_sitemaps_are_read_once(tmp_path):
    sites = {
        "https://bip.x.pl/u1": html("BIP", ""),
        "https://bip.x.pl/u2": html("BIP", ""),
        "https://bip.x.pl/robots.txt": (200, "text/plain", b"User-agent: *\n"),
    }
    rows = [row("a", "u1", "Ewa", "Lis"), row("b", "u2", "Jan", "Kot")]
    _, _, web = search(
        tmp_path, sites, rows, scopes={"u1": "bip.x.pl/u1", "u2": "bip.x.pl/u2"}
    )
    assert web.calls.count("https://bip.x.pl/robots.txt") == 1
    assert web.calls.count("https://bip.x.pl/sitemap.xml") == 1


def test_the_city_council_comes_before_the_districts_in_warsaw():
    city = office_terms(["Rada miasta"])
    council = LinkContext(
        "https://x.pl/1", "Oświadczenia majątkowe radnych m.st. Warszawy"
    )
    district = LinkContext(
        "https://x.pl/2", "Oświadczenia majątkowe radnych Dzielnicy Bemowo"
    )
    assert link_score(council, [], 1, city) > link_score(district, [], 1, city)
    bemowo = office_terms(["Rada dzielnicy"], ["Bemowo (dzielnica)"])
    wola = LinkContext(
        "https://x.pl/3", "Oświadczenia majątkowe radnych Dzielnicy Wola"
    )
    assert link_score(district, [], 1, bemowo) > link_score(wola, [], 1, bemowo)


def test_units_on_one_host_are_searched_one_at_a_time(tmp_path, monkeypatch):
    # bip.malopolska.pl: one host, one rate, many units.
    shared = {
        u: UnitSeed(
            u, bip_urls=[f"https://bip.shared.pl/{u}"], scopes=[f"bip.shared.pl/{u}"]
        )
        for u in ("a", "b", "c")
    }
    own = {
        u: UnitSeed(u, bip_urls=[f"https://{u}.pl"], scopes=[f"{u}.pl"])
        for u in ("d", "e")
    }
    active: Counter[str] = Counter()
    peak: Counter[str] = Counter()
    lock = threading.Lock()

    def unit(self, unit, rows):
        host = self._unit_host(unit)
        with lock:
            active[host] += 1
            peak[host] = max(peak[host], active[host])
        time.sleep(0.05)
        with lock:
            active[host] -= 1
        return {r.key: "found" for r in rows}

    monkeypatch.setattr(PeopleSearch, "_unit", unit)
    rows = [row(u, u, "Ewa", "Lis") for u in "abcde"]
    store = MemoryBipPeopleStore()
    listed = rows
    people = PeopleSearch(
        store,
        cast("BipQueue", FakeFrontier([])),
        LocalBundleStore(tmp_path / "b"),
        shared | own,
        PeopleOptions(workers=4),
    )
    counts = people.run(
        to_search(
            with_outcomes(listed, store.searched()),
            refresh=False,
            max_priority=None,
            limit=None,
        )
    )
    assert counts == {"found": 5}
    assert peak["bip.shared.pl"] == 1
    assert peak["d.pl"] == 1 and peak["e.pl"] == 1


def test_units_on_one_server_are_searched_two_at_a_time(tmp_path, monkeypatch):
    # bip.net.pl: 105 BIPs under their own names on one address (10-31).
    seeds = {
        u: UnitSeed(u, bip_urls=[f"https://bip.{u}.pl"], scopes=[f"bip.{u}.pl"])
        for u in ("a", "b", "c", "d", "e")
    }
    active: Counter[str] = Counter()
    peak: Counter[str] = Counter()
    lock = threading.Lock()

    def unit(self, unit, rows):
        server = self.resolve(self._unit_host(unit))
        with lock:
            active[server] += 1
            peak[server] = max(peak[server], active[server])
        time.sleep(0.05)
        with lock:
            active[server] -= 1
        return {r.key: "found" for r in rows}

    monkeypatch.setattr(PeopleSearch, "_unit", unit)
    rows = [row(u, u, "Ewa", "Lis") for u in "abcde"]
    store = MemoryBipPeopleStore()
    listed = rows
    people = PeopleSearch(
        store,
        cast("BipQueue", FakeFrontier([])),
        LocalBundleStore(tmp_path / "b"),
        seeds,
        PeopleOptions(workers=5),
        resolve=lambda host: "10.0.0.1" if host != "bip.e.pl" else host,
    )
    counts = people.run(
        to_search(
            with_outcomes(listed, store.searched()),
            refresh=False,
            max_priority=None,
            limit=None,
        )
    )
    assert counts == {"found": 5}
    assert peak["10.0.0.1"] == 2


def test_a_walk_past_its_own_time_ends_as_budget(tmp_path):
    # A chain of pages that never ends; each look at the clock moves it 60 s.
    sites = {
        f"https://u1.pl/p{i}": html("BIP", f'<a href="/p{i + 1}">dalej</a>')
        for i in range(50)
    }
    sites["https://u1.pl"] = html("BIP", '<a href="/p0">dalej</a>')
    ticks = iter(range(0, 1_000_000, 60))
    rows = [row("lis", "u1", "Ewa", "Lis")]
    _, store, web = search(
        tmp_path,
        sites,
        rows,
        sitemaps=False,
        max_unit_seconds=150,
        clock=lambda: next(ticks),
    )
    assert (store.outcomes["lis"].status, store.outcomes["lis"].reason) == (
        "not_found",
        "budget",
    )
    assert len(web.calls) <= 4  # the depth limit (6) would have allowed 7


#: First names as `PeopleSearch.first_names` holds them: every candidacy's.
NAMES = frozenset(
    stem(n, min_a=4)
    for n in "Ryszard Marcin Jarosław Daniel Ewa Anna Jan Piotr Adam".split()
)


def test_a_label_naming_somebody_nobody_seeks():
    kreskat = Seeker.of("k", "Ryszard", "Kreskat")
    page = "https://bip.powiat-ilawski.pl/oswiadczenia/10004"

    def other(anchor: str, url: str = f"{page}/1/") -> bool:
        return somebody_else(LinkContext(url, anchor), [kreskat], NAMES)

    assert other("Marcin Bajkowczyk Członek Zarządu")
    assert other("Daniel Zszywalski, oświadczenie majątkowe, coroczne 2023")
    assert other("BAJKOWCZYK Marcin")
    # The seeker's own, by surname alone too, as link_score lifts it.
    assert not other("Ryszard Kreskat Członek Zarządu")
    assert not other("Kreskat Ryszard")
    assert not other("Marcin Bajkowczyk", f"{page}/2/Ryszard_Kreskat/")
    # A list's own pages and the site's menu name nobody.
    for label in (
        "2",
        "Następna strona",
        "Kadencja 2024-2029",
        "Oświadczenia majątkowe radnych",
        "Rada Powiatu",
        "Szkoła Podstawowa im. Jana Pawła II",
    ):
        assert not other(label), label
    # Without the list's first names nobody is told apart.
    assert not somebody_else(
        LinkContext(f"{page}/1/", "Marcin Bajkowczyk"), [kreskat], frozenset()
    )


def test_a_list_reads_its_own_pages_before_people_nobody_seeks():
    # Powiat iławski (SYSTEMDOBIP): ten declarations a page, each linked by its
    # filer's name and post, 2 above the pager; the walk read 150 other people's
    # pages and their change logs, and found two of six (11-18).
    host = "https://bip.powiat-ilawski.pl/oswiadczenia/10004"
    kreskat = Seeker.of("k", "Ryszard", "Kreskat")
    own = f"{host}/939/Ryszard_Kreskat/"
    other = f"{host}/938/Marcin_Bajkowczyk/"
    pager = f"{host}/2/rok/"
    links = [
        LinkContext(own, "Ryszard Kreskat Członek Zarządu"),
        LinkContext(other, "Marcin Bajkowczyk Członek Zarządu"),
        LinkContext(pager, "2"),
    ]

    def queued(first_names: frozenset[str]) -> dict[str, float]:
        frontier = people_mode._Frontier([("bip.powiat-ilawski.pl", "")])
        frontier.follow(
            links,
            [kreskat],
            1,
            None,
            DECLARATIONS_BONUS,
            f"{host}/rok/",
            first_names=first_names,
        )
        return {url: -score for score, _, _, url in frontier.heap}

    before, after = queued(frozenset()), queued(NAMES)
    own, other, pager = (normalize_url(u) for u in (own, other, pager))
    assert before[other] > before[pager]
    assert after[own] > after[pager] > after[other]
    # Read last, not left out: a small unit still reads everybody.
    assert after[other] == before[other] - SOMEBODY_ELSE
    # Below the pager five pages on (0.5 a level), the depth limit's last.
    assert after[other] < after[pager] - 0.5 * 5
    assert after[own] == before[own]


def test_a_seeker_on_a_lists_second_page_is_found_within_the_budget(tmp_path):
    others = "Marcin Bajkowczyk|Jarosław Pacynka|Piotr Mazur|Adam Nowak|Jan Wilk"
    rows = "".join(
        f'<tr><td><a href="/om/{i}/p">{name} Członek Zarządu</a></td>'
        f'<td><a href="/f/{i}.pdf">Pobierz załącznik</a></td></tr>'
        for i, name in enumerate(others.split("|"))
    )
    sites = {
        "https://u1.pl": html("BIP", '<a href="/om">Oświadczenia majątkowe</a>'),
        "https://u1.pl/om": html(
            "Oświadczenia majątkowe", f'<table>{rows}</table><a href="/om/2/rok">2</a>'
        ),
        "https://u1.pl/om/2/rok": html(
            "Oświadczenia majątkowe",
            '<table><tr><td><a href="/om/9/p">Ewa Lis Radna Powiatu</a></td>'
            '<td><a href="/f/lis.pdf">Ewa Lis - oświadczenie majątkowe</a></td>'
            "</tr></table>",
        ),
        **{
            f"https://u1.pl/om/{i}/p": html(f"{name} - Oświadczenia majątkowe", "")
            for i, name in enumerate(others.split("|"))
        },
        "https://u1.pl/f/lis.pdf": (200, "application/pdf", PDF + b"lis"),
    }

    def walk(first_names: frozenset[str]) -> str:
        _, store, _ = search(
            tmp_path / str(len(first_names)),
            sites,
            [row("lis", "u1", "Ewa", "Lis")],
            unit_pages=4,
            pages_per_candidacy=0,
            sitemaps=False,
            first_names=first_names,
        )
        return store.outcomes["lis"].status

    assert walk(frozenset()) == "not_found"
    assert walk(NAMES) == "found"
