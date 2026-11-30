-- The statistics a write recounts (refresh_node_stats_for) are planned at a
-- cost of millions, from estimates of node_stats_rows' CTEs, so JIT compiled
-- the INSERT of every call: 2.0 of the 2.6 s that 199 people of one
-- ingest/extraction batch took at x1, whatever the data. Without JIT the
-- same call takes 0.5 s. The nightly refresh_node_stats() keeps it.
ALTER FUNCTION refresh_node_stats_for(text[], text[]) SET jit = off;
