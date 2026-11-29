"""Walking each delegatura's „zmiany w składach” for the decisions it links.

A term's section is a page, sometimes paged („…/zmiany-w-skladach/2”), with a
table, links to a page per change, or links straight to the decisions; the
pages under it link the decisions, as PDFs, Word files or acts of the
Dziennik Urzędowy. This walks every page under the section's path and keeps
every document they link, as text (`stores.kbw`).

The running term's pages are read again each week, under a name with the
week in it, since a delegatura adds its changes to them as the decisions
come; an ended term's pages and every decision are read once.
"""

import concurrent.futures
import hashlib
import re
from dataclasses import dataclass, field
from datetime import date
from html import unescape

from scrapers.kbw.delegatury import (
    CURRENT_TERM,
    DELEGATURY,
    TERMS,
    host,
    section_path,
    section_url,
)
from scrapers.stores import Context
from scrapers.stores.file import DownloadableFile

#: The most pages one term's section is walked to: Wałbrzych's largest has 137.
MAX_PAGES = 400
_FILE = re.compile(r"\.(pdf|docx?|rtf|odt)$", re.I)
#: The voivodeships' Dzienniki Urzędowe, where several delegatury link the
#: decision itself.
_JOURNAL = re.compile(r"(edzienni|dziennik|duwo\.)", re.I)
_ANCHOR = re.compile(r'(?is)<a\b[^>]*href="([^"]+)"[^>]*>(.*?)</a>')


@dataclass
class Page:
    url: str
    content: str

    @property
    def title(self) -> str:
        found = re.search(r"(?is)<h1[^>]*>(.*?)</h1>", self.content)
        return (
            re.sub(
                r"\s+", " ", unescape(re.sub(r"<[^>]+>", " ", found.group(1)))
            ).strip()
            if found
            else ""
        )


@dataclass
class Section:
    delegatura: str
    term: str
    pages: list[Page] = field(default_factory=list)
    #: Each decision's url and its text.
    documents: dict[str, str] = field(default_factory=dict)
    #: The urls that could not be read this run, and why.
    failed: dict[str, str] = field(default_factory=dict)

    @property
    def woj(self) -> str:
        return DELEGATURY[self.delegatura]

    @property
    def year(self) -> int:
        return TERMS[self.term]


def _key(url: str, length: int) -> str:
    return hashlib.sha1(url.encode()).hexdigest()[:length]


def _week(today: date) -> str:
    year, week, _ = today.isocalendar()
    return f"{year}w{week:02d}"


def page_file(
    delegatura: str, term: str, url: str, today: date, *, settled: bool = False
) -> DownloadableFile:
    """A page of the section; `settled` for one that is a decision itself,
    which does not change once published."""
    dated = f"_{_week(today)}" if term == CURRENT_TERM and not settled else ""
    return DownloadableFile(
        url,
        f"kbw_{delegatura}_{term}_{_key(url, 12)}{dated}.txt",
        complex_download="kbw_page",
    )


def document_file(url: str) -> DownloadableFile:
    return DownloadableFile(
        url, f"kbw_doc_{_key(url, 16)}.txt", complex_download="kbw_document"
    )


_URL = re.compile(r"^(https?)://([^/?#]+)([^?#]*)")


def split(url: str) -> tuple[str, str, str]:
    """A url's scheme, host and path; empty for anything but http(s)."""
    found = _URL.match(url)
    return (
        (found.group(1), found.group(2).lower(), found.group(3))
        if found
        else ("", "", "")
    )


def join(base: str, href: str) -> str:
    """`href` read from the page at `base`, without its fragment. The
    delegatury's sites write links whole or from the root of the host."""
    href = href.strip().split("#")[0]
    scheme, netloc, path = split(base)
    if re.match(r"^https?://", href):
        return href
    if href.startswith("//"):
        return f"{scheme}:{href}"
    if href.startswith("/"):
        return f"{scheme}://{netloc}{href}"
    if not href or re.match(r"^[a-z]+:", href):
        return ""
    return f"{scheme}://{netloc}{path.rsplit('/', 1)[0]}/{href}"


#: A page of the delegatura's own outside the section that is one decision:
#: Wrocław lists its changes as links to „/aktualnosci/postanowienia/
#: postanowienie-nr-…”, each linking the PDF.
_DECISION_PAGE = re.compile(
    r"(postanowieni|uchwal|obwieszczeni|wygasni|wygasz|obsadzeni|wstapieni)", re.I
)


def is_document(url: str) -> bool:
    _, netloc, path = split(url)
    if _FILE.search(path) or "uploaded_files" in path:
        return True
    return bool(_JOURNAL.search(netloc)) and path not in ("", "/")


def links(content: str, base: str) -> list[str]:
    out = []
    for href, _ in _ANCHOR.findall(content):
        absolute = join(base, unescape(href))
        if absolute.startswith("http"):
            out.append(absolute)
    return out


def walk(ctx: Context, delegatura: str, term: str, today: date) -> Section:
    """One term's section of one delegatura: its pages, and the text of every
    decision they link."""
    section = Section(delegatura, term)
    root = section_url(delegatura, term)
    prefix = section_path(term) + "/"
    queue, seen = [root], {root}
    documents: list[str] = []
    decisions: list[str] = []
    while queue and len(section.pages) < MAX_PAGES:
        url = queue.pop(0)
        try:
            content = ctx.io.read_data(
                page_file(delegatura, term, url, today)
            ).read_string()
        except Exception as error:  # noqa: BLE001 - one page lost, not the walk
            section.failed[url] = str(error)[:200]
            continue
        if not content and url == root:
            break
        section.pages.append(Page(url, content))
        for link in links(content, url):
            _, netloc, path = split(link)
            if is_document(link):
                if link not in documents:
                    documents.append(link)
            elif netloc != host(delegatura) or link in seen:
                continue
            elif path.startswith(prefix):
                seen.add(link)
                queue.append(link)
            elif _DECISION_PAGE.search(path.rsplit("/", 1)[-1]):
                seen.add(link)
                decisions.append(link)
    # A decision's own page: read for the files it links and for its own text,
    # never walked further.
    for url in decisions:
        try:
            content = ctx.io.read_data(
                page_file(delegatura, term, url, today, settled=True)
            ).read_string()
        except Exception as error:  # noqa: BLE001 - one page lost, not the walk
            section.failed[url] = str(error)[:200]
            continue
        section.pages.append(Page(url, content))
        section.documents[url] = re.sub(r"<[^>]+>", " ", unescape(content))
        for link in links(content, url):
            if is_document(link) and link not in documents:
                documents.append(link)
    for url in documents:
        try:
            section.documents[url] = ctx.io.read_data(document_file(url)).read_string()
        except Exception as error:  # noqa: BLE001 - a scan left for later OCR, a host down
            section.failed[url] = str(error)[:200]
    return section


def crawl(ctx: Context, today: date | None = None) -> list[Section]:
    """Every delegatura's sections of the terms read, a thread to each
    delegatura; `stores.kbw` keeps each host to its pace."""
    day = today or date.today()

    def delegatura_sections(delegatura: str) -> list[Section]:
        return [walk(ctx, delegatura, term, day) for term in TERMS]

    with concurrent.futures.ThreadPoolExecutor(max_workers=len(DELEGATURY)) as pool:
        return [
            section
            for sections in pool.map(delegatura_sections, DELEGATURY)
            for section in sections
        ]
