from datetime import date
from typing import cast

from scrapers.kbw.crawl import document_file, is_document, join, page_file, walk
from scrapers.stores import Context
from scrapers.stores.file import File
from scrapers.tests.mocks import MockFile, MockIO

ROOT = (
    "https://kielce.kbw.gov.pl/wybory-i-referenda/wybory-samorzadowe-i-referenda-lokalne"
    "/wybory-i-referenda-w-toku-kadencji/kadencja-2024-2029/zmiany-w-skladach"
)


def test_links_as_the_sites_write_them():
    page = f"{ROOT}/2"
    assert (
        join(page, "/uploaded_files/a.pdf")
        == "https://kielce.kbw.gov.pl/uploaded_files/a.pdf"
    )
    assert join(
        page, "https://edziennik.kielce.uw.gov.pl/WDU_T/2024/4087/akt.pdf#x"
    ) == ("https://edziennik.kielce.uw.gov.pl/WDU_T/2024/4087/akt.pdf")
    assert join(page, "3") == f"{ROOT}/3"
    assert join(page, "mailto:x@y.pl") == ""


def test_what_counts_as_a_decision():
    assert is_document("https://warszawa.kbw.gov.pl/uploaded_files/1719448590_x.pdf")
    assert is_document("https://bielsko-biala.kbw.gov.pl/uploaded_files/1_x.docx")
    assert is_document(
        "http://edziennik.kielce.uw.gov.pl/GetActPdf.ashx?year=2019&position=1523"
    )
    assert not is_document("http://edziennik.poznan.uw.gov.pl/")
    assert not is_document(f"{ROOT}/rada-miejska-w-busku-zdroju-okreg-wyborczy-nr-2")


def test_the_running_terms_pages_are_read_again_each_week():
    monday = page_file("kielce", "2024-2029", ROOT, date(2026, 11, 30))
    sunday = page_file("kielce", "2024-2029", ROOT, date(2026, 12, 6))
    next_week = page_file("kielce", "2024-2029", ROOT, date(2026, 12, 7))
    assert monday.filename == sunday.filename != next_week.filename
    ended = page_file("kielce", "2018-2024", ROOT, date(2026, 11, 30))
    assert "w" not in ended.filename.rsplit("_", 1)[-1]


class Pages(MockIO):
    """Serves pages and decisions by url; anything else is a page gone."""

    def __init__(self, by_url: dict[str, str]):
        super().__init__()
        self.by_url = by_url

    def read_data(self, fs) -> File:
        if fs.url not in self.by_url:
            raise FileNotFoundError(fs.url)
        return MockFile(self.by_url[fs.url].encode())


class Ctx:
    def __init__(self, io):
        self.io = io


def test_walk_follows_the_section_and_reads_its_decisions():
    child = (
        f"{ROOT}/rada-miejska-w-busku-zdroju-okreg-wyborczy-nr-2-2024-11-08-2024-12-11"
    )
    decision = "https://edziennik.kielce.uw.gov.pl/WDU_T/2024/4087/akt.pdf"
    io = Pages(
        {
            ROOT: (
                f'<h1>Zmiany w składach</h1><a href="{child}">Busko</a>'
                '<a href="/aktualnosci">x</a>'
            ),
            child: f'<h1>Busko</h1><a href="{decision}">Postanowienie - ŚWIERSZCZ</a>',
            decision: "POSTANOWIENIE NR 402/2024 …",
        }
    )
    section = walk(cast(Context, Ctx(io)), "kielce", "2024-2029", date(2026, 11, 30))
    assert [page.url for page in section.pages] == [ROOT, child]
    assert section.documents == {decision: "POSTANOWIENIE NR 402/2024 …"}
    assert section.pages[1].title == "Busko"
    assert document_file(decision).filename.startswith("kbw_doc_")


def test_a_decisions_own_page_outside_the_section_is_read_not_walked():
    # Wrocław's way: the section lists „/aktualnosci/postanowienia/…” pages.
    news = (
        "https://wroclaw.kbw.gov.pl/aktualnosci/postanowienia/"
        "postanowienie-nr-11152024-komisarza-wyborczego-we-wroclawiu-ii"
    )
    pdf = (
        "https://wroclaw.kbw.gov.pl/uploaded_files/1722912341_postanowienie-nr-1115.pdf"
    )
    root = ROOT.replace("kielce", "wroclaw")
    io = Pages(
        {
            root: f'<h1>Zmiany</h1><a href="{news}">Postanowienie nr 1115/2024</a>',
            news: (
                f'<h1>Postanowienie nr 1115/2024</h1><a href="{pdf}">pdf</a>'
                '<a href="/aktualnosci/postanowienia/inne">dalej</a>'
            ),
            pdf: "POSTANOWIENIE NR 1115/2024 …",
        }
    )
    section = walk(cast(Context, Ctx(io)), "wroclaw", "2024-2029", date(2026, 11, 30))
    assert [page.url for page in section.pages] == [root, news]
    assert section.documents[pdf] == "POSTANOWIENIE NR 1115/2024 …"
    # Its own text is a decision too; the link it has to the news list is not walked.
    assert "Postanowienie nr 1115/2024" in section.documents[news]
