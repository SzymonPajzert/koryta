-- pg_restore runs with an empty search_path, and the generated search
-- columns of `nodes` (0101_a_search.sql) call SQL functions whose bodies
-- named the other search functions without a schema: the restore failed on
-- `search_town_at(text, text) does not exist`, and with it `nodes` and
-- everything on it. The same bodies, every call to our own functions
-- qualified. Not `SET search_path` on the functions: that keeps the planner
-- from inlining them.
CREATE OR REPLACE FUNCTION search_words(name text, type text) RETURNS text
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT public.search_parts(called, called LIKE '% %')
  FROM (SELECT public.search_text(CASE WHEN public.search_town_at(name, type) > 0
          THEN left(name, public.search_town_at(name, type) - 1) ELSE name END)
        AS called) AS c
$$;

CREATE OR REPLACE FUNCTION search_town(name text, type text) RETURNS text
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT CASE WHEN public.search_town_at(name, type) > 0
    THEN public.search_parts(public.search_text((regexp_match(name,
      '\(([^()]*[[:lower:]][^()]*)\)[[:space:]]*$'))[1]), true)
    ELSE ' ' END
$$;
