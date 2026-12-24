"""The SQL backend: `_parse_date` alone, and the repository on a temporary
PostgreSQL (pytest-postgresql, as in `scrapers/article/conftest.py`), a fresh
database with the schema of `sql/02_schema.sql` for each test."""

from datetime import date
from pathlib import Path

import pytest

from jobs.rejestr_umow.scraper.models import AgreementDetails, AgreementSearchResult
from jobs.rejestr_umow.scraper.storage.sql_repo import (
    SqlAgreementRepository,
    _parse_date,
)

SCHEMA_SQL = Path(__file__).resolve().parent.parent / "sql" / "02_schema.sql"


# --- _parse_date -------------------------------------------------------------

def test_parse_date_valid():
    assert _parse_date("17.07.2026") == date(2026, 7, 17)


def test_parse_date_none():
    assert _parse_date(None) is None
    assert _parse_date("") is None


def test_parse_date_invalid():
    assert _parse_date("2026-07-17") is None
    assert _parse_date("22 dni") is None


# --- SqlAgreementRepository --------------------------------------------------

@pytest.fixture()
def repo(postgresql):
    """A repository on a fresh database with the schema of `sql/02_schema.sql`."""
    with postgresql.cursor() as cur:
        cur.execute(SCHEMA_SQL.read_text(encoding="utf-8"))
    postgresql.commit()

    r = SqlAgreementRepository(dsn=postgresql.info.dsn)
    yield r
    r.close()


def test_search_roundtrip(repo, search_response):
    result = AgreementSearchResult.from_dict(search_response["content"][0])
    repo.save_search_result(result)

    ids = list(repo.iter_search_ids())
    assert result.id_umowy in ids
    # stored again, it is still there once
    repo.save_search_result(result)
    assert list(repo.iter_search_ids()).count(result.id_umowy) == 1


def test_save_search_results_batch(repo, search_response):
    base = search_response["content"][0]
    # three contracts in one batch, one INSERT
    batch = [
        AgreementSearchResult.from_dict(
            {**base, "idUmowy": f"00000000-0000-0000-0000-{i:012d}"}
        )
        for i in range(1, 4)
    ]
    repo.save_search_results(batch)
    ids = list(repo.iter_search_ids())
    assert all(r.id_umowy in ids for r in batch)
    assert len(ids) == 3

    # the batch again adds no row
    repo.save_search_results(batch)
    assert len(list(repo.iter_search_ids())) == 3

    # an empty batch does nothing
    repo.save_search_results([])
    assert len(list(repo.iter_search_ids())) == 3


def test_details_roundtrip_and_idempotency(repo, details_response):
    details = AgreementDetails.from_dict(details_response)
    assert repo.exists_details(details.id_umowy) is False

    repo.save_details(details)
    assert repo.exists_details(details.id_umowy) is True

    parties = len(details.strony_umowy)
    # stored again, it adds no strona_umowy row
    repo.save_details(details)
    with repo._conn.cursor() as cur:
        cur.execute(
            "SELECT count(*) FROM strona_umowy WHERE id_umowy = %s",
            (details.id_umowy,),
        )
        assert cur.fetchone()[0] == parties


def test_save_details_many_batch(repo, details_response):
    base = details_response
    # three contracts in one batch, one transaction
    batch = [
        AgreementDetails.from_dict(
            {**base, "idUmowy": f"00000000-0000-0000-0000-{i:012d}"}
        )
        for i in range(1, 4)
    ]
    repo.save_details_many(batch)
    assert all(repo.exists_details(d.id_umowy) for d in batch)

    # each contract has its own strona_umowy rows
    parties = len(batch[0].strony_umowy)
    with repo._conn.cursor() as cur:
        for d in batch:
            cur.execute(
                "SELECT count(*) FROM strona_umowy WHERE id_umowy = %s",
                (d.id_umowy,),
            )
            assert cur.fetchone()[0] == parties

    # the batch again adds no strona_umowy row
    repo.save_details_many(batch)
    with repo._conn.cursor() as cur:
        cur.execute(
            "SELECT count(*) FROM strona_umowy WHERE id_umowy = ANY(%s::uuid[])",
            ([d.id_umowy for d in batch],),
        )
        assert cur.fetchone()[0] == parties * len(batch)

    # an empty batch does nothing
    repo.save_details_many([])


def test_pending_ids(repo, search_response, details_response):
    search = AgreementSearchResult.from_dict(search_response["content"][0])
    repo.save_search_result(search)

    # without its details it waits for them
    assert search.id_umowy in list(repo.iter_pending_ids())

    # with them it no longer does
    repo.save_details(AgreementDetails.from_dict(details_response))
    assert search.id_umowy not in list(repo.iter_pending_ids())


def test_mark_details_failed_excludes_from_pending(repo, search_response):
    search = AgreementSearchResult.from_dict(search_response["content"][0])
    repo.save_search_result(search)
    assert search.id_umowy in list(repo.iter_pending_ids())

    # marked as impossible to fetch, it waits no longer
    repo.mark_details_failed(search.id_umowy, "HTTP 500 on all 5 attempts")
    assert search.id_umowy not in list(repo.iter_pending_ids())

    # and its row says so, with the error
    with repo._conn.cursor() as cur:
        cur.execute(
            "SELECT detale_niedostepne, detale_blad, detale_niedostepne_od "
            "FROM wynik_wyszukiwania WHERE id_umowy = %s",
            (search.id_umowy,),
        )
        unavailable, error, since = cur.fetchone()
        assert unavailable is True
        assert error == "HTTP 500 on all 5 attempts"
        assert since is not None
