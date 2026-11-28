import { getFirestore } from "firebase-admin/firestore";
import {
  readSearchEntryCounts,
  type SearchEntryCounts,
} from "~~/server/utils/searchEntryStats";

/** How many people each party and category on the search box's menu finds,
 * as the night's recount stored them (`server/utils/searchEntryStats.ts`).
 * The same for every reader and one document read, so an hour here: the
 * counts move once a night. Null until the first recount has stored them. */
export default defineCachedEventHandler(
  async (): Promise<{ counts: SearchEntryCounts | null }> => ({
    counts: await readSearchEntryCounts(getFirestore("koryta-pl")),
  }),
  { name: "stats-searchEntries", maxAge: 3600, swr: true },
);
