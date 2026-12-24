import { readFileSync, renameSync, writeFileSync } from "node:fs";
import { resolve, sep } from "node:path";
import { parseArgs } from "node:util";
import { initializeApp } from "firebase-admin/app";
import {
  getFirestore,
  type DocumentData,
  type Firestore,
  type WriteBatch,
} from "firebase-admin/firestore";
import { z } from "zod";
import {
  ensureArticleNode,
  findArticleNodeId,
} from "../../server/utils/articles";
import { recordAudit } from "../../server/utils/audit";
import { afterHandPublication } from "../../server/utils/declarationDecisions";
import {
  clashingCandidacies,
  proposalWaits,
  readNodes,
} from "../../server/utils/declarationPublish";
import {
  EDGE_PUBLISH_CHUNK,
  fetchEdgesForNode,
  publishEdgesInBatch,
  unpublishEdgeInBatch,
} from "../../server/utils/edgePublication";
import { edgeDocumentId } from "../../server/utils/edges";
import { peopleImportRunning } from "../../server/utils/jobs";
import { setPagePublished } from "../../server/utils/pagePublication";
import {
  applyRevision,
  createRevisionTransaction,
  holdsRevision,
  nodeRevisions,
  sameStoredValue,
  withoutInternalFields,
} from "../../server/utils/revisions";
import type { AuditEntry } from "../../shared/audit";
import { withOwnParties } from "../../shared/mainParty";
import { OTHER_PARTY, partyColors } from "../../shared/misc";
import {
  approvedRevisionId,
  asArray,
  pageIsPublic,
  type Edge,
  type Revision,
} from "../../shared/model";
import { partiesAfterApproval } from "../../shared/pageParties";
import { latestPublishableRevision } from "../../shared/revisions";
import { isAutomatedUid, isPublicEmployment } from "../../shared/stats";

/**
 * Publishes the people of a list the owner has read, or hides them again.
 *
 * He keeps the decision on every name and strikes out whom he does not want
 * (decision on 2026-12-23); this does the clicking. Each page goes up as from
 * the publish dialog with the list's relations ticked, in his name (`--as`):
 * its newest revision approved where it has none, then the page and the
 * relations in one commit, and its declaration's hold closed. Nobody is
 * mailed. The parties its runs name join the page's, and one that would name
 * none beside a candidacy names „Inne” (`partiesAfterApproval`).
 *
 * A page needs a political tie. Where it names no party and shows no candidacy
 * the row carries the tie (`tieSchema`), which goes onto the page in the same
 * commit; without one the row is refused.
 *
 * A row that no longer says what he read is refused, with the reason, and the
 * others go on (`planRow`). A second run finds every page public and writes
 * nothing; a page taken down since stays down, unless `--again` names its row.
 * Nothing is written while an import may be writing people (`whyNotNow`).
 *
 * The receipt, saved beside the list, names each page before it goes up.
 * `--undo` hides what it names, but not a page that changed since
 * (`changedSince`). The approvals stay, as on a page hidden by hand, and so do
 * the words of a tie on the page and the pages made for its articles.
 *
 * Usage, from frontend/ after `npx nuxt prepare`:
 *   run() { npx tsx --tsconfig .nuxt/tsconfig.server.json scripts/ops/publish-people.ts "$@"; }
 *   run --input list.json --drop 4,17                          # dry run, emulator
 *   run --input list.json --drop 4,17 --prod                   # dry run, PRODUCTION
 *   run --input list.json --drop 4,17 --prod --as <uid> --commit
 *   run --undo list-receipt-<time>.json --prod --as <uid> --commit
 * `--only 1-25` keeps those rows, `--limit 10` the first ten of what is left,
 * `--again 3` lets row 3 up though it was taken down.
 */

/** What ties somebody to politics who names no party and shows no candidacy:
 * an office by appointment, a party role, a political job or a relative. */
