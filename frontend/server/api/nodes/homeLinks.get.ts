import { getApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { homeLinks, type HomeLinks } from "~~/server/utils/homeLinks";

export type { HomeLink, HomeLinks } from "~~/server/utils/homeLinks";

/** The names at the foot of the home page, the same for every reader.
 *
 * 23 documents each time, and some 8,600 more once a day for each backend
 * (`peopleByPublication`). Kept an hour, as they change every hour, under one
 * key, so that no query string has them read again. No swr: the home page's own
 * already hands out its last copy once more, however old. */
export default defineCachedEventHandler(
  (): Promise<HomeLinks> => homeLinks(getFirestore(getApp(), "koryta-pl")),
  { name: "home-links", maxAge: 3600, swr: false, getKey: () => "all" },
);
