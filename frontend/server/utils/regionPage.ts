import type {
  DocumentSnapshot,
  Firestore,
  Query,
} from "firebase-admin/firestore";
import { chunksOf } from "~~/server/utils/parallel";
import { powiatOfNamesakes } from "~~/server/utils/regionNames";
import { readRegionStats } from "~~/server/utils/regionStats";
import { displayRole } from "~~/shared/companyBodies";
import { partyFieldsOf } from "~~/shared/mainParty";
import { asArray, pageIsPublic } from "~~/shared/model";
import { isFormerOwner } from "~~/shared/ownership";
import { mostRecentPost, type TeaserEdge } from "~~/shared/personTeaser";
import {
  REGION_ROWS,
  type RegionLink,
  type RegionPage,
  type RegionPagePerson,
} from "~~/shared/regionPage";
import { companyName } from "~~/shared/searchLine";
import { spellDate } from "~~/shared/succession";
import {
  isWojewodztwoTeryt,
  nameInPowiat,
  regionDisplayName,
  WOJEWODZTWO_MARKER,
} from "~~/shared/teryt";

/** The most companies read to pick the rows of those seated in a region from:
 * Warszawa seats 2,289 (2026-12-23). */
const SEATED_READ = 30;

/** The most posts read to pick the people from. */
const POSTS_READ = 60;

/** Values one `in` filter takes, and documents one `getAll` asks for. */
const IN_LIMIT = 30;
const GET_ALL_LIMIT = 100;

/** What a region's page lists, or null where the region is not there for this
 * reader.
 *
 * Built so that no region costs more than about 150 reads - Gdańsk 106, a
 * gmina with nothing seven. The region's own graph (`/api/graph/local`) is every
 * candidacy in it and every company seated there: 870 reads for Gdańsk and
 * 6,365 for Warszawa (2026-12-23). `showDrafts` is a signed-in reader. */
export async function regionPage(
  db: Firestore,
  id: string,
  showDrafts: boolean,
): Promise<RegionPage | null> {
  const doc = await db.collection("nodes").doc(id).get();
  const region = doc.data();
  if (region?.type !== "region" || region.deleted === true) return null;
  if (!showDrafts && !pageIsPublic(region)) return null;

  const teryt = typeof region.teryt === "string" ? region.teryt : "";
  const scope = showDrafts ? "all" : "approved";
  const seated = asArray<string>(region.stats?.edges?.[scope]?.seatNodeIds);

  const [namesakes, above, inside, [companies, moreSeated], total] =
    await Promise.all([
      powiatOfNamesakes(db, [{ id, name: region.name, teryt }]),
      regionsAbove(db, teryt),
      regionsInside(db, teryt),
      companiesOf(db, id, seated, showDrafts),
      // As the table counts them: a województwo's are those of every region in
      // it, by its marker.
      tiedTo(
        db,
        "person",
        isWojewodztwoTeryt(teryt) ? `${WOJEWODZTWO_MARKER}${teryt}` : id,
        showDrafts,
      )
        .count()
        .get(),
    ]);
  const name = regionDisplayName({ name: region.name, teryt });
  const powiat = namesakes.get(id);
  return {
    title: powiat ? nameInPowiat(name, powiat) : name,
    above,
    inside,
    companies: companies.map((company) => ({
      id: company.id,
      name: company.get("name"),
      categories: asArray<string>(company.get("categories")),
      published: pageIsPublic(company.data()!),
    })),
    moreSeated,
    people: await peopleOf(db, id, companies, showDrafts),
    peopleTotal: total.data().count,
  };
}

async function byIds(
  db: Firestore,
  ids: string[],
  fieldMask: string[],
): Promise<DocumentSnapshot[]> {
  const found: DocumentSnapshot[] = [];
  for (const chunk of chunksOf(ids, GET_ALL_LIMIT)) {
    const refs = chunk.map((id) => db.collection("nodes").doc(id));
    found.push(...(await db.getAll(...refs, { fieldMask })));
  }
  return found.filter((doc) => doc.exists && doc.get("deleted") !== true);
}

/** A gmina's województwo and powiat, a powiat's województwo. By the codes,
 * which are what a region's id is made of. */
async function regionsAbove(
  db: Firestore,
  teryt: string,
): Promise<RegionLink[]> {
  const ids = [2, 4]
    .filter((length) => length < teryt.length)
    .map((length) => `teryt${teryt.slice(0, length)}`);
  const docs = await byIds(db, ids, ["name", "teryt", "deleted"]);
  return docs.map(link);
}

/** The powiaty of a województwo, off the one document the home map reads, and
 * the gminy of a powiat, off their codes. */
async function regionsInside(
  db: Firestore,
  teryt: string,
): Promise<RegionLink[]> {
  if (isWojewodztwoTeryt(teryt)) {
    return ((await readRegionStats(db)) ?? [])
      .filter((row) => row.teryt?.length === 4 && row.teryt.startsWith(teryt))
      .map((row) => ({ id: row.id, name: row.name ?? row.id }));
  }
  if (teryt.length !== 4) return [];
  const { docs } = await db
    .collection("nodes")
    .where("teryt", ">=", teryt)
    // ":" follows "9", so every code that begins with this one.
    .where("teryt", "<", `${teryt}:`)
    .select("name", "teryt", "published", "deleted")
    .get();
  return docs
    .filter((doc) => pageIsPublic(doc.data()) && doc.get("teryt") !== teryt)
    .map(link);
}

function link(doc: DocumentSnapshot): RegionLink {
  return {
    id: doc.id,
    name: regionDisplayName({
      name: doc.get("name") ?? doc.id,
      teryt: doc.get("teryt"),
    }),
  };
}