const tieSchema = z
  .object({
    /** The page's description. */
    description: z.string().trim().min(1).optional(),
    /** A politician with a public page, and what this person is to them. */
    relative: z
      .object({ page: z.string().min(1), is: z.string().trim().min(1) })
      .optional(),
    /** The party it ties them to, drawn pale. */
    party: z
      .string()
      .refine((name) => Object.hasOwn(partyColors, name), "no such party")
      .optional(),
    /** The press that says so. None where the page's Wikipedia article does. */
    articles: z.array(
      z.object({
        url: z.string().url(),
        name: z.string().trim().min(1),
        date: z.string().date(),
      }),
    ),
  })
  .refine(
    ({ description, relative }) => description || relative,
    "a tie says something or names somebody",
  );

type Tie = z.infer<typeof tieSchema>;

/** A row of the list, best first. The script reads these fields; `who`,
 * `posts`, `runs`, `article`, `article_kind` and `source` are for its reader. */
const rowSchema = z.object({
  /** Its number on the sheet, by which it is struck out. */
  n: z.number().int().positive(),
  page: z.string().min(1),
  /** What the page said when the list was made. */
  expect: z.object({ name: z.string().min(1), parties: z.array(z.string()) }),
  /** The relations to go up with it: public posts and firm candidacies. */
  edges: z.array(z.string().min(1)).max(EDGE_PUBLISH_CHUNK),
  /** Doubts nobody has settled. */
  warnings: z.array(z.string()),
  tie: tieSchema.optional(),
  /** The name to go up under: the register leaves the hyphen out of a double
   * surname. */
  rename: z.string().trim().min(1).optional(),
});

export type Row = z.infer<typeof rowSchema>;

/** A page as the run left it: the revision it points at, and those the
 * relations that went up with it point at. */
const receiptPageSchema = z.object({
  n: z.number(),
  page: z.string(),
  revision: z.string().nullable(),
  edges: z.record(z.string(), z.string().nullable()),
});

const receiptSchema = z.object({
  target: z.enum(["PRODUCTION", "emulator"]),
  at: z.string(),
  as: z.string(),
  pages: z.array(receiptPageSchema),
});

export type ReceiptPage = z.infer<typeof receiptPageSchema>;

type StoredEdge = Edge & { id: string };

/** What publishing a row writes. */
type Plan = {
  /** The revision approved on the way up, where the page has none. */
  approve: (Revision & { id: string }) | null;
  /** The approved one it has. */
  approved: string | null;
  /** The listed relations, and those of the tie that the page has already. */
  edges: StoredEdge[];
  /** How many relations of the tie the page lacks, and the tie in words. */
  tie: { missing: number; words: string } | null;
  /** The parties it goes up naming, where its runs change them
   * (`partiesAfterApproval`). */
  parties: string[] | null;
};

/** A command line, a list or a receipt this cannot act on. */
export class UsageError extends Error {}

/** The hours, Warsaw time, the night's import may be writing people in. */
const NIGHT = { from: "01:45", to: "06:45" };

/** Why nothing may be written now, or null. An import writes a page back with
 * the visibility it read, so one published meanwhile is a draft again. */
export async function whyNotNow(now = new Date()): Promise<string | null> {
  const clock = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/Warsaw",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(now);
  if (clock >= NIGHT.from && clock < NIGHT.to) {
    return `it is ${clock} in Warsaw, and the night may write people until ${NIGHT.to}`;
  }
  return (await peopleImportRunning(now)) ? "a people import is running" : null;
}

export function parseAs<T>(schema: z.ZodType<T>, text: string): T {
  const { data, error } = schema.safeParse(JSON.parse(text));
  if (!error) return data;
  const { path, message } = error.issues[0]!;
  throw new UsageError(`${path.join(".")}: ${message}`);
}

export function parseList(text: string): Row[] {
  const rows = parseAs(z.array(rowSchema).min(1), text);
  for (const key of ["n", "page"] as const) {
    if (new Set(rows.map((row) => row[key])).size < rows.length) {
      throw new UsageError(`Two rows have the same ${key}`);
    }
  }
  return rows;
}

