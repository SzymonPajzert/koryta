/**
 * How many people each party and category on the search box's menu finds,
 * which is the order the menu lists them in (decision on 2026-11-28).
 *
 * Counted by the nightly recount in SQL (`search_entry_count_rows`,
 * server/db/migrations/0954_search_entry_counts.sql) the way /eksploruj/tabela
 * counts a logged out reader's rows for the same filter: published people, by
 * the parties stored on them and by the categories of the live companies
 * their published ties reach, each person once per entry.
 */
export interface SearchEntryCounts {
  /** By party, as the menu names it. */
  parties: Record<string, number>;
  /** By category value. */
  categories: Record<string, number>;
}
