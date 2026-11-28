-- How many people each party and category on the search box's empty menu
-- finds, which orders the menu (decision on 2026-11-28): the night's count,
-- as /api/stats/database's census (0606), written by recountBatch and read
-- by /api/stats/searchEntries in one row. Counted the way /eksploruj/tabela
-- counts a logged out reader's rows for the filter: published people by the
-- parties stored on them, and by the categories of the live places their
-- published ties reach (node_categories), each person once per entry.
--
-- Not kept by the writes: the parties need every published person read,
-- 0.27 s at x10, which no single write should pay, and the menu only orders
-- by the counts and shows none.

CREATE TABLE search_entry_counts (
  id     boolean PRIMARY KEY DEFAULT true CHECK (id),
  counts jsonb NOT NULL,
  at     timestamptz NOT NULL
);

-- { parties: { <party>: n }, categories: { <category>: n } }, every entry
-- of the menu present: the parties of shared/misc.ts `parties` and the
-- categories of shared/companyCategories.ts (tests/server/db/
-- searchEntryCounts.pg.test.ts holds the two lists to those).
CREATE FUNCTION search_entry_count_rows() RETURNS jsonb
LANGUAGE sql STABLE PARALLEL SAFE AS $$
  WITH party_names(name) AS (VALUES ('PO'), ('PiS'), ('PSL'), ('Polska 2050'),
      ('Nowa Lewica'), ('SLD'), ('Konfederacja'), ('Razem'), ('Nowoczesna'),
      ('Bezpartyjni Samorządowcy'), ('Inne')),
    category_names(name) AS (VALUES ('szpitale'), ('przychodnie'), ('wodociagi'),
      ('cieplownictwo'), ('energetyka'), ('odpady'), ('koleje'),
      ('komunikacja-miejska'), ('sport'), ('obronnosc'), ('skarb-panstwa'),
      ('w-likwidacji'), ('w-upadlosci')),
    party_people AS (
      SELECT p.name, count(*) AS n
      FROM public.nodes n
      CROSS JOIN LATERAL (
        SELECT DISTINCT v.elem #>> '{}' AS name FROM public.js_values(n.data -> 'parties') v
        WHERE jsonb_typeof(v.elem) = 'string') p
      WHERE n.type = 'person' AND n.is_approved
      GROUP BY p.name),
    category_people AS (
      SELECT c.category AS name, count(*) AS n FROM public.node_categories c
      WHERE c.type = 'person' AND c.is_approved AND c.in_approved
      GROUP BY c.category)
  SELECT jsonb_build_object(
    'parties', (SELECT jsonb_object_agg(x.name, coalesce(p.n, 0))
      FROM party_names x LEFT JOIN party_people p ON p.name = x.name),
    'categories', (SELECT jsonb_object_agg(x.name, coalesce(c.n, 0))
      FROM category_names x LEFT JOIN category_people c ON c.name = x.name))
$$;

-- Without JIT: 0.33 s with it at x10, 0.27 s without.
CREATE FUNCTION refresh_search_entry_counts() RETURNS void
LANGUAGE sql SET jit = off AS $$
  INSERT INTO public.search_entry_counts (counts, at)
  VALUES (public.search_entry_count_rows(), now())
  ON CONFLICT (id) DO UPDATE SET counts = excluded.counts, at = excluded.at
$$;

SELECT refresh_search_entry_counts();