/** The numbers „4,17,20-25” names, over every use of the option. A part that
 * names no row is an error: a slip in `--drop` would publish somebody struck
 * out. */
function numbersNamed(
  specs: readonly string[],
  rows: readonly { n: number }[],
): Set<number> {
  const all = new Set<number>();
  for (const part of specs.join().split(",")) {
    const [, from, to = from] = /^\s*(\d+)(?:-(\d+))?\s*$/.exec(part) ?? [];
    const found = rows.filter(({ n }) => n >= Number(from) && n <= Number(to));
    if (found.length === 0) throw new UsageError(`No row is „${part}”`);
    for (const { n } of found) all.add(n);
  }
  return all;
}

/** The rows a run takes: the first `limit` of those in `only` and not in
 * `drop`. */
export function pickRows<T extends { n: number }>(
  rows: readonly T[],
  { only, drop, limit }: { only?: string[]; drop?: string[]; limit?: string },
): T[] {
  const kept = only === undefined ? null : numbersNamed(only, rows);
  const struck = drop === undefined ? null : numbersNamed(drop, rows);
  return firstOf(
    rows.filter(({ n }) => (!kept || kept.has(n)) && !struck?.has(n)),
    limit,
  );
}

/** The first `limit` rows, or all of them where it is not named. */
export function firstOf<T>(rows: readonly T[], limit?: string): T[] {
  const most = limit === undefined ? rows.length : Number(limit);
  if (limit !== undefined && (!Number.isInteger(most) || most < 1)) {
    throw new UsageError("--limit takes a number of rows");
  }
  return rows.slice(0, most);
}

export function partyNames(parties: readonly string[]): string {
  return parties.join(", ") || "none";
}

/** Whether a page names the parties the list's reader saw, in whatever order.
 * „Inne” is no news where he saw none: it is what the site names there itself
 * (`partyFloor`). */
function sameParties(now: readonly string[], read: readonly string[]): boolean {
  const key = (parties: readonly string[]) =>
    [...new Set(parties)].sort().join();
  return (
    key(now) === key(read) || (read.length === 0 && key(now) === OTHER_PARTY)
  );
}

function otherEnd(edge: Edge, page: string): string {
  return edge.source === page ? edge.target : edge.source;
}

export const ALREADY_PUBLIC = "already public";

/** Why the page is not one to publish, or not the one on the list any more. */
function pageRefusal(row: Row, page: DocumentData): string | null {
  if (page.type !== "person") return `a ${page.type} page, not a person's`;
  if (page.merged_into) return "merged into another page";
  if (page.deleted === true) return "removed";
  if (pageIsPublic(page)) return ALREADY_PUBLIC;
  if (page.needs_split) return "marked as two people";
  if (page.name !== row.expect.name && page.name !== row.rename) {
    return `its name is ${page.name} now`;
  }
  const now = asArray<string>(page.parties);
  const read = row.expect.parties;
  if (!sameParties(now, read)) {
    return `its parties: ${partyNames(now)} now, ${partyNames(read)} read`;
  }
  return row.tie ? tieRefusal(row.tie, page) : null;
}

/** Why the tie would not stand on the page as the list's reader saw it. */
function tieRefusal(tie: Tie, page: DocumentData): string | null {
  if (tie.articles.length === 0 && !page.wikipedia) {
    return "no source for its tie";
  }
  const says = tie.description && page.content;
  return says && says !== tie.description
    ? `its description is „${says}” now`
    : null;
}

/** Why the listed relations would not make a page the site publishes: one
 * leads to a draft, the runs stand in two places in one election, or nothing
 * paid and public, or nothing political, would show. */
