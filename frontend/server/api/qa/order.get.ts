import { defineEventHandler } from "h3";
import { QA_ITEMS } from "~~/shared/qa";
import { qaReleaseOrder } from "~~/server/utils/qaReleases";

/** The QA changelog's ids, newest first by when each went live on this
 * backend, for /qa to list them the way /aktywnosc does. A record that cannot
 * be read leaves them in the changelog's own order. */
export default defineEventHandler(async (): Promise<{ ids: string[] }> => {
  try {
    return { ids: await qaReleaseOrder() };
  } catch (error) {
    console.error("[qaReleases] could not read the record", error);
    return { ids: QA_ITEMS.map((item) => item.id) };
  }
});
