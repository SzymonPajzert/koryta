"""The contract search, page by page."""
from __future__ import annotations

import logging
from typing import Any, Iterator, Optional

from jobs.rejestr_umow import config
from jobs.rejestr_umow.scraper.client import ApiClient
from jobs.rejestr_umow.scraper.models import AgreementSearchResult, SearchPage

log = logging.getLogger(__name__)


def iter_search_results(
    client: ApiClient,
    *,
    page_size: int = config.PAGE_SIZE,
    filters: Optional[dict[str, Any]] = None,
    sort_key: Optional[str] = None,
    start_offset: int = 0,
    max_records: Optional[int] = None,
) -> Iterator[AgreementSearchResult]:
    """Every contract the search gives, paging along `offset` until
    `total_elements`, an empty page or `max_records`."""
    offset = start_offset
    yielded = 0

    first = client.post_search(offset, page_size, filters, sort_key)
    page = SearchPage.from_dict(first)
    total = page.total_elements
    log.info("Search: %d contracts in the register", total)

    while True:
        if not page.content:
            break

        for item in page.content:
            yield item
            yielded += 1
            if max_records is not None and yielded >= max_records:
                log.info("Reached --max-records=%d", max_records)
                return

        offset += page_size
        if offset >= total:
            break

        raw = client.post_search(offset, page_size, filters, sort_key)
        page = SearchPage.from_dict(raw)
        # Contracts are added all the time, so the total may grow as we go.
        total = max(total, page.total_elements)