function relationsRefusal(
  page: DocumentData & { id: string },
  listed: readonly StoredEdge[],
  ends: ReadonlyMap<string, DocumentData>,
  tied: boolean,
): string | null {
  for (const edge of listed) {
    const end = ends.get(otherEnd(edge, page.id));
    if (!end || !pageIsPublic(end)) {
      return `relation ${edge.id} leads to ${end?.name ?? "nothing"}, not public`;
    }
  }
  const runs = listed.filter((edge) => edge.type === "election");
  const clashing = clashingCandidacies(
    page.id,
    runs.map((edge) => ({ id: edge.id, data: edge })),
  );
  if (clashing.size > 0) {
    const places = runs
      .filter(({ id }) => clashing.has(id))
      .map(
        (run) => `${run.start_date?.slice(0, 4)} ${ends.get(run.target)?.name}`,
      );
    return `two places in one election: ${places.join(", ")}`;
  }
  if (!listed.some((edge) => isPublicEmployment(edge, ends.get(edge.target)))) {
    return "no paid public post would show";
  }
  if (!tied && runs.length === 0 && asArray(page.parties).length === 0) {
    return "no party, candidacy or tie would show";
  }
  return null;
}

/** The last word of the audit log on who may see each of these pages or
 * relations, by its id. */
export async function lastWords(
  db: Firestore,
  ids: readonly string[],
): Promise<Map<string, AuditEntry>> {
  const last = new Map<string, AuditEntry>();
  for (let i = 0; i < ids.length; i += 30) {
    const rows = await db
      .collection("audit")
      .where("target_id", "in", ids.slice(i, i + 30))
      .get();
    for (const row of rows.docs.map((doc) => doc.data() as AuditEntry)) {
      if (row.action !== "publish" && row.action !== "unpublish") continue;
      const before = last.get(row.target_id);
      if (!before || before.at <= row.at) last.set(row.target_id, row);
    }
  }
  return last;
}

/** Whether the last word on who may see a page or a relation is a person's,
 * and this one. */
export function saidByPerson(
  last: AuditEntry | undefined,
  action: "publish" | "unpublish",
): boolean {
  return last?.action === action && !isAutomatedUid(last.user);
}

/** The day somebody last took the page off the site, where that is the last
 * word on it. */
async function takenDownOn(db: Firestore, page: string) {
  const last = (await lastWords(db, [page])).get(page);
  return last?.action === "unpublish" ? last.at.slice(0, 10) : null;
}

/** The pages the relations of a tie lead to: each article's, undefined where it
 * has none yet, and the relative's. */
async function tieEnds(
  db: Firestore,
  { articles, relative }: Tie,
): Promise<(string | undefined)[]> {
  const cited = await Promise.all(
    articles.map(({ url }) => findArticleNodeId(db, url)),
  );
  return relative ? [...cited, relative.page] : cited;
}

/** „Były wiceprezydent Poznania”, „zięć: Anna Nowak; PO pale”. */
function tieInWords(
  { description, relative, party }: Tie,
  ends: ReadonlyMap<string, DocumentData>,
): string {
  const related =
    relative && `${relative.is}: ${ends.get(relative.page)?.name}`;
  const pale = party && `${party} pale`;
  return [description, related, pale].filter(Boolean).join("; ");
}

