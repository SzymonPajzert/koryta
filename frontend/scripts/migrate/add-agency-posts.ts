import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { initializeApp } from "firebase-admin/app";
import {
  getFirestore,
  type DocumentReference,
  type Firestore,
} from "firebase-admin/firestore";
import { z } from "zod";
import { parseArticleDate } from "../../server/utils/articles";
import { recordAudit } from "../../server/utils/audit";
import { edgeDocumentId } from "../../server/utils/edges";
import { createRevisionTransaction } from "../../server/utils/revisions";
import { isValidRegon } from "../../shared/identifiers";
import { pageIsPublic, type Edge } from "../../shared/model";
import { normalizeUrl } from "../../shared/url";
import {
  commitSchema,
  recording,
  rehearsal,
  undoing,
  type CommitReceipt,
} from "./receipt";
import { reportRemaining } from "./remaining";

/**
 * Put posts at offices outside KRS on their people's pages, and make a page
 * for each office that has none.
 *
 * A branch of an agency, an environment fund and a ministry are in no court
 * register, so no import brings the posts there: they go in by hand, each with
 * its source (decision on 2026-12-23). Which posts is a list's to say, each
 * read against its source and against who the page is about. The script finds
 * none of its own, so once a list is done it stays here: what is in archive/
 * runs without arguments.
 *
 * A post goes up at once, and only on a public page: the page of an office
 * names everybody who holds a post there, whether their own page is public or
 * not. So nothing is written of a person whose page is a draft, and a run after
 * it went up adds the post.
 *
 * The numbers struck out stand in a file beside the list, list-struck.txt for
 * list.json, and without it nothing runs: a run made again weeks later leaves
 * out whom the first one did (`withoutStruck`).
 *
 * An office and each person are a commit of their own, the office first and
 * only where a person of the run needs it. A row that no longer fits what the
 * site has is left alone, with the reason (`planRow`). All else the run writes
 * is new: no page or relation that stands is changed, no party list either.
 *
 * Every commit's receipt is saved beside the list before it is made, and
 * `--undo` takes back what the receipt names, the last first (`undoing` in
 * receipt.ts). Run it a second time a minute later, for what the site leaves
 * of a page taken away (`leftOf`). A dry run makes the same commits in a copy
 * (`rehearsal`).
 *
 * Usage, from frontend/ after `npx nuxt prepare`, with the list and the receipt
 * kept out of the repository:
 *   run() { npx tsx --tsconfig .nuxt/tsconfig.server.json scripts/migrate/add-agency-posts.ts "$@"; }
 *   echo "4, 17" > list-struck.txt
 *   run --input list.json                      # dry run, emulator
 *   run --input list.json --prod               # dry run, PRODUCTION
 *   run --input list.json --prod --commit
 *   run --undo list-receipt-<time>.json --prod --commit
 */

const AUTHOR = { uid: "migration:add-agency-posts" };
const LIVE = { approve: true, published: true };

const day = z.string().regex(/^\d{4}(-\d{2}){0,2}$/, "a year, month or day");

/** An office that may have no page yet. */
const officeSchema = z.object({
  /** The id its page has or gets, so that others can name it before it does. */
  id: z.string().min(1),
  name: z.string().min(1),
  aliases: z.array(z.string().min(1)),
  /** The page of what it is a part of, where that has one. */
  owner: z.string().min(1).optional(),
  /** Which office it is, whatever it is called: the post dialog looks an
   * urząd up by this number. */
  regon: z.string().refine(isValidRegon, "a REGON").optional(),
  /** The page of the region it is seated in. */
  region: z.string().min(1).optional(),
});

const articleSchema = z.object({
  url: z.string().min(1),
  name: z.string().min(1),
  date: day,
});

const postSchema = z
  .object({
    office: z.string().min(1),
    role: z.string().min(1),
    start_date: day.optional(),
    end_date: day.optional(),
    /** Addresses among the list's `articles`. */
    sources: z.array(z.string()).min(1),
  })
  .refine((post) => !post.end_date || post.start_date, {
    message: "an end needs a start",
  });

