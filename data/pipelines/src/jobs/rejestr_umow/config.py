"""The settings of the rejestrumow.gov.pl scraper, all in one place."""
from __future__ import annotations

import os
from pathlib import Path

# --- API ---------------------------------------------------------------------
BASE_URL = "https://rejestrumow.gov.pl"
SEARCH_PATH = "/api-dp/v1/agreements/search"      # POST
DETAILS_PATH = "/api-dp/v1/agreement"             # GET /{idUmowy}

# --- HTTP client -------------------------------------------------------------
USER_AGENT = (
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) "
    "AppleWebKit/537.36 (KHTML, like Gecko) "
    "Chrome/125.0.0.0 Safari/537.36 rejestrumow-scraper/1.0"
)
PAGE_SIZE = 50            # contracts on a page of the search
SEARCH_BATCH_SIZE = 500   # search results written in one query
DETAILS_BATCH_SIZE = 100  # contracts whose details go in one transaction
THROTTLE_SECONDS = 0.3    # pause between requests, out of courtesy to the CDN
MAX_RETRIES = 5           # attempts on a 429, a 5xx or a network error
BACKOFF_BASE = 1.0        # first pause of the backoff, in seconds
REQUEST_TIMEOUT = 30      # timeout of one request, in seconds

# --- Output ------------------------------------------------------------------
DATA_DIR = Path(__file__).resolve().parent / "data"

# --- Database (the SQL backend) ----------------------------------------------
# A PostgreSQL DSN, by default the local `rejestr_umow` database the scripts in
# `sql/` make. Host and user come from the environment (DATABASE_URL, or the
# standard PGHOST, PGUSER...) and the password from ~/.pgpass; none of them
# belongs in the repository.
DATABASE_URL = os.getenv("DATABASE_URL", "postgresql:///rejestr_umow")