/** What publishing the row would write, or why it is refused. */
async function planRow(
  db: Firestore,
  row: Row,
  again: boolean,
): Promise<Plan | { refused: string }> {
  if (row.warnings.length > 0) {
    return { refused: `unsettled: ${row.warnings.join("; ")}` };
  }
  const page = (await db.collection("nodes").doc(row.page).get()).data();
  if (!page) return { refused: "no such page" };
  const why = pageRefusal(row, page);
  if (why) return { refused: why };
  const down = again ? null : await takenDownOn(db, row.page);
  if (down) return { refused: `taken down on ${down}` };

  const revisions = await nodeRevisions(db, row.page);
  if (proposalWaits(revisions)) return { refused: "a person's proposal waits" };
  const approved = approvedRevisionId(page.revision_id) ?? null;
  const approve = approved ? null : latestPublishableRevision(revisions);
  // Approving writes the revision over the page, so it has to say what the
  // list's reader saw there.
  if (!approved && (!approve || !holdsRevision(page, approve.data))) {
    return { refused: "its newest revision is not what the page says" };
  }

  const edges = await fetchEdgesForNode(db, row.page);
  const live = edges.find(pageIsPublic);
  if (live)
    return { refused: `relation ${live.id} is public, the page is not` };
  const tied = row.tie ? await tieEnds(db, row.tie) : [];
  // A relation of the tie that is there already, typed by hand or left by a
  // run undone, goes up like the listed ones.
  const isTie = (edge: StoredEdge) =>
    ["mentions", "connection"].includes(edge.type) &&
    tied.includes(otherEnd(edge, row.page));
  const listed = edges.filter(
    (edge) =>
      edge.deleted !== true && (row.edges.includes(edge.id) || isTie(edge)),
  );
  const gone = row.edges.find((id) => !listed.some((edge) => edge.id === id));
  if (gone) return { refused: `relation ${gone} is gone` };
  const joined = listed.map((edge) => otherEnd(edge, row.page));
  const known = tied.filter((id) => id !== undefined);
  const ends = await readNodes(db, [...joined, ...known]);
  const hidden = known.find((id) => !pageIsPublic(ends.get(id) ?? {}));
  if (hidden) {
    const name = ends.get(hidden)?.name ?? "nothing";
    return { refused: `its tie leads to ${name}, not public` };
  }
  const unfit = relationsRefusal(
    { ...page, id: row.page },
    listed,
    ends,
    !!row.tie,
  );
  if (unfit) return { refused: unfit };

  const stands = listed.some((edge) => edge.type === "election");
  return {
    approve,
    approved,
    edges: listed,
    tie: row.tie
      ? {
          missing: tied.filter((id) => !id || !joined.includes(id)).length,
          words: tieInWords(row.tie, ends),
        }
      : null,
    // `relationsRefusal` has found a paid public post among them.
    parties: partiesAfterApproval(page, listed, stands),
  };
}

/** What the row gives the page itself: the parties its runs add, the name to
 * go up under, and the description and the pale party of a tie. */
function pageFields(row: Row, plan: Plan, stored: DocumentData) {
  const { tie, rename } = row;
  const pale = asArray<string>(stored.connectedParties);
  return {
    ...(plan.parties ? withOwnParties(stored, plan.parties) : {}),
    ...(rename ? { name: rename } : {}),
    ...(tie?.description ? { content: tie.description } : {}),
    ...(tie?.party && !pale.includes(tie.party)
      ? { connectedParties: [...pale, tie.party] }
      : {}),
  };
}

/** Makes the relations of a tie that lead anywhere but to the pages in
 * `joined`: each article's mention of the page, and the one to the relative,
 * which cites the articles. Live at once, as the page goes up in the same
 * commit. The revision of each, by its id. */
async function addTieRelations(
  db: Firestore,
  batch: WriteBatch,
  { page, tie }: Row,
  joined: readonly string[],
  user: { uid: string },
): Promise<[string, string][]> {
  if (!tie) return [];
  const { articles, relative } = tie;
  const cited: string[] = [];
  for (const { url, name, date } of articles) {
    const article = { url, name, publishedDate: date };
    cited.push((await ensureArticleNode(db, batch, user, article)).nodeId);
  }
  const relations: Edge[] = cited.map((source) => ({
    type: "mentions",
    source,
    target: page,
  }));
  if (relative) {
    relations.push({
      type: "connection",
      source: page,
      target: relative.page,
      name: relative.is,
      references: cited,
    });
  }
  return relations
    .filter((relation) => !joined.includes(otherEnd(relation, page)))
    .map((relation) => {
      const ref = db.collection("edges").doc(edgeDocumentId(relation));
      const { revisionRef } = createRevisionTransaction(
        db,
        batch,
        user,
        ref,
        relation,
        { approve: true, published: true },
      );
      recordAudit(
        db,
        {
          action: "publish",
          collection: "edges",
          target_id: ref.id,
          revision_id: revisionRef.id,
          user: user.uid,
        },
        batch,
      );
      return [ref.id, revisionRef.id];
    });
}

