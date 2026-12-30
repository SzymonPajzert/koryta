"""Keeping the odpis PDFs, so a parse can be redone without a re-crawl.

The odpis pełny is the only uncensored source of names and PESELs in this
chain, it costs a request each, and until it was kept it was fetched, parsed in
memory and thrown away. That is the wrong thing to keep in RAM and drop from
storage, for one reason above all: **the parser has been wrong twice.**

A page footer split over two lines put its page count inside a person's name,
and the next person's ``L.p.`` counter was being appended to the previous
person's funkcja -- 533 of 1,782 people carried one. Both were found by looking
at the output, and fixing each meant re-fetching every document, because the
documents were gone. With them in the bucket a parser fix is a re-parse:
minutes, offline, and no load on a government service that nobody had to ask
for access to.

The same argument is why the api-krs scrape (`jobs.krs_scrape_free`) stores
every odpis rather than just the people it read out of one.

The bytes are filed as they came, under the name
`scrapers.krs.odpis_files.blob_name` gives them, and through a write that
raises when it does not land (`stores.storage.Client.create_object`): a crawler
that believed a lost upload would skip the company for good. Only the list of
entries at the head is read first, and only to say which of a body's two
registers to file (`stops_there`).
"""

import typing
from collections.abc import Callable, Sequence

from jobs.krs_odpis import search
from scrapers.krs import odpis_files, odpis_pdf
from scrapers.krs.odpis_people import stops_at_strike_off

#: Files `data` under a blob name, and raises if it cannot. `create_object` on
#: the crawl bucket in a real run.
Put = Callable[[str, bytes], typing.Any]


def stops_there(register: str, content: bytes) -> bool:
    """Whether this odpis stops where the body left its register
    (`stops_at_strike_off`). One that does not read says nothing: it is filed,
    and the pipelines report it."""
    if register != "P":
        return False
    try:
        entries = odpis_pdf.parse_entries(odpis_pdf.extract_head_text(content))
    except Exception:  # noqa: BLE001 - one unreadable PDF is not the run
        return False
    return stops_at_strike_off(register, [entry.description for entry in entries])


def fetch_and_store(
    krs: str,
    registers: Sequence[str],
    put: Put,
    day: str,
    full: bool = True,
    session: typing.Any | None = None,
    timeout: float = search.CRAWL_TIMEOUT,
) -> tuple[str, bytes] | None:
    """Ask each register in turn; file the first odpis served before returning it.

    One that stops where the body left the register of entrepreneurs gives way
    to the odpis of the register of associations, which has the body still and
    the whole of its history; it is filed only where that one has nothing.

    None when every register asked says the KRS is not in it. A register
    answering anything but a document or a "not here" raises
    `search.OdpisUnavailable`, and a dropped connection or one that answers
    nothing within `timeout` raises what `requests` raises: none of them is an
    answer about the company.
    """
    served: tuple[str, bytes] | None = None
    for register in registers:
        content = search.fetch_odpis_pdf(
            krs, register=register, full=full, session=session, timeout=timeout
        )
        if not content:
            continue
        served = register, content
        if not stops_there(register, content):
            break
    if served is not None:
        register, content = served
        put(odpis_files.blob_name(krs, register, day, full=full), content)
    return served