const rowSchema = z.object({
  /** Its number on the sheet, by which it is struck out. */
  n: z.number().int().positive(),
  page: z.string().min(1),
  /** What the page was called when the list was made. */
  name: z.string().min(1),
  posts: z.array(postSchema).min(1),
});

const listSchema = z.object({
  offices: z.array(officeSchema),
  articles: z.array(articleSchema),
  rows: z.array(rowSchema).min(1),
});

const receiptSchema = z.object({
  target: z.string(),
  at: z.string(),
  commits: z.array(commitSchema),
});

type List = z.infer<typeof listSchema>;
type Row = z.infer<typeof rowSchema>;
type Post = z.infer<typeof postSchema>;
type Fields = Record<string, unknown>;
type Save = (receipt: CommitReceipt) => void;

/** A list, a receipt or a command line this cannot act on. */
class UsageError extends Error {}

function parseAs<T>(schema: z.ZodType<T>, text: string): T {
  const { data, error } = schema.safeParse(JSON.parse(text));
  if (!error) return data;
  const { path, message } = error.issues[0]!;
  throw new UsageError(`${path.join(".")}: ${message}`);
}

function parseList(text: string): List {
  const list = parseAs(listSchema, text);
  for (const key of ["n", "page"] as const) {
    if (new Set(list.rows.map((row) => row[key])).size < list.rows.length) {
      throw new UsageError(`Two rows have the same ${key}`);
    }
  }
  const known = new Set(list.articles.map(({ url }) => url));
  for (const { n, posts } of list.rows) {
    const cited = posts.flatMap(({ sources }) => sources);
    const unknown = cited.find((url) => !known.has(url));
    if (unknown) throw new UsageError(`Row ${n}: ${unknown} is no article`);
  }
  return list;
}

/** The rows left once those struck out are gone, by the numbers in the file
 * beside the list at `path`, „4, 17”. No file, or a number no row has, is an
 * error: a slip would add somebody struck out. */
function withoutStruck(rows: readonly Row[], path: string): Row[] {
  const file = `${path.replace(/\.json$/, "")}-struck.txt`;
  if (!existsSync(file)) {
    throw new UsageError(
      `No ${file}: write the numbers struck out into it, or make it empty`,
    );
  }
  const struck = readFileSync(file, "utf8")
    .split(/[\s,]+/)
    .filter(Boolean);
  const numbers = new Set(rows.map(({ n }) => String(n)));
  const slip = struck.find((part) => !numbers.has(part));
  if (slip) throw new UsageError(`No row is „${slip}”`);
  return rows.filter(({ n }) => !struck.includes(String(n)));
}

const nodeRef = (db: Firestore, id: string) => db.collection("nodes").doc(id);
const edgeRef = (db: Firestore, id: string) => db.collection("edges").doc(id);

type Relation = Pick<Edge, "source" | "target" | "type" | "name"> &
  Pick<Edge, "start_date" | "end_date">;

const relationOf = (page: string, post: Post): Relation => ({
  source: page,
  target: post.office,
  type: "employed",
  name: post.role,
  ...(post.start_date ? { start_date: post.start_date } : {}),
  ...(post.end_date ? { end_date: post.end_date } : {}),
});

/** Why the page is not the one the list's reader saw, or null. */
function pageRefusal(row: Row, page: Fields | undefined): string | null {
  if (!page || page.type !== "person") return "no person's page";
  if (page.merged_into) return "merged into another page";
  if (page.deleted === true) return "removed";
  if (page.needs_split) return "marked as two people";
  return page.name === row.name ? null : `its name is ${page.name} now`;
}

type RowPlan = {
  /** Posts the page does not have. */
  add: Post[];
  already: number;
};

/** What a row's commit adds, or why the row is left alone. Null for a page
 * that is not public, whose posts wait for it. */
