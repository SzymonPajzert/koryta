import {
  FieldPath,
  type DocumentSnapshot,
  type Firestore,
} from "firebase-admin/firestore";
import { storedAggregate } from "~~/server/utils/storedAggregate";
import { warsawDate } from "~~/shared/dates";
import { pageIsPublic } from "~~/shared/model";

/** A public page, with what a link to it needs. */
export type HomeLink = { id: string; name: string };

/** The names at the foot of the home page. */
export type HomeLinks = {
  /** Out of the people published last. */
  newest: HomeLink[];
  people: HomeLink[];
  places: HomeLink[];
};

/** How many names a list of people shows, and the list of institutions, whose
 * names are longer. */
export const PEOPLE_SHOWN = 8;
export const PLACES_SHOWN = 6;

/** How many of the last published people take turns: an hour's worth more than
 * a day's, so that each comes round at another hour every day. Google reads the
 * home page at much the same hours (00, 08 and 16 UTC in December 2026). */
export const NEWEST_PEOPLE = 25 * PEOPLE_SHOWN;

/** Half of the other people are taken from those whose page has been up for this
 * long: one up for less cannot be near the 130 days unread after which Google
 * drops a page. */
export const LONG_UP_DAYS = 90;

const HOUR_MS = 60 * 60 * 1000;

/** The names for the hour `now` falls in.
 *
 * Google reads the home page several times a day and follows a link that is
 * new to it within the hour. Elsewhere it takes weeks to come back, and drops
 * a page it has not read for some 130 days (measured on 2026-12-29). So the
 * names change every hour, as often as the home page itself is drawn again,
 * and in time every public person and institution has been among them.
 */
export async function homeLinks(
  db: Firestore,
  now: Date = new Date(),
): Promise<HomeLinks> {
  const hour = Math.floor(now.getTime() / HOUR_MS);
  // Worked out once a Warsaw day for each backend. Names, and whether a page is
  // still public, are read every time.
  const ids = await storedAggregate({
    db,
    name: "peopleByPublication",
    period: warsawDate(now),
    compute: () => peopleByPublication(db, now),
  });
  const [newest, longUp, anybody, places] = await Promise.all([
    publicPeople(db, turn(ids.newest, hour, PEOPLE_SHOWN)),
    publicPeople(db, turn(ids.longUp, hour, PEOPLE_SHOWN / 2)),
    pagesFrom(db, "person", idAtHour(hour), PEOPLE_SHOWN / 2),
    pagesFrom(db, "place", idAtHour(hour), PLACES_SHOWN),
  ]);
  const people = new Map([...longUp, ...anybody].map((one) => [one.id, one]));
  for (const { id } of newest) people.delete(id);
  return { newest, people: [...people.values()], places };
}

/** The `count` of `ids` whose hour it is. */
function turn(ids: string[], hour: number, count: number): string[] {
  if (ids.length === 0) return [];
  const from = (hour * count) % ids.length;
  return [...ids, ...ids].slice(from, from + Math.min(count, ids.length));
}

/** The ids of the `NEWEST_PEOPLE` people published last, and of all whose page
 * has been up for `LONG_UP_DAYS`, both newest first.
 *
 * When a page went public is only in the audit log; whoever has no row there has
 * been up since August 2026 or longer. The rows for pages published, about 4,000
 * in December 2026, are read whole: the newest of them alone would take a
 * composite index. */
async function peopleByPublication(
  db: Firestore,
  now: Date,
): Promise<{ newest: string[]; longUp: string[] }> {
  const [rows, pages] = await Promise.all([
    db
      .collection("audit")
      .where("collection", "==", "nodes")
      .where("action", "==", "publish")
      .select("target_id", "at")
      .get(),
    db
      .collection("nodes")
      .where("type", "==", "person")
      .where("published", "==", true)
      .select("name", "published", "deleted")
      .get(),
  ]);
  const publishedAt = new Map<string, string>();
  for (const row of rows.docs) {
    const { target_id: id, at } = row.data();
    if (typeof id !== "string" || typeof at !== "string") continue;
    if (at > (publishedAt.get(id) ?? "")) publishedAt.set(id, at);
  }
  const up = (id: string) => publishedAt.get(id) ?? "";
  const ids = pages.docs
    .flatMap(asLink)
    .map(({ id }) => id)
    .sort((a, b) => up(b).localeCompare(up(a)));
  const longAgo = new Date(
    now.getTime() - LONG_UP_DAYS * 24 * HOUR_MS,
  ).toISOString();
  return {
    newest: ids.filter((id) => up(id) !== "").slice(0, NEWEST_PEOPLE),
    longUp: ids.filter((id) => up(id) < longAgo),
  };
}

/** Those of `ids` that are public people. */
async function publicPeople(db: Firestore, ids: string[]): Promise<HomeLink[]> {
  if (ids.length === 0) return [];
  const pages = await db.getAll(
    ...ids.map((id) => db.collection("nodes").doc(id)),
    { fieldMask: ["type", "name", "published", "deleted"] },
  );
  return pages.filter((page) => page.get("type") === "person").flatMap(asLink);
}

/** The first `count` public pages of a type from `start` on in the order of
 * ids, and past the last id on from the first. Reads no more than those. */
async function pagesFrom(
  db: Firestore,
  type: "person" | "place",
  start: string,
  count: number,
): Promise<HomeLink[]> {
  const pages = db
    .collection("nodes")
    .where("type", "==", type)
    .where("published", "==", true)
    .orderBy(FieldPath.documentId())
    .select("name", "published", "deleted");
  const { docs } = await pages.startAt(start).limit(count).get();
  const left = count - docs.length;
  const wrapped =
    left > 0 ? (await pages.endBefore(start).limit(left).get()).docs : [];
  return [...docs, ...wrapped].flatMap(asLink);
}

/** The page as a link, or nothing where the public has no such page. */
function asLink(page: DocumentSnapshot): HomeLink[] {
  const data = page.data();
  if (!data?.name || !pageIsPublic(data)) return [];
  return [{ id: page.id, name: data.name }];
}

/** The characters of the ids Firestore makes up, in the order it sorts them. */
const ID_CHARACTERS =
  "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
const GOLDEN_RATIO = (Math.sqrt(5) - 1) / 2;

/** Where in the order of ids an hour starts.
 *
 * Ids are random, so an even spread of places in their order is an even spread
 * of pages. Steps of the golden ratio give one over any run of hours, without
 * knowing how many pages there are. */
export function idAtHour(hour: number): string {
  let rest = (hour * GOLDEN_RATIO) % 1;
  let id = "";
  for (let i = 0; i < 4; i++) {
    rest *= ID_CHARACTERS.length;
    id += ID_CHARACTERS[Math.floor(rest)];
    rest %= 1;
  }
  return id;
}
