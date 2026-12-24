-- 03_roles.sql: the two roles, for the whole cluster.
--
-- Nobody logs in as either: a login is given one (GRANT rejestr_rw TO <login>).
-- Run again, the script changes nothing.

DO $$
BEGIN
    IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'rejestr_rw') THEN
        CREATE ROLE rejestr_rw NOLOGIN;
    END IF;

    IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'rejestr_ro') THEN
        CREATE ROLE rejestr_ro NOLOGIN;
    END IF;
END
$$;

COMMENT ON ROLE rejestr_rw IS 'Reads and writes the tables of rejestr_umow.';
COMMENT ON ROLE rejestr_ro IS 'Only reads the tables of rejestr_umow.';
