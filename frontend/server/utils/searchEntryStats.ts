import { asArray } from "~~/shared/model";
import type { NodeStats } from "~~/shared/model";
import { parties } from "~~/shared/misc";
import {
  companyCategoryValues,
  isKnownCategory,
} from "~~/shared/companyCategories";

/**
 * How many people each party and category on the search box's menu finds,
 * which is the order the menu lists them in (decision on 2026-11-28).
 *
 * Counted by /api/stats/computeNodes from the stats it writes, the way
 * /eksploruj/tabela counts a logged out reader's rows for the same filter
 * (`server/utils/nodeFilters.ts`): published people, by the parties stored on
 * them and by the companies their published ties reach (`targetNodeIds`). The
 * same counts asked of Firestore read every person tied to a category's
 * companies, 10,702 reads for the thirteen categories on the 2026-11-28
 * export; counted here they read nothing.
 */
export const SEARCH_ENTRY_STATS_DOC = "search_entry_people";

export interface SearchEntryCounts {
  /** By party, as the menu names it. */
  parties: Record<string, number>;
  /** By category value. */
  categories: Record<string, number>;
}

interface SearchEntryStatsDoc extends SearchEntryCounts {
  type: "search_entry_people";
  computedAt: string;
}

type CountedPerson = { parties?: string[] | Record<string, string> };
type CountedStats = Pick<NodeStats, "isApproved"> & {
  edges?: { approved?: { targetNodeIds?: string[] } };
};

/** Counts people one at a time, as computeNodes writes their stats. */
export function searchEntryCounter(
  places: Record<string, { categories?: unknown; deleted?: unknown }>,
) {
  // The menu's categories each company is filed under. Without the companies
  // merged away, which the table's category filter leaves out too.
  const categoriesOf = new Map<string, string[]>();
  for (const [id, place] of Object.entries(places)) {
    if (place.deleted === true) continue;
    const known = asArray(
      place.categories as string[] | Record<string, string> | undefined,
    ).filter(isKnownCategory);
    if (known.length > 0) categoriesOf.set(id, known);
  }

  const counts: SearchEntryCounts = {
    parties: Object.fromEntries(parties.map((party) => [party, 0])),
    categories: Object.fromEntries(
      companyCategoryValues.map((value) => [value, 0]),
    ),
  };

  return {
    add(person: CountedPerson, stats: CountedStats) {
      if (stats.isApproved !== true) return;
      for (const party of new Set(asArray(person.parties))) {
        if (Object.hasOwn(counts.parties, party)) {
          counts.parties[party] = counts.parties[party]! + 1;
        }
      }
      // Once per category, however many of its companies a person reaches.
      const reached = new Set<string>();
      for (const id of stats.edges?.approved?.targetNodeIds ?? []) {
        for (const category of categoriesOf.get(id) ?? []) {
          reached.add(category);
        }
      }
      for (const category of reached) {
        counts.categories[category] = (counts.categories[category] ?? 0) + 1;
      }
    },
    counts: () => counts,
  };
}

export async function writeSearchEntryCounts(
  db: FirebaseFirestore.Firestore,
  counts: SearchEntryCounts,
  now: Date,
): Promise<void> {
  const doc: SearchEntryStatsDoc = {
    type: "search_entry_people",
    ...counts,
    computedAt: now.toISOString(),
  };
  await db.collection("stats").doc(SEARCH_ENTRY_STATS_DOC).set(doc);
}

const isCountMap = (value: unknown): value is Record<string, number> =>
  typeof value === "object" &&
  value !== null &&
  Object.values(value).every((count) => typeof count === "number");

/** The counts, or null before the first recount has stored any. */
export async function readSearchEntryCounts(
  db: FirebaseFirestore.Firestore,
): Promise<SearchEntryCounts | null> {
  const snap = await db.collection("stats").doc(SEARCH_ENTRY_STATS_DOC).get();
  const data = snap.data() as Partial<SearchEntryStatsDoc> | undefined;
  const parties = data?.parties;
  const categories = data?.categories;
  if (!isCountMap(parties) || !isCountMap(categories)) return null;
  return { parties, categories };
}