async function planRow(
  db: Firestore,
  row: Row,
): Promise<RowPlan | string | null> {
  const page = (await nodeRef(db, row.page).get()).data();
  const why = pageRefusal(row, page);
  if (why) return why;
  if (!pageIsPublic(page!)) return null;

  const plan: RowPlan = { add: [], already: 0 };
  const own = row.posts.map((post) =>
    edgeDocumentId(relationOf(row.page, post)),
  );
  const found = await db
    .collection("edges")
    .where("source", "==", row.page)
    .get();
  const stored = new Map(found.docs.map((doc) => [doc.id, doc.data()]));
  for (const [i, post] of row.posts.entries()) {
    const edge = stored.get(own[i]!);
    // Somebody took it off, or has yet to say whether it goes up.
    if (edge && !pageIsPublic(edge)) return "the post is there, not public";
    if (edge) plan.already++;
    else plan.add.push(post);
  }
  const offices = new Set(plan.add.map(({ office }) => office));
  const other = [...stored].find(
    ([id, edge]) =>
      edge.type === "employed" &&
      edge.deleted !== true &&
      offices.has(edge.target) &&
      !own.includes(id),
  );
  return other ? `has a post there already: ${other[1].name}` : plan;
}

type Run = {
  db: Firestore;
  list: List;
  save: Save;
  /** The names of the offices it made a page for. */
  offices: string[];
  /** The article pages there are, its own included, by address. */
  articles: Map<string, string>;
};

async function startRun(db: Firestore, list: List, save: Save): Promise<Run> {
  const articles = new Map<string, string>();
  const stored = await db
    .collection("nodes")
    .where("type", "==", "article")
    .get();
  for (const doc of stored.docs) {
    const { sourceURL, deleted } = doc.data();
    if (sourceURL && deleted !== true) {
      articles.set(normalizeUrl(sourceURL), doc.id);
    }
  }
  return { db, list, save, offices: [], articles };
}

/** Sees to it that an office's page stands, those above it first, or says why
 * it cannot. */
async function openOffice(run: Run, id: string): Promise<string | null> {
  const { db, list, save, offices } = run;
  const page = (await nodeRef(db, id).get()).data();
  if (page?.type) {
    const fits = page.type === "place" && pageIsPublic(page);
    return fits ? null : `${page.name} is no office with a public page`;
  }
  const office = list.offices.find((one) => one.id === id);
  if (!office) return `no page ${id}`;
  const { name, aliases, owner, regon, region } = office;
  const nodes = db.collection("nodes");
  const alike = [nodes.where("name", "==", name)];
  if (regon) alike.push(nodes.where("regonNumber", "==", regon));
  const found = await Promise.all(alike.map((query) => query.get()));
  const twin = found
    .flatMap(({ docs }) => docs)
    .find((doc) => doc.data().type === "place");
  if (twin) return `${name} has a page: ${twin.id}`;
  const above = owner ? await openOffice(run, owner) : null;
  if (above) return above;
  if (region) {
    const seat = (await nodeRef(db, region).get()).data();
    if (seat?.type !== "region") return `no region ${region}`;
  }

  const { batch, commit } = recording(db);
  const fields = {
    type: "place",
    name,
    ...(aliases.length > 0 ? { aliases } : {}),
    ...(regon ? { regonNumber: regon } : {}),
    isPublic: true,
    isPublicSource: "manual",
    nameSource: "manual",
  };
  createRevisionTransaction(db, batch, AUTHOR, nodeRef(db, id), fields, LIVE);
  const links = [
    ...(owner ? [{ source: owner, target: id, type: "owns" as const }] : []),
    ...(region ? [{ source: region, target: id, type: "seat" as const }] : []),
  ];
  for (const link of links) {
    const linkRef = edgeRef(db, edgeDocumentId(link));
    createRevisionTransaction(db, batch, AUTHOR, linkRef, link, LIVE);
  }
  await commit({ page: id, name }, save);
  offices.push(name);
  return null;
}

