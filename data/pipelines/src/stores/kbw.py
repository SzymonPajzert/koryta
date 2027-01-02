"""Fetching KBW's „zmiany w składach”, kept small: a page as the part of it
that says something, a decision as its text.

The delegatury's pages are a site's chrome around a table or a list of links,
and their decisions are PDFs, a third of them scans; Bielsko-Biała and Kraków
post Word files and RTF too. What `scrapers.kbw` reads from all of them is
text, so that is what `downloaded/` keeps: a page's headings, tables and
links, a document's text, read by OCR where the PDF has no text layer. Each
host is asked once every `PAUSE` seconds whatever thread asks, and for nothing
more in the run once it has stopped answering.

OCR is the slow part: 7 seconds a scan on a desktop, about twice that on the
night's machine, whose uploads have to begin by 06:30. A run reads at most
`ocr_budget()` scans, a quarter of an hour there, and keeps the rest of them raw
beside the cache, so the next run neither downloads them again nor waits for
them all.
"""

import argparse
import html
import io
import re
import threading
import time
import urllib.parse
import zipfile
from collections import defaultdict
from functools import cache
from pathlib import Path
from typing import Callable

import requests

USER_AGENT = "koryta.pl-pipeline/1.0 (https://github.com/SzymonPajzert/koryta)"
#: Seconds between two requests to one host.
PAUSE = 0.5
#: Pages of a scan read by OCR.
OCR_PAGES = 3
_TRIES = 3
#: Seconds to connect, and to wait for an answer once connected.
_TIMEOUT = (10, 60)
#: How many urls in a row a host may leave unanswered. Each costs half a minute
#: or more, and one Dziennik Urzędowy has 165 decisions: a host the night's
#: machine cannot reach would hold the whole night up.
SILENT_AFTER = 3

_guard = threading.Lock()
_host_locks: dict[str, threading.Lock] = defaultdict(threading.Lock)
_last_asked: dict[str, float] = {}
#: The urls in a row left unanswered, by scheme and host.
_silent: dict[str, int] = defaultdict(int)
_ocr_lock = threading.Lock()
_ocr_done = 0
_engine = None


class Deferred(Exception):
    """A scan left for a later run's OCR; its bytes are kept raw meanwhile."""


class Silent(requests.ConnectionError):
    """A host that has stopped answering; what it has waits for a later run."""


@cache
def ocr_budget() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument(
        "--kbw-ocr-max",
        type=int,
        default=60,
        help="KbwMandateChanges: at most this many scanned decisions read by "
        "OCR in one run (default 60); the rest wait for the next run.",
    )
    return parser.parse_known_args()[0].kbw_ocr_max


def _get(url: str) -> bytes:
    """One url's body, tried `_TRIES` times; b"" for a page the host says is
    gone."""
    for attempt in range(_TRIES):
        try:
            response = requests.get(
                url, headers={"User-Agent": USER_AGENT}, timeout=_TIMEOUT
            )
            if response.status_code in (404, 410):
                return b""
            response.raise_for_status()
            return response.content
        except (requests.ConnectionError, requests.Timeout):
            if attempt == _TRIES - 1:
                raise
            time.sleep(2 * (attempt + 1))
    return b""


def _ask(url: str) -> bytes:
    """`_get`, for as long as the host answers over the url's scheme."""
    scheme, host, *_ = urllib.parse.urlparse(url)
    door = f"{scheme}://{host}"
    if _silent[door] >= SILENT_AFTER:
        raise Silent(f"{door} has stopped answering")
    try:
        body = _get(url)
    except (requests.ConnectionError, requests.Timeout):
        _silent[door] += 1
        raise
    _silent[door] = 0
    return body


def fetch(url: str) -> bytes:
    """The body at `url`, `PAUSE` after the last request to its host; b"" for
    a page the host says is gone.

    A link written as http:// is asked over https:// first: the Dziennik
    Urzędowy of Śląsk answers https at once and lets port 80 hang, which cost
    three minutes a decision on 2026-11-29."""
    host = urllib.parse.urlparse(url).netloc
    with _guard:
        lock = _host_locks[host]
    with lock:
        wait = _last_asked.get(host, 0.0) + PAUSE - time.monotonic()
        if wait > 0:
            time.sleep(wait)
        try:
            if url.startswith("http://"):
                try:
                    secure = _ask("https://" + url[len("http://") :])
                    if secure:
                        return secure
                except requests.RequestException:
                    pass
            return _ask(url)
        finally:
            _last_asked[host] = time.monotonic()


_DROP = re.compile(r"(?is)<(script|style|noscript|svg|nav|footer|form)\b.*?</\1>")
_KEPT = frozenset(
    {
        "table",
        "thead",
        "tbody",
        "tr",
        "td",
        "th",
        "a",
        "h1",
        "h2",
        "h3",
        "br",
        "p",
        "li",
    }
)
_TAG = re.compile(r"<(/?)(\w+)")
_ATTRIBUTE = re.compile(r'(?i)\b(?:href|rowspan|colspan)\s*=\s*"[^"]*"')


