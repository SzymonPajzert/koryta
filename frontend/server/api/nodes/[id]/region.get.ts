import { getFirestore } from "firebase-admin/firestore";
import { getApp } from "firebase-admin/app";
import {
  editorFreshCachedEventHandler,
  wantsLatest,
  WITHOUT_SWR,
} from "~~/server/utils/handlers";
import { regionPage } from "~~/server/utils/regionPage";
import type { RegionPage } from "~~/shared/regionPage";

/** What a region's page lists (`regionPage`): the companies it owns or seats,
 * the people tied to it and the regions around it.
 *
 * Without swr, so that somebody taken down since the entry was cached is off
 * the page once it expires.
 */
export default editorFreshCachedEventHandler(
  async (event): Promise<RegionPage> => {
    const id = getRouterParam(event, "id");
    if (!id) {
      throw createError({ statusCode: 400, message: "Missing id" });
    }
    const page = await regionPage(
      getFirestore(getApp(), "koryta-pl"),
      id,
      await wantsLatest(event),
    );
    if (!page) {
      throw createError({ statusCode: 404, message: `No region ${id}` });
    }
    return page;
  },
  WITHOUT_SWR,
);
