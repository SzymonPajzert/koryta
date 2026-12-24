# Rejestr Umów scraper

Collects public contracts from [rejestrumow.gov.pl](https://rejestrumow.gov.pl/):
the list of contracts, then the details of each. It writes to **PostgreSQL**, or
to **JSON** files with `--storage json`. `CruDump` (`scrapers/cru`) dumps a
mirror of the database it fills.

Not part of the nightly: run it by hand.

## Running it

From `data/pipelines`, in its environment (`uv sync`, then
`source .venv/bin/activate`):

```bash
python -m jobs.rejestr_umow.main --storage json --max-records 20    # a test with no database
python -m jobs.rejestr_umow.main --max-records 20                   # the same, into the database
python -m jobs.rejestr_umow.main                                    # the whole list, then the details
python -m jobs.rejestr_umow.main --incremental                      # only contracts newer than those stored
python -m jobs.rejestr_umow.main --details-only --max-details 500   # 500 of the details still missing
python -m jobs.rejestr_umow.main --from 2026-07-01 --to 2026-07-02  # those published on these days
```

`--help` lists every option. A run that was stopped can be started again: it
fetches only the details still missing. `--incremental` takes the API to give
the newest contracts first, so mind it beside `--sort-key`.

## The database

```bash
psql -f sql/01_database.sql                  # once: CREATE DATABASE has no IF NOT EXISTS
psql -d rejestr_umow -f sql/02_schema.sql    # wynik_wyszukiwania, umowa, strona_umowy
psql -d rejestr_umow -f sql/03_roles.sql     # rejestr_rw reads and writes, rejestr_ro only reads
psql -d rejestr_umow -f sql/04_grants.sql
psql -d rejestr_umow -c "CREATE ROLE scraper LOGIN;" -c "GRANT rejestr_rw TO scraper;"
export DATABASE_URL=postgresql://scraper@localhost:5432/rejestr_umow
```

The other scripts can be run again. `05_detale_niedostepne.sql` is a migration
for a database made before its columns were in `02_schema.sql`.

Set the login's password in psql (`\password scraper`) and keep it in
`~/.pgpass`, as the CRU mirror's is (`data/pipelines/README.md`): never in the
DSN, a flag or the repository. `--dsn` takes the DSN too.

```sql
-- how many contracts are listed, and how many have their details
SELECT (SELECT count(*) FROM wynik_wyszukiwania) AS listed,
       (SELECT count(*) FROM umowa) AS with_details;

-- the newest contracts with their parties
SELECT u.numer_umowy, u.status_umowy, u.wartosc_przedmiotu, s.nazwa, s.nip, s.wojewodztwo
FROM umowa u
JOIN strona_umowy s USING (id_umowy)
ORDER BY u.data_zawarcia_umowy DESC
LIMIT 20;
```

## The JSON files

`data/search_index.jsonl` has a contract a line, `data/details/{id_umowy}.json`
the details of one, and `data/details_failed.jsonl` those that could not be
fetched. `--data-dir` puts them elsewhere.

## The API

Read off the site as it works:

- `POST /api-dp/v1/agreements/search?offset=&limit=&sortKey=` takes the filters
  as JSON (`{}` for none) and answers with a page: `content[]`, `totalElements`
  and so on. Publication dates go in as
  `{"menuGlowne": {"dataPublikacjiOd": "2026.07.01", "dataPublikacjiDo": "2026.07.02"}}`.
- `GET /api-dp/v1/agreement/{idUmowy}` answers with one contract: its basic
  data, period, subject and value, and its parties with their addresses.

The site is behind Imperva's CDN: the client sends a `User-Agent`, pauses
between requests and backs off on a 429, a 5xx or a network error.

## The code

`main.py` is the command line, `config.py` the constants and
`scraper/runner.py` the run. A run knows only `AgreementRepository`
(`scraper/storage/base.py`), which the two backends implement.

`.venv/bin/pytest src/jobs/rejestr_umow` runs the tests. Those of the database
start a PostgreSQL of their own (pytest-postgresql) and need only its binaries
(`pg_ctl`).