/** Adds posts of a row with their articles. */
async function commitRow(
  { db, list, save, articles }: Run,
  row: Row,
  posts: readonly Post[],
): Promise<void> {
  const { batch, commit } = recording(db);
  const citing = (url: string): string => {
    const key = normalizeUrl(url);
    const stored = articles.get(key);
    if (stored) return stored;
    const { name, date } = list.articles.find((one) => one.url === url)!;
    const ref = db.collection("nodes").doc();
    const publishedDate = parseArticleDate(date);
    const fields = { type: "article", name, sourceURL: url, publishedDate };
    createRevisionTransaction(db, batch, AUTHOR, ref, fields, LIVE);
    articles.set(key, ref.id);
    return ref.id;
  };
  for (const post of posts) {
    const relation = relationOf(row.page, post);
    const ref = edgeRef(db, edgeDocumentId(relation));
    const { revisionRef } = createRevisionTransaction(
      db,
      batch,
      AUTHOR,
      ref,
      { ...relation, references: post.sources.map(citing) },
      LIVE,
    );
    recordAudit(
      db,
      {
        action: "publish",
        collection: "edges",
        target_id: ref.id,
        revision_id: revisionRef.id,
        user: AUTHOR.uid,
      },
      batch,
    );
  }
  await commit({ page: row.page, name: row.name }, save);
}

type Outcome = {
  done: number;
  already: number;
  /** People whose page is not public. */
  waiting: number;
  offices: string[];
  /** What was left alone, and why. */
  refused: string[];
};

const nothingDone = (): Outcome => ({
  done: 0,
  already: 0,
  waiting: 0,
  offices: [],
  refused: [],
});

const period = ({ start_date, end_date }: Post) =>
  start_date ? ` (${start_date} - ${end_date ?? ""})` : "";

/** Adds the rows' posts, person by person. `save` gets each commit's receipt
 * before it is made. */
async function addPosts(
  db: Firestore,
  list: List,
  rows: readonly Row[],
  save: Save,
): Promise<Outcome> {
  const run = await startRun(db, list, save);
  const { offices } = run;
  const outcome: Outcome = { ...nothingDone(), offices };
  const officeName = async (id: string) =>
    String((await nodeRef(db, id).get()).data()?.name);
  for (const row of rows) {
    const { n, page, name } = row;
    const plan = await planRow(db, row);
    if (plan === null) {
      outcome.waiting++;
      continue;
    }
    if (typeof plan === "string") {
      outcome.refused.push(`${name}: ${plan}  ${linkTo(page)}`);
      continue;
    }
    outcome.already += plan.already;
    let why: string | null = null;
    for (const { office } of plan.add) why ??= await openOffice(run, office);
    if (why) {
      outcome.refused.push(`${name}: ${why}  ${linkTo(page)}`);
      continue;
    }
    if (plan.add.length === 0) continue;
    await commitRow(run, row, plan.add);
    outcome.done += plan.add.length;
    console.log(`${n}. ${name}  ${linkTo(page)}`);
    for (const post of plan.add) {
      const office = await officeName(post.office);
      console.log(`     ${post.role}, ${office}${period(post)}`);
    }
  }
  return outcome;
}

/** What is left of the pages an undo took away. When the last revision of a
 * page goes, the site writes `revisions: null` to it, page or no page
 * (functions/src/revisions.ts), and such a page fails the night's checks. */
async function leftOf(
  db: Firestore,
  { documents }: CommitReceipt,
): Promise<DocumentReference[]> {
  const ids = documents
    .filter(({ path }) => path.startsWith("nodes/"))
    .map(({ path }) => path.slice("nodes/".length));
  const pages = await Promise.all(ids.map((id) => nodeRef(db, id).get()));
  return pages
    .filter((page) => page.data() && !page.data()!.type)
    .map(({ ref }) => ref);
}

/** Takes back the commits of a receipt, the last first, so that an office is
 * asked for once nobody has a post there. */
async function takeBack(
  db: Firestore,
  commits: readonly CommitReceipt[],
): Promise<Outcome> {
  const outcome = nothingDone();
  for (const receipt of [...commits].reverse()) {
    const { page, name } = receipt;
    const { work, back, already, kept } = await undoing(db, receipt);
    const left = await leftOf(db, receipt);
    for (const ref of left) work.batch.delete(ref);
    outcome.already += already;
    for (const { path, why } of kept) {
      if (left.some((ref) => ref.path === path)) continue;
      outcome.refused.push(`${name}: ${path} ${why}`);
    }
    const all = back + left.length;
    if (all === 0) continue;
    await work.commit({ page, name }, () => {});
    outcome.done += all;
    console.log(`${name}: ${all} documents`);
  }
  return outcome;
}