/** Publishes a planned row. `save` gets its receipt before the commit, so a run
 * cut short leaves no page up that the receipt does not name. */
async function publishRow(
  db: Firestore,
  row: Row,
  plan: Plan,
  user: { uid: string },
  save: (page: ReceiptPage) => void,
): Promise<void> {
  const pageRef = db.collection("nodes").doc(row.page);
  let revision = plan.approved;
  if (plan.approve) {
    // A commit of its own, first, as in /api/nodes/publish.
    revision = plan.approve.id;
    const revisionRef = db.collection("revisions").doc(revision);
    await applyRevision(db, revisionRef, plan.approve, user);
  }
  const batch = db.batch();
  const stored = (await pageRef.get()).data() ?? {};
  const fields = pageFields(row, plan, stored);
  const changes = Object.entries(fields).some(
    ([name, value]) => !sameStoredValue(stored[name], value),
  );
  if (changes) {
    const { revisionRef } = createRevisionTransaction(
      db,
      batch,
      user,
      pageRef,
      { ...withoutInternalFields(stored), ...fields },
      { automatic: true, approve: true, stored },
    );
    revision = revisionRef.id;
  }
  setPagePublished(db, batch, row.page, true, user);
  const approved = await publishEdgesInBatch(db, batch, plan.edges, user);
  const joined = plan.edges.map((edge) => otherEnd(edge, row.page));
  const edges = [
    ...plan.edges.map(({ id, revision_id }) => [
      id,
      approved.get(id) ?? approvedRevisionId(revision_id) ?? null,
    ]),
    ...(await addTieRelations(db, batch, row, joined, user)),
  ];
  save({
    n: row.n,
    page: row.page,
    revision,
    edges: Object.fromEntries(edges),
  });
  await batch.commit();
  await afterHandPublication(db, row.page, user.uid, true);
}

/** Why a page of the receipt stays as it is: it is off the site already, or it
 * or a relation on it changed after the run, by a person's hand or an
 * import's. Null where all is as the run left it. */
async function changedSince(
  db: Firestore,
  left: ReceiptPage,
  page: DocumentData | undefined,
): Promise<string | null> {
  if (!page || !pageIsPublic(page)) return "not public any more";
  if ((approvedRevisionId(page.revision_id) ?? null) !== left.revision) {
    return "edited since";
  }
  const live = (await fetchEdgesForNode(db, left.page)).filter(pageIsPublic);
  const same =
    live.length === Object.keys(left.edges).length &&
    live.every(
      ({ id, revision_id }) =>
        left.edges[id] === (approvedRevisionId(revision_id) ?? null),
    );
  return same ? null : "its relations changed since";
}

/** Hides a page of the receipt with the relations that went up with it. */
async function hidePage(
  db: Firestore,
  left: ReceiptPage,
  user: { uid: string },
): Promise<void> {
  const batch = db.batch();
  for (const id of Object.keys(left.edges)) {
    unpublishEdgeInBatch(db, batch, db.collection("edges").doc(id), user);
  }
  setPagePublished(db, batch, left.page, false, user);
  await batch.commit();
  await afterHandPublication(db, left.page, user.uid, false);
}

export type Outcome = {
  /** The rows published or hidden, and how many relations with them; on a
   * dry run, those that would be. */
  done: number[];
  relations: number;
  refused: { n: number; page: string; name: string; why: string }[];
  /** Why the run ended before the last page, if it did. */
  stopped: string | null;
};

const nothingYet = (): Outcome => ({
  done: [],
  relations: 0,
  refused: [],
  stopped: null,
});

type Run = { user: { uid: string }; commit: boolean };

/** Publishes the rows one after another; without `commit`, only says which.
 * `again` has the rows that may go up though they were taken down. */
