"""One contract's details."""
from __future__ import annotations

import logging
from typing import Optional

import requests

from jobs.rejestr_umow.scraper.client import ApiClient
from jobs.rejestr_umow.scraper.models import AgreementDetails

log = logging.getLogger(__name__)


def fetch_details(client: ApiClient, id_umowy: str) -> Optional[AgreementDetails]:
    """The contract's details, or None where there is no such contract (404)."""
    try:
        raw = client.get_details(id_umowy)
    except requests.HTTPError as exc:
        status = exc.response.status_code if exc.response is not None else None
        if status == 404:
            log.warning("Contract %s does not exist (404), skipping it", id_umowy)
            return None
        raise
    log.info("Contract %s: details fetched", id_umowy)
    return AgreementDetails.from_dict(raw)