function linkTo(page: string): string {
  return `https://autopush.koryta.pl/osoba/${page}`;
}

function reportRefused({ refused }: Outcome): void {
  if (refused.length > 0) console.log("\nLeft alone:");
  for (const line of refused) console.log(`  ${line}`);
}

/** Saves a receipt beside the list at `path`, whole after every commit. */
function savingBeside(path: string, target: string): Save {
  const at = new Date().toISOString();
  const stamp = at.replace(/\D/g, "").slice(0, 14);
  const file = `${path.replace(/\.json$/, "")}-receipt-${stamp}.json`;
  const commits: CommitReceipt[] = [];
  return (receipt) => {
    if (commits.length === 0) console.log(`Receipt: ${file}\n`);
    commits.push(receipt);
    writeFileSync(`${file}.part`, JSON.stringify({ target, at, commits }));
    renameSync(`${file}.part`, file);
  };
}

export async function main(argv: string[]): Promise<void> {
  const { values } = parseArgs({
    args: argv,
    options: {
      input: { type: "string" },
      undo: { type: "string" },
      prod: { type: "boolean", default: false },
      commit: { type: "boolean", default: false },
    },
  });
  const { input, undo, prod, commit } = values;
  const path = input ?? undo;
  if (!path || (input && undo)) {
    throw new UsageError("Name --input <list> or --undo <receipt>");
  }
  const text = readFileSync(path, "utf8");

  if (!prod) {
    process.env.FIRESTORE_EMULATOR_HOST ??= "127.0.0.1:8080";
    process.env.GCLOUD_PROJECT = "koryta-pl";
  }
  // The shared server code logs every write, which would bury the report.
  console.info = () => {};
  const stored = getFirestore(
    initializeApp({ projectId: "koryta-pl" }),
    "koryta-pl",
  );
  const db = commit ? stored : rehearsal(stored);
  const target = prod ? "PRODUCTION" : "emulator";
  console.log(`${target}${commit ? "" : ", dry run"}\n`);

  if (undo) {
    const receipt = parseAs(receiptSchema, text);
    if (receipt.target !== target) {
      throw new UsageError(`That receipt is from ${receipt.target}`);
    }
    const outcome = await takeBack(db, receipt.commits);
    reportRefused(outcome);
    const { done, already, refused } = outcome;
    console.log(
      `\n${commit ? "Took back" : "Would take back"}: ${done} documents. ` +
        `Already back: ${already}. Left alone: ${refused.length}.`,
    );
    if (!commit) reportRemaining({ documents: done });
    else if (done > 0) console.log("Run it again in a minute, until it is 0.");
  } else {
    const list = parseList(text);
    const rows = withoutStruck(list.rows, path);
    const save = commit ? savingBeside(path, target) : () => {};
    const outcome = await addPosts(db, list, rows, save);
    reportRefused(outcome);
    const { done, already, waiting, offices, refused } = outcome;
    if (offices.length > 0) console.log(`\nNew pages: ${offices.join("; ")}`);
    console.log(
      `\n${commit ? "Added" : "Would add"}: ${done} posts and ` +
        `${offices.length} offices. Struck out: ` +
        `${list.rows.length - rows.length}. Waiting for a public page: ` +
        `${waiting}. Already there: ${already}. Left alone: ${refused.length}.`,
    );
    if (!commit) reportRemaining({ posts: done, offices: offices.length });
  }
  console.log(
    commit
      ? "Readers may see the old pages for up to six hours."
      : "\nDry run. Re-run with --commit to apply.",
  );
}

if (process.argv[1]?.endsWith("add-agency-posts.ts")) {
  main(process.argv.slice(2))
    .then(() => process.exit(0))
    .catch((error) => {
      console.error(error instanceof UsageError ? error.message : error);
      process.exit(1);
    });
}