export async function publishPeople(
  db: Firestore,
  rows: readonly Row[],
  { user, commit, again }: Run & { again?: ReadonlySet<number> },
  save: (page: ReceiptPage) => void,
): Promise<Outcome> {
  const outcome = nothingYet();
  for (const row of rows) {
    outcome.stopped = commit ? await whyNotNow() : null;
    if (outcome.stopped) break;
    const { n, page, expect } = row;
    const plan = await planRow(db, row, again?.has(n) ?? false);
    if ("refused" in plan) {
      const why = plan.refused;
      outcome.refused.push({ n, page, name: expect.name, why });
      continue;
    }
    if (commit) await publishRow(db, row, plan, user, save);
    outcome.done.push(n);
    outcome.relations += plan.edges.length + (plan.tie?.missing ?? 0);
    const name = row.rename ?? expect.name;
    const parties = partyNames(plan.parties ?? expect.parties);
    const [posts, runs] = ["employed", "election"].map(
      (type) => plan.edges.filter((edge) => edge.type === type).length,
    );
    const tie = plan.tie ? `, tie: ${plan.tie.words}` : "";
    const what = `${name} (${parties}), posts: ${posts}, runs: ${runs}${tie}`;
    say(n, what, page);
  }
  return outcome;
}

/** Hides the pages of a receipt one after another; without `commit`, only says
 * which. */
export async function undoPeople(
  db: Firestore,
  pages: readonly ReceiptPage[],
  { user, commit }: Run,
): Promise<Outcome> {
  const outcome = nothingYet();
  for (const left of pages) {
    outcome.stopped = commit ? await whyNotNow() : null;
    if (outcome.stopped) break;
    const page = (await db.collection("nodes").doc(left.page).get()).data();
    const name = String(page?.name);
    const why = await changedSince(db, left, page);
    if (why) {
      outcome.refused.push({ n: left.n, page: left.page, name, why });
      continue;
    }
    if (commit) await hidePage(db, left, user);
    outcome.done.push(left.n);
    outcome.relations += Object.keys(left.edges).length;
    say(left.n, name, left.page);
  }
  return outcome;
}

function say(n: number, what: string, page: string): void {
  console.log(`${String(n).padStart(4)}  ${what}  ${linkTo(page)}`);
}

export function linkTo(page: string): string {
  return `https://autopush.koryta.pl/osoba/${page}`;
}

/** What the run did, under the headings `did` and `left`. The rows a run before
 * published are one line, so that a real refusal stands out. */
function report(outcome: Outcome, did: string, left: string): void {
  const { done, relations, refused, stopped } = outcome;
  const up = refused.filter(({ why }) => why === ALREADY_PUBLIC);
  const others = refused.filter(({ why }) => why !== ALREADY_PUBLIC);
  if (others.length > 0) console.log(`\n${left}:`);
  for (const { n, page, name, why } of others) say(n, `${name}: ${why}`, page);
  console.log(
    `\n${did}: ${done.length}, with ${relations} relations. ` +
      `${left}: ${others.length}.`,
  );
  if (up.length > 0) {
    const numbers = up.map(({ n }) => n).join(", ");
    console.log(`Already public: ${up.length} (${numbers}).`);
  }
  if (stopped) console.log(`Stopped: ${stopped}. Run it again later.`);
}

/** The list or the receipt a run is about: one of the two, kept out of the
 * repository. */
export function openFile({ input, undo }: { input?: string; undo?: string }): {
  path: string;
  text: string;
} {
  const file = input ?? undo;
  if (!file || (input && undo)) {
    throw new UsageError("Name --input <list> or --undo <receipt>");
  }
  const path = resolve(file);
  if (path.startsWith(resolve(import.meta.dirname, "../../..") + sep)) {
    throw new UsageError("Keep the list out of the repository, it is public");
  }
  return { path, text: readFileSync(path, "utf8") };
}

