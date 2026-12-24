"""A run: the search, then the details, stored as they come, so that the next
run carries on where this one stopped."""
from __future__ import annotations

import itertools
import logging
from typing import Any, Optional

from jobs.rejestr_umow import config
from jobs.rejestr_umow.scraper.client import ApiClient, ApiError
from jobs.rejestr_umow.scraper.details import fetch_details
from jobs.rejestr_umow.scraper.search import iter_search_results
from jobs.rejestr_umow.scraper.storage.base import AgreementRepository

log = logging.getLogger(__name__)


def run_search(
    client: ApiClient,
    repo: AgreementRepository,
    *,
    page_size: int = config.PAGE_SIZE,
    filters: Optional[dict[str, Any]] = None,
    sort_key: Optional[str] = None,
    start_offset: int = 0,
    max_records: Optional[int] = None,
    stop_on_existing: bool = False,
    batch_size: int = config.SEARCH_BATCH_SIZE,
) -> int:
    """Step A: fetch and store the list of contracts. Returns how many it stored.

    They are written `batch_size` at a time (`save_search_results`), which for
    the database is one INSERT a batch.

    `stop_on_existing` (--incremental) stops at the first contract the
    repository has already: with the newest first, it has the rest too.
    """
    count = 0
    batch: list = []

    def flush() -> None:
        nonlocal count
        if not batch:
            return
        repo.save_search_results(batch)
        count += len(batch)
        batch.clear()
        log.info("Search: %d contracts stored", count)

    for result in iter_search_results(
        client,
        page_size=page_size,
        filters=filters,
        sort_key=sort_key,
        start_offset=start_offset,
        max_records=max_records,
    ):
        if stop_on_existing and repo.exists_search_result(result.id_umowy):
            flush()
            log.info(
                "Contract %s is stored already: ending the search "
                "(--incremental, %d new ones stored)",
                result.id_umowy, count,
            )
            break
        batch.append(result)
        if len(batch) >= batch_size:
            flush()
    else:
        flush()  # what is left, where nothing broke the loop

    log.info("Search done: %d contracts", count)
    return count


def run_details(
    client: ApiClient,
    repo: AgreementRepository,
    *,
    batch_size: int = config.DETAILS_BATCH_SIZE,
    max_details: Optional[int] = None,
) -> int:
    """Step B: fetch and store the details of the contracts that have none yet.
    Returns how many it fetched.

    They are written `batch_size` at a time (`save_details_many`), which for the
    database is one transaction a batch. With `max_details` the contracts past
    it wait for the next run.
    """
    pending_iter = repo.iter_pending_ids()
    if max_details is not None:
        pending_iter = itertools.islice(pending_iter, max_details)
    pending = list(pending_iter)
    total = len(pending)
    log.info("Details: %d contracts to fetch", total)

    fetched = 0
    batch: list = []

    def flush() -> None:
        nonlocal fetched
        if not batch:
            return
        repo.save_details_many(batch)
        fetched += len(batch)
        batch.clear()

    for i, id_umowy in enumerate(pending, start=1):
        try:
            details = fetch_details(client, id_umowy)
        except ApiError as e:
            # Every attempt failed: marked, so that no later run asks again.
            log.error(
                "Contract %s: no details, marking it unavailable: %s",
                id_umowy, e,
            )
            repo.mark_details_failed(id_umowy, str(e))
            continue
        if details is not None:
            batch.append(details)
            if len(batch) >= batch_size:
                flush()
        if i % 100 == 0 or i == total:
            log.info(
                "Details: %d/%d (%d stored, %d waiting for their batch)",
                i, total, fetched, len(batch),
            )
    flush()  # the last batch
    log.info("Details done: %d fetched", fetched)
    return fetched


def run(
    client: ApiClient,
    repo: AgreementRepository,
    *,
    do_search: bool = True,
    do_details: bool = True,
    page_size: int = config.PAGE_SIZE,
    filters: Optional[dict[str, Any]] = None,
    sort_key: Optional[str] = None,
    start_offset: int = 0,
    max_records: Optional[int] = None,
    stop_on_existing: bool = False,
    max_details: Optional[int] = None,
) -> None:
    if do_search:
        run_search(
            client,
            repo,
            page_size=page_size,
            filters=filters,
            sort_key=sort_key,
            start_offset=start_offset,
            max_records=max_records,
            stop_on_existing=stop_on_existing,
        )
    if do_details:
        run_details(client, repo, max_details=max_details)
