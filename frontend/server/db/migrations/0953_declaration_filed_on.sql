-- The day a declaration was filed (`filedOn`, "..., dnia 29.02.2024 r."), as
-- the job read it off the page: what a birth date read on it is held against.
-- A typed column, so that the crops can be counted and listed by it without
-- reading the jsonb.

-- A stored day (`YYYY-MM-DD`) as a date; null for anything else. The ingest
-- takes only real days, so `make_date` never sees 31 February.
CREATE FUNCTION jsonb_day(value jsonb) RETURNS date
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT CASE
    WHEN jsonb_typeof(value) = 'string' AND value #>> '{}' ~ '^\d{4}-\d{2}-\d{2}$'
    THEN make_date(
      substr(value #>> '{}', 1, 4)::int,
      substr(value #>> '{}', 6, 2)::int,
      substr(value #>> '{}', 9, 2)::int)
  END
$$;

ALTER TABLE declaration_extracts
  ADD COLUMN filed_on date GENERATED ALWAYS AS (jsonb_day(data -> 'filedOn')) STORED;
