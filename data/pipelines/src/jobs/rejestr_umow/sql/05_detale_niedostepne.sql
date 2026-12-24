-- 05_detale_niedostepne.sql: a migration for databases older than these
-- columns, which 02_schema.sql now makes itself. They mark a contract whose
-- details failed on every attempt, so that no run asks for them again.
--
--     psql -d rejestr_umow -f sql/05_detale_niedostepne.sql

ALTER TABLE wynik_wyszukiwania
    ADD COLUMN IF NOT EXISTS detale_niedostepne     boolean     NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS detale_blad            text,
    ADD COLUMN IF NOT EXISTS detale_niedostepne_od  timestamptz;

COMMENT ON COLUMN wynik_wyszukiwania.detale_niedostepne IS
    'True where every attempt at the details failed; the details step skips it.';
