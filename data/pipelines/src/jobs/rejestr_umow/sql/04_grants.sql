-- 04_grants.sql: what the roles rejestr_rw and rejestr_ro may do.
--
--     psql -d rejestr_umow -f sql/04_grants.sql

-- --- Connecting -------------------------------------------------------------
GRANT CONNECT ON DATABASE rejestr_umow TO rejestr_rw, rejestr_ro;

-- --- The schema -------------------------------------------------------------
GRANT USAGE ON SCHEMA public TO rejestr_rw, rejestr_ro;

-- --- rejestr_rw: reads and writes -------------------------------------------
GRANT SELECT, INSERT, UPDATE, DELETE
    ON ALL TABLES IN SCHEMA public TO rejestr_rw;

-- the sequence behind strona_umowy's IDENTITY key, which an INSERT needs
GRANT USAGE, SELECT
    ON ALL SEQUENCES IN SCHEMA public TO rejestr_rw;

-- --- rejestr_ro: only reads -------------------------------------------------
GRANT SELECT
    ON ALL TABLES IN SCHEMA public TO rejestr_ro;

-- --- The same for tables and sequences made later ---------------------------
ALTER DEFAULT PRIVILEGES IN SCHEMA public
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO rejestr_rw;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
    GRANT USAGE, SELECT ON SEQUENCES TO rejestr_rw;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
    GRANT SELECT ON TABLES TO rejestr_ro;