/** The database a run is about, once nothing keeps it from being written. */
export async function connect({
  prod,
  commit,
}: {
  prod: boolean;
  commit: boolean;
}): Promise<{ db: Firestore; target: string }> {
  if (!prod) {
    process.env.FIRESTORE_EMULATOR_HOST ??= "127.0.0.1:8080";
    process.env.GCLOUD_PROJECT = "koryta-pl";
  }
  // What the shared server code logs of each write would bury the report.
  console.info = () => {};
  const app = initializeApp({ projectId: "koryta-pl" });
  const target = prod ? "PRODUCTION" : "emulator";
  const later = await whyNotNow();
  if (commit && later) throw new UsageError(`Not now: ${later}`);
  console.log(`${target}${commit ? "" : ", dry run"}`);
  if (later) console.log(`--commit would refuse now: ${later}`);
  return { db: getFirestore(app, "koryta-pl"), target };
}

/** A receipt beside the list at `path`: `head`, then the pages in the order
 * they are saved. A run cut short leaves the file whole. */
export function receiptBeside<T>(path: string, head: object) {
  const at = new Date().toISOString();
  const stamp = at.replace(/\D/g, "").slice(0, 14);
  const file = `${path.replace(/\.json$/, "")}-receipt-${stamp}.json`;
  const pages: T[] = [];
  return {
    save: (page: T) => {
      pages.push(page);
      writeFileSync(`${file}.part`, JSON.stringify({ ...head, at, pages }));
      renameSync(`${file}.part`, file);
    },
    /** Names the file, where there is one. */
    say: () => {
      if (pages.length > 0) console.log(`Receipt: ${file}`);
    },
  };
}

/** Runs a script to its exit code: 2 for a command it cannot act on. */
export function runScript(main: () => Promise<void>): void {
  main()
    .then(() => process.exit(0))
    .catch((error) => {
      const usage =
        error instanceof UsageError ||
        error instanceof SyntaxError ||
        String(error?.code).startsWith("ERR_PARSE_ARGS");
      console.error(usage ? error.message : error);
      process.exit(usage ? 2 : 1);
    });
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      input: { type: "string" },
      undo: { type: "string" },
      only: { type: "string", multiple: true },
      drop: { type: "string", multiple: true },
      again: { type: "string", multiple: true },
      limit: { type: "string" },
      as: { type: "string", default: "" },
      prod: { type: "boolean", default: false },
      commit: { type: "boolean", default: false },
    },
  });
  const { commit, as: uid } = values;
  const { path, text } = openFile(values);
  if (commit && !uid) throw new UsageError("--commit needs --as <uid>");
  const { db, target } = await connect(values);
  const run = { user: { uid }, commit };
  if (commit) {
    const known = db.collection("audit").where("user", "==", uid).limit(1);
    if ((await known.get()).empty) {
      throw new UsageError(`${uid} has never decided anything here`);
    }
  }

  if (values.undo) {
    const receipt = parseAs(receiptSchema, text);
    if (receipt.target !== target) {
      throw new UsageError(`That receipt is from ${receipt.target}`);
    }
    const pages = pickRows(receipt.pages, values);
    console.log(`${pages.length} of ${receipt.pages.length} pages:`);
    const outcome = await undoPeople(db, pages, run);
    report(outcome, commit ? "Hidden" : "Would hide", "Left alone");
    return;
  }

  const list = parseList(text);
  const rows = pickRows(list, values);
  const again = values.again && numbersNamed(values.again, list);
  if (values.drop) {
    const struck = pickRows(list, { only: values.drop });
    const names = struck.map(({ n, expect }) => `${n} ${expect.name}`);
    console.log(`Struck out: ${names.join(", ")}`);
  }
  console.log(`${rows.length} of ${list.length} rows:`);
  const receipt = receiptBeside<ReceiptPage>(path, { target, as: uid });
  try {
    const { save } = receipt;
    const outcome = await publishPeople(db, rows, { ...run, again }, save);
    report(outcome, commit ? "Published" : "Would publish", "Refused");
  } finally {
    receipt.say();
  }
}

if (process.argv[1]?.endsWith("publish-people.ts")) runScript(main);
