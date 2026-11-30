-- refresh_node_stats_for recounted the sectors of 200 people in 11.6 of its
-- 18.4 s at x50: the planner took `tied` for 246 thousand rows (the
-- categories of a place counted at 100 apiece; 369 in fact), and to join
-- them it scanned every node (2 million) and walked node_stats whole. The
-- same function, with the ids also on `nodes` and `node_stats`, so that
-- both are read by key.
CREATE OR REPLACE FUNCTION node_category_rows(ids text[] DEFAULT NULL)
RETURNS SETOF node_categories LANGUAGE sql STABLE PARALLEL SAFE AS $$
  WITH tied AS (
    SELECT t.node_id, c.category, bool_or(t.in_approved) AS in_approved,
      bool_or(t.cur_all) AS cur_all, bool_or(t.cur_approved) AS cur_approved
    FROM public.node_target t
    JOIN public.nodes p ON p.id = t.target_id AND p.type = 'place' AND NOT p.deleted
    CROSS JOIN LATERAL public.place_categories(p.data -> 'categories') c(category)
    WHERE ids IS NULL OR t.node_id = ANY(ids)
    GROUP BY t.node_id, c.category
  )
  SELECT x.node_id, x.category, n.type, n.deleted, n.is_approved,
    coalesce(s.human_voted, false),
    coalesce((s.stats ->> 'notesCount')::numeric, 0) > 0,
    s.latest_all, s.latest_approved, x.in_approved, x.cur_all, x.cur_approved
  FROM tied x
  JOIN public.nodes n ON n.id = x.node_id AND (ids IS NULL OR n.id = ANY(ids))
  LEFT JOIN public.node_stats s ON s.id = x.node_id AND (ids IS NULL OR s.id = ANY(ids))
$$;