def _kept(match: re.Match[str]) -> str:
    """A tag `page_content` keeps, with only the attributes it reads; a space
    for any other."""
    tag = match.group(0)
    name = _TAG.match(tag)
    if not name or name.group(2).lower() not in _KEPT:
        return " "
    if name.group(1):
        return f"</{name.group(2).lower()}>"
    attributes = " ".join(m.group(0) for m in _ATTRIBUTE.finditer(tag))
    return f"<{name.group(2).lower()}{' ' + attributes if attributes else ''}>"


def page_content(raw: bytes) -> str:
    """A page's headings, tables and links, without its site's chrome or its
    revision log („Rejestr zmian”)."""
    text = raw.decode("utf-8", "replace")
    start = text.find('<main class="page_content"')
    # The menu of the whole site comes first in it; the page starts at its title.
    title = text.find("<h1", max(start, 0))
    end = text.find('class="changes"')
    end = text.rfind("<", 0, end) if end > 0 else len(text)
    text = text[title if title >= 0 else max(start, 0) : end]
    text = re.sub(r"<[^>]+>", _kept, _DROP.sub(" ", text))
    return re.sub(r"[ \t\r\f\v]+", " ", re.sub(r"\n\s*\n+", "\n", text)).strip()


def _ocr(data: bytes) -> str:
    """The text OCR reads off a scan's first pages."""
    global _engine
    import pypdfium2 as pdfium  # noqa: PLC0415 - a model loads with it
    from rapidocr_onnxruntime import RapidOCR  # noqa: PLC0415

    with _ocr_lock:
        if _engine is None:
            _engine = RapidOCR(
                use_cls=False, intra_op_num_threads=2, inter_op_num_threads=1
            )
        parts = []
        document = pdfium.PdfDocument(data)
        try:
            for index in range(min(len(document), OCR_PAGES)):
                lines, _ = _engine(document[index].render(scale=2.5).to_pil())
                parts.append(" ".join(str(line[1]) for line in lines or []))
        finally:
            document.close()
        return "\n\f\n".join(parts)


def _pdf_text(data: bytes) -> str | None:
    """A PDF's text layer, or None where it has none to speak of."""
    import pymupdf  # noqa: PLC0415

    with pymupdf.open(stream=data, filetype="pdf") as document:
        pages = len(document)
        text = "\n".join(page.get_text() for page in document)
    return text if pages and len(text.strip()) >= 100 else None


def _docx_text(data: bytes) -> str:
    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        xml = archive.read("word/document.xml").decode("utf-8", "replace")
    xml = re.sub(r"</w:p>|<w:tab/>|<w:br/>", "\n", xml)
    return html.unescape(re.sub(r"<[^>]+>", "", xml))


def _rtf_text(data: bytes) -> str:
    text = data.decode("latin-1", "replace")
    text = re.sub(
        r"\\'([0-9a-f]{2})",
        lambda m: bytes([int(m.group(1), 16)]).decode("cp1250", "replace"),
        text,
    )
    text = re.sub(r"\\u(-?\d+)\??", lambda m: chr(int(m.group(1)) % 65536), text)
    text = re.sub(r"\\par[d]?|\\line", "\n", text)
    return re.sub(r"\\[a-z]+-?\d* ?|[{}]", "", text)


def _doc_text(data: bytes) -> str:
    """The runs of text in a Word 97 file: its body is UTF-16 or cp1250."""
    wide = re.findall(rb"(?:[\x20-\x7e\xa0-\xff][\x00\x01]){4,}", data)
    narrow = re.findall(rb"[\x20-\x7e\xa0-\xff\n\r\t]{8,}", data)
    if sum(map(len, wide)) > sum(map(len, narrow)):
        return "\n".join(part.decode("utf-16-le", "replace") for part in wide)
    return "\n".join(part.decode("cp1250", "replace") for part in narrow)


def document_text(data: bytes) -> str | None:
    """A decision's text, whatever file it came in; None for a scan."""
    if data[:4] == b"%PDF":
        return _pdf_text(data)
    if data[:2] == b"PK":
        return _docx_text(data)
    if data[:5] == b"{\\rtf":
        return _rtf_text(data)
    if data[:8] == b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1":
        return _doc_text(data)
    if b"<html" in data[:4000].lower() or b"<!doctype" in data[:4000].lower():
        return page_content(data)
    return data.decode("utf-8", "replace")


def page(url: str) -> Callable[[Path], Path]:
    def write(destination: Path) -> Path:
        destination.write_text(page_content(fetch(url)), encoding="utf-8")
        return destination

    return write


def document(url: str) -> Callable[[Path], Path]:
    """A decision's text, OCR'd within this run's budget where it is a scan."""

    def write(destination: Path) -> Path:
        global _ocr_done
        raw = destination.with_suffix(".raw")
        data = raw.read_bytes() if raw.exists() else fetch(url)
        text = document_text(data) if data else ""
        if text is None:
            with _guard:
                allowed = _ocr_done < ocr_budget()
                _ocr_done += allowed
            if not allowed:
                raw.write_bytes(data)
                raise Deferred(url)
            text = _ocr(data)
        destination.write_text(text, encoding="utf-8")
        raw.unlink(missing_ok=True)
        return destination

    return write


#: The downloads `stores.download.FileSource` hands a url to, by the name a
#: `DownloadableFile` gives as `complex_download`.
DOWNLOADERS: dict[str, Callable[[str], Callable[[Path], Path]]] = {
    "kbw_page": page,
    "kbw_document": document,
}