const COMPANY_FIELDS = [
  "type",
  "name",
  "categories",
  "published",
  "deleted",
  // What `displayRole` calls a seat there.
  "supervisoryBody",
  "supervisoryOrgan",
];

/** The companies the region owns, every one, and of those only seated there
 * as many as fill the list: the ones where the people the site has published
 * worked longest. Then how many more are seated there. */
async function companiesOf(
  db: Firestore,
  id: string,
  seated: string[],
  showDrafts: boolean,
): Promise<[DocumentSnapshot[], number]> {
  const shown = (doc: DocumentSnapshot) =>
    doc.get("type") === "place" && (showDrafts || pageIsPublic(doc.data()!));

  const { docs } = await db
    .collection("edges")
    .where("source", "==", id)
    .where("type", "==", "owns")
    .get();
  const targets = docs
    .map((doc) => doc.data())
    .filter((edge) => (showDrafts ? edge.deleted !== true : pageIsPublic(edge)))
    // Nothing counts a company the region sold, and its counters are what
    // `regionHasContent` reads.
    .filter((edge) => !isFormerOwner(edge))
    .map((edge) => edge.target as string)
    // It `owns` the regions inside it too.
    .filter((target) => !target.startsWith("teryt"));
  const owned = (await byIds(db, [...new Set(targets)], COMPANY_FIELDS)).filter(
    shown,
  );

  const others = new Set(seated);
  for (const company of owned) others.delete(company.id);
  const room = REGION_ROWS - owned.length;
  if (room <= 0 || others.size === 0) return [owned, others.size];

  const busiest = await tiedTo(db, "place", id, showDrafts)
    .select(...COMPANY_FIELDS)
    .limit(SEATED_READ)
    .get();
  const picked = busiest.docs
    // The query answers with the companies above the region's own as well.
    .filter((doc) => others.has(doc.id) && shown(doc))
    .slice(0, room);
  return [[...owned, ...picked], others.size - picked.length];
}

/** The people with a post in the region or at one of the companies listed, by
 * the latest of their posts there (`mostRecentPost`: one still held first). An
 * editor is shown who waits to be published where that leaves room. */
async function peopleOf(
  db: Firestore,
  id: string,
  companies: DocumentSnapshot[],
  showDrafts: boolean,
): Promise<RegionPagePerson[]> {
  const targets = [id, ...companies.map((company) => company.id)];
  const employed = db
    .collection("edges")
    .where("target", "in", targets.slice(0, IN_LIMIT))
    .where("type", "==", "employed");
  const today = Date.now();

  let posts = latestPosts(
    await postsOf(employed.where("published", "==", true)),
    today,
  );
  if (showDrafts && posts.length < REGION_ROWS) {
    const listed = new Set(posts.map((post) => post.source));
    const drafts = (await postsOf(employed)).filter(
      (post) => !listed.has(post.source),
    );
    posts = [...posts, ...latestPosts(drafts, today)].slice(0, REGION_ROWS);
  }

  const people = await byIds(
    db,
    posts.map((post) => post.source),
    [
      "name",
      "parties",
      "mainParty",
      "connectedParties",
      "published",
      "deleted",
    ],
  );
  const byId = new Map(people.map((person) => [person.id, person.data()!]));
  return posts.flatMap((post) => {
    const person = byId.get(post.source);
    if (!person || !(showDrafts || pageIsPublic(person))) return [];
    const company = companies.find((each) => each.id === post.target);
    return {
      id: post.source,
      name: person.name,
      published: pageIsPublic(person),
      ...partyFieldsOf(person),
      line: postLine(post, company?.data(), today),
    };
  });
}

async function postsOf(query: Query): Promise<TeaserEdge[]> {
  const { docs } = await query.limit(POSTS_READ).get();
  return docs
    .map((doc) => ({ ...doc.data(), id: doc.id }) as TeaserEdge)
    .filter((post) => post.deleted !== true);
}

/** One post each, of the people whose latest there is the most recent. */
function latestPosts(posts: TeaserEdge[], today: number): TeaserEdge[] {
  const latest: TeaserEdge[] = [];
  let rest = posts;
  while (latest.length < REGION_ROWS) {
    const post = mostRecentPost(rest, today);
    if (!post) break;
    latest.push(post);
    rest = rest.filter((other) => other.source !== post.source);
  }
  return latest;
}

/** „Rada Nadzorcza od 2024 · WODNIK”: the role, since or until when, and the
 * company, short as the search box has it and last, as its name is what may
 * not fit. A post in the region itself has no company to name. */
function postLine(
  post: TeaserEdge,
  company: FirebaseFirestore.DocumentData | undefined,
  today: number,
): string {
  const end = spellDate(post.end_date);
  const held = end === null ? !post.end_date : end >= today;
  const year = (held ? post.start_date : post.end_date)?.slice(0, 4);
  const role = [
    displayRole(post.name, company),
    year && `${held ? "od" : "do"} ${year}`,
  ];
  return [role.filter(Boolean).join(" "), company && companyName(company.name)]
    .filter(Boolean)
    .join(" · ");
}

/** The people, or the companies, tied to a region, the ones with the most
 * years in public posts first: the query and the index the table and the home
 * map's list run on. */
function tiedTo(
  db: Firestore,
  type: "person" | "place",
  target: string,
  showDrafts: boolean,
): Query {
  const scope = showDrafts ? "all" : "approved";
  const query = db.collection("nodes").where("type", "==", type);
  return (showDrafts ? query : query.where("stats.isApproved", "==", true))
    .where(`stats.edges.${scope}.targetNodeIds`, "array-contains", target)
    .orderBy(`stats.edges.${scope}.experienceMonths`, "desc");
}
