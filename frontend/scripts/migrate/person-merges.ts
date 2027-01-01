import type {
  DocumentReference,
  DocumentSnapshot,
  Firestore,
} from "firebase-admin/firestore";
import { z } from "zod";
import {
  edgeRevisions,
  publishEdgeInBatch,
} from "../../server/utils/edgePublication";
import { removeEdgeInBatch } from "../../server/utils/edgeRemoval";
import {
  isVerdictRemoval,
  UNNAMED_LOCAL_OFFICE,
} from "../../server/utils/edges";
import {
  applyNodeMerge,
  carriedFields,
  mergeRefusal,
  planNodeMerge,
  type MergePlan,
} from "../../server/utils/merge";
import { carryLeftovers, leftoversOn } from "../../server/utils/mergeLeftovers";
import { registerEntry } from "../../shared/identifiers";
import { withOwnParties } from "../../shared/mainParty";
import { sortParties } from "../../shared/misc";
import { asArray, pageIsPublic } from "../../shared/model";
import { sameParties } from "../../shared/pageParties";
import { lastWords, partyNames, saidByPerson } from "../ops/reviewedRun";
import type { Settled } from "./page-fixes";
import { recording, rehearsal, type Recording } from "./receipt";

/**
 * The parts of remove-namesake-jobs.ts about one person kept twice: a second
 * copy of a run (`foldCopy`) and a second page (`runMerge`).
 */

export const AUTHOR = { uid: "migration:remove-namesake-jobs" };

/** Firestore takes 500 writes in one commit, and a merge is one or none. */
const MOST_WRITES = 400;

type Fields = Record<string, unknown>;

/** Whose hand the review saw on a run, where it was a person's or another
 * script's. Without it the run stays as they left it. */
export const writtenBy = z.string().min(1).optional();

/** A second copy of a run, and the run it is a copy of. */
export const foldSchema = z
  .object({
    edge: z.string().min(1),
    /** The region the copy is filed under, as the review saw it. */
    target: z.string().min(1),
    into: z.string().min(1),
    /** „Duplikat” says nothing of whose the run is. „Imiennik” would keep the
     * place's runs off the person from then on (`isVerdictRemoval`). */
    reason: z
      .string()
      .trim()
      .startsWith("Duplikat.", "a reason starting „Duplikat.”"),
    written_by: writtenBy,
  })
  .refine(({ edge, into }) => edge !== into, "a run is no copy of itself");

type Fold = z.infer<typeof foldSchema>;

/** A page as it is to be once the page steps are done. */
const reviewedPage = z.object({
  name: z.string().min(1),
  link: z.string().nullable(),
  content: z.string().nullable(),
  parties: z.array(z.string().min(1)),
});

export const mergeSchema = z.object({
  /** The page that goes, and the one that stays. */
  duplicate: z.string().min(1),
  survivor: z.string().min(1),
  reason: z.string().trim().min(1),
  expect: z.object({ duplicate: reviewedPage, survivor: reviewedPage }),
  /** The copies on the page that goes of runs the page that stays has: the
   * merge would keep both. */
  folds: z.array(foldSchema).default([]),
  /** The parties of the page that stays, once merged. */
  parties: z.array(z.string().min(1)),
});

export type Merge = z.infer<typeof mergeSchema>;

export type Counts = {
  remove: number;
  move: number;
  link: number;
  birthDate: number;
  pages: number;
  content: number;
  parties: number;
  mentions: number;
  runs: number;
  results: number;
  copies: number;
  /** Drafts put up in place of a public copy. */
  raised: number;
  merges: number;
  hidden: number;
  /** What page-fixes.ts does: relations put up, jobs corrected, proposals
   * settled and the mails about them. */
  up: number;
  corrected: number;
  approved: number;
  rejected: number;
  mailed: number;
  wikipedia: number;
  done: number;
  refused: number;
  /** Pinned lists changed, and those an undo would change (`PinnedLists`). */
  pinned: number;
  pinnedByUndo: number;
  /** Documents an undo put back as they were. */
  back: number;
};

/** What a step works in: the database, or a rehearsal of it. */
export type Run = {
  db: Firestore;
  counts: Counts;
  say: (line: string) => void;
  /** Commits what a step recorded, its receipt saved first. */
  commit: (work: Recording, page: string, name: string) => Promise<void>;
  /** Whose verdicts on proposals the plan holds. */
  reviewer?: string;
  /** Mails the authors of the proposals a commit settled. A rehearsal mails
   * nobody. */
  tell: (settled: readonly Settled[]) => Promise<void>;
  /** Opens or closes the declaration's hold of a page a commit took down or put
   * back up (`afterHandPublication`). A rehearsal leaves it. */
  moveHold: (page: string, published: boolean) => Promise<void>;
};

export type EdgeVerdict =
  { act: true } | { act: false; done: boolean; why: string };

/** Whether a listed job (or, with `type`, another relation of the page) can be
 * taken off the page now: it is still there, at the company the review saw,
 * and nobody has written it but a pipeline and `author`, whom the review
 * names. */
export function checkEdge(
  stored: Record<string, unknown> | undefined,
  pageId: string,
  target: string,
  revisions: readonly { update_automatic?: unknown; update_user?: unknown }[],
  type: "employed" | "mentions" | "election" = "employed",
  author: string = AUTHOR.uid,
): EdgeVerdict {
  if (!stored) return { act: false, done: false, why: "no such relation" };
  if (stored.deleted === true) {
    return { act: false, done: true, why: "already removed" };
  }
  if (stored.type !== type) {
    return { act: false, done: false, why: `a ${String(stored.type)} edge` };
  }
  if (stored.source !== pageId) {
    return {
      act: false,
      done: false,
      why: `now on ${String(stored.source)}, not this page`,
    };
  }
  if (stored.target !== target) {
    return {
      act: false,
      done: false,
      why: `now at ${String(stored.target)}, the review saw ${target}`,
    };
  }
  const human = revisions.find(
    ({ update_automatic, update_user }) =>
      update_automatic !== true &&
      update_user !== AUTHOR.uid &&
      update_user !== author,
  );
  if (human) {
    return {
      act: false,
      done: false,
      why: `a person wrote it (${String(human.update_user)}): theirs to remove`,
    };
  }
  return { act: true };
}

const yearOf = ({ start_date }: Fields) =>
  typeof start_date === "string" ? start_date.slice(0, 4) : undefined;

/** What a reader sees of a run, by its field. */
const SHOWN = {
  elected: "elected",
  position: "office",
  committee: "committee",
  party: "party",
};

/** What the copy of a run says that the run does not. */
function onlyCopySays(copy: Fields, run: Fields): string[] {
  const says = (data: Fields, field: string) =>
    !!data[field] && data[field] !== UNNAMED_LOCAL_OFFICE;
  return Object.entries(SHOWN).flatMap(([field, label]) =>
    says(copy, field) && !says(run, field) ? [label] : [],
  );
}

export const HIDDEN = "was hidden by a person";

export async function hiddenByPerson(
  db: Firestore,
  edge: string,
): Promise<boolean> {
  return saidByPerson((await lastWords(db, [edge])).get(edge), "unpublish");
}

const onlyCopyPublic = (copy: Fields, run: Fields) =>
  pageIsPublic(copy) && !pageIsPublic(run);

/** Why `into`, a run of `holder`, cannot stand for its copy on `page`, or
 * null. */
async function twinRefusal(
  db: Firestore,
  copy: Fields,
  into: Fields | undefined,
  { id, page, holder }: { id: string; page: string; holder: string },
): Promise<string | null> {
  if (!into) return "is not there";
  if (into.deleted === true) return "was removed";
  if (into.type !== "election") return `is of type ${String(into.type)}`;
  if (into.source !== holder) return `is on ${String(into.source)}`;
  const [year, other] = [yearOf(copy), yearOf(into)];
  if (!year || year !== other) return `is of ${other ?? "no year"}`;
  const region = await db.collection("nodes").doc(String(into.target)).get();
  if (!pageIsPublic(region.data() ?? {})) return "is in a hidden region";
  // A merge fills a run in from a fuller one it finds on the page that goes.
  const lacks = onlyCopySays(copy, into).filter((what) => what !== "elected");
  if (page !== holder && lacks.length > 0) {
    return `lacks the ${lacks.join(", ")} of its copy`;
  }
  return onlyCopyPublic(copy, into) && (await hiddenByPerson(db, id))
    ? HIDDEN
    : null;
}

/** Takes a copy of a run off `page`, and puts up the run it is a copy of, on
 * `holder`, where only the copy was public. The line about it names what only
 * the copy said. */
export async function foldCopy(
  db: Firestore,
  work: Recording,
  item: Fold,
  page: string,
  holder: string,
): Promise<EdgeVerdict & { raised: boolean; line: string }> {
  const { edge, into: twin } = item;
  const stays = (verdict: Extract<EdgeVerdict, { act: false }>) => ({
    ...verdict,
    raised: false,
    line: `    ${verdict.done ? "done" : "SKIP"} ${edge}: ${verdict.why}`,
  });
  const read = async (id: string) => {
    const ref = db.collection("edges").doc(id);
    return { ref, data: work.after(ref, (await ref.get()).data()) };
  };
  const [copy, into] = await Promise.all([read(edge), read(twin)]);
  const check = checkEdge(
    copy.data,
    page,
    item.target,
    copy.data ? await edgeRevisions(db, edge) : [],
    "election",
    item.written_by,
  );
  if (!check.act) return stays(check);
  const ends = { id: twin, page, holder };
  const why = await twinRefusal(db, copy.data!, into.data, ends);
  if (why) return stays({ act: false, done: false, why: `${twin} ${why}` });

  const { batch } = work;
  await removeEdgeInBatch(db, batch, AUTHOR, copy.ref, copy.data!, item.reason);
  const raised = onlyCopyPublic(copy.data!, into.data!);
  if (raised) await putUp(db, work, into.ref, into.data!);
  const lost = onlyCopySays(copy.data!, into.data!);
  return {
    act: true,
    raised,
    line:
      `    fold ${edge} into ${twin}` +
      (raised ? ", put up" : "") +
      (lost.length > 0 ? `. Only the copy said: ${lost.join(", ")}` : ""),
  };
}

/** Publishes a relation as publish-runs.ts does: with an audit row only where
 * a script's take-down is the last word on it. */
async function putUp(
  db: Firestore,
  { batch }: Recording,
  ref: DocumentReference,
  data: Fields,
): Promise<void> {
  const revisions = await edgeRevisions(db, ref.id);
  const down =
    (await lastWords(db, [ref.id])).get(ref.id)?.action === "unpublish";
  publishEdgeInBatch(db, batch, ref, data, revisions, AUTHOR, down);
}

const text = (value: unknown) =>
  typeof value === "string" && value ? value : undefined;

/** Why the two pages are not the pair the review saw, or null. */
function pairRefusal(
  merge: Merge,
  duplicate: DocumentSnapshot,
  survivor: DocumentSnapshot,
): string | null {
  const pair = {
    duplicate_id: merge.duplicate,
    survivor_id: merge.survivor,
  };
  const refusal = mergeRefusal(pair, duplicate, survivor);
  if (refusal) return refusal;
  const [from, to] = [duplicate.data()!, survivor.data()!];
  const seen = [
    { id: merge.duplicate, data: from, expected: merge.expect.duplicate },
    { id: merge.survivor, data: to, expected: merge.expect.survivor },
  ];
  for (const { id, data, expected } of seen) {
    if (data.type !== "person") return `${id} is not a person`;
    if (data.deleted === true || data.merged_into) {
      return `${id} was removed or merged away since the review`;
    }
    if (data.name !== expected.name) {
      return `${id} is ${String(data.name)} now, the review saw ${expected.name}`;
    }
    if (registerEntry(data.rejestrIo) !== registerEntry(expected.link)) {
      return `${id} links ${String(data.rejestrIo ?? "nothing")} now, the review saw ${expected.link ?? "nothing"}`;
    }
    if ((text(data.content) ?? "") !== (expected.content ?? "")) {
      return `${id} has another description now than the review saw`;
    }
    const parties = asArray<string>(data.parties);
    if (!sameParties(parties, expected.parties)) {
      return `${id} names the parties ${partyNames(parties)} now, the review saw ${partyNames(expected.parties)}`;
    }
  }
  const differ = (a: string | undefined, b: string | undefined) =>
    a !== undefined && b !== undefined && a !== b;
  if (differ(registerEntry(from.rejestrIo), registerEntry(to.rejestrIo))) {
    return "two register entries are two people";
  }
  if (differ(text(from.birthDate), text(to.birthDate))) {
    return "two birth dates are two people";
  }
  return pageIsPublic(from) && !pageIsPublic(to)
    ? "the page that goes is public, the one that stays is not"
    : null;
}

/** `carriedFields` where the review says which parties stay, and whose list
 * was set by hand is not carried: the pin is about the list that goes. */
function carriedOnto(merge: Merge, duplicate: Fields, survivor: Fields) {
  const parties = sortParties(merge.parties);
  const carried = carriedFields(
    { ...duplicate, parties: [], partiesSource: null },
    { ...survivor, parties },
  );
  const { mainParty } = withOwnParties({ ...survivor, ...carried }, parties);
  if (mainParty !== undefined) {
    if (text(survivor.mainParty)) carried.mainParty = mainParty;
    else delete carried.mainParty;
  }
  if (!sameParties(asArray(survivor.parties as string[]), parties)) {
    carried.parties = parties;
  }
  return carried;
}

/** The documents of a collection by id, as `applyNodeMerge` wants them. */
async function stored(
  db: Firestore,
  collection: string,
  ids: readonly string[],
): Promise<Map<string, Fields>> {
  const refs = [...new Set(ids)].map((id) => db.collection(collection).doc(id));
  const found = await Promise.all(refs.map((ref) => ref.get()));
  return new Map(found.map((doc) => [doc.id, doc.data() ?? {}]));
}

/** Moves the notes and article facts of `page` onto the one it is merged into,
 * in commits of their own, as on /api/nodes/merge: a page can have hundreds of
 * facts. */
export async function carryAlong(
  { db, commit }: Pick<Run, "db" | "commit">,
  page: string,
  survivor: { id: string; name: string },
): Promise<void> {
  await carryLeftovers(db, await leftoversOn(db, page), survivor, () => {
    const moving = recording(db);
    const { batch } = moving;
    return { batch, commit: () => commit(moving, survivor.id, survivor.name) };
  });
}

type Merged = { counts: Partial<Counts>; lines: string[] };

/** Makes the commits of a merge, or says why it makes none. */
async function mergePages(
  { db, commit }: Pick<Run, "db" | "commit">,
  merge: Merge,
): Promise<Merged | { why: string }> {
  const { duplicate, survivor, reason } = merge;
  const pageOf = (id: string) => db.collection("nodes").doc(id).get();
  const [from, to] = await Promise.all([pageOf(duplicate), pageOf(survivor)]);
  const why = pairRefusal(merge, from, to);
  if (why) return { why };

  const name = String(to.data()!.name);
  const lines: string[] = [];
  const counts = { merges: 1, copies: 0, raised: 0, parties: 0, done: 0 };

  // A commit of its own, first: the merge is planned from what is left, and a
  // run cut short in between carries on from there.
  const folding = recording(db);
  for (const item of merge.folds) {
    const fold = await foldCopy(db, folding, item, duplicate, survivor);
    if (fold.act) counts.copies++;
    else if (fold.done) counts.done++;
    else return { why: `${item.edge}: ${fold.why}` };
    if (fold.raised) counts.raised++;
    lines.push(fold.line);
  }
  if (folding.size() > 0) await commit(folding, duplicate, name);

  const plan = await planNodeMerge(db, duplicate, survivor);
  plan.carried = carriedOnto(merge, from.data()!, to.data()!);
  const relations = await stored(
    db,
    "edges",
    plan.edges.flatMap(({ edge_id, duplicate_of }) =>
      duplicate_of ? [edge_id, duplicate_of] : [edge_id],
    ),
  );
  const votes = await stored(
    db,
    "votes",
    plan.votes.map((vote) => vote.from_id),
  );
  const leftovers = await leftoversOn(db, duplicate);
  const { notes, facts } = leftovers;
  const work = recording(db);
  applyNodeMerge(
    db,
    work.batch,
    AUTHOR,
    plan,
    reason,
    relations,
    to.data(),
    votes,
    leftovers,
  );
  const twins = await raiseTwins(db, work, plan, relations);
  if ("why" in twins) return twins;
  counts.raised += twins.length;
  lines.push(
    ...twins.map((twin) => `    put up ${twin}, whose public copy goes`),
  );
  // The night reads off the page a removed run is on whose it is not.
  const own = db.collection("edges").where("source", "==", duplicate);
  const verdicts = (await own.get()).docs.filter((doc) => {
    const { type, deleted, delete_reason } = doc.data();
    return (
      type === "election" && deleted === true && isVerdictRemoval(delete_reason)
    );
  });
  for (const { ref } of verdicts) work.batch.update(ref, { source: survivor });
  if (verdicts.length > 0) {
    lines.push(
      `    removed runs of namesakes that go along: ${verdicts.length}`,
    );
  }
  if (work.size() > MOST_WRITES) {
    return {
      why: `${work.size()} writes, past the ${MOST_WRITES} of a commit`,
    };
  }
  await commit(work, duplicate, name);
  await carryAlong({ db, commit }, duplicate, { id: survivor, name });
  if (notes.length + facts.length > 0) {
    lines.push(
      `    go along: ${notes.length} notes, ${facts.length} article facts`,
    );
  }

  const { moved, collapsed, enriched, review, self } = plan.counts;
  lines.push(
    `    relations: ${moved + review} moved, ` +
      `${collapsed + enriched + self} said already` +
      (review > 0 ? `, ${review} moved beside one just like it` : ""),
  );
  if (plan.carried.parties) {
    counts.parties = 1;
    lines.push(
      `    parties ${JSON.stringify(to.data()!.parties ?? [])} -> ` +
        JSON.stringify(plan.carried.parties),
    );
  }
  const others = Object.keys(plan.carried).filter((key) => key !== "parties");
  if (others.length > 0) lines.push(`    takes over: ${others.join(", ")}`);
  return { counts, lines };
}

/** Puts up each draft that a public relation of the page that goes folds onto,
 * so that no public post or run is lost with it. Their ids, or why not: one a
 * person hid. */
async function raiseTwins(
  db: Firestore,
  work: Recording,
  plan: MergePlan,
  relations: ReadonlyMap<string, Fields>,
): Promise<string[] | { why: string }> {
  const raised: string[] = [];
  for (const { edge_id, disposition, duplicate_of } of plan.edges) {
    if (disposition !== "collapsed" && disposition !== "enriched") continue;
    if (!duplicate_of || !pageIsPublic(relations.get(edge_id)!)) continue;
    const ref = db.collection("edges").doc(duplicate_of);
    const twin = work.after(ref, relations.get(duplicate_of))!;
    if (pageIsPublic(twin)) continue;
    if (await hiddenByPerson(db, duplicate_of)) {
      return { why: `${duplicate_of} ${HIDDEN}` };
    }
    await putUp(db, work, ref, twin);
    raised.push(duplicate_of);
  }
  return raised;
}

/** Folds one page of the plan into the other. It is tried in a rehearsal
 * first, so that a merge refused at its second commit has not made the first. */
export async function runMerge(run: Run, merge: Merge): Promise<void> {
  const { db, counts, say } = run;
  const { duplicate, survivor, expect } = merge;
  const title = `${duplicate} ${expect.duplicate.name} into ${survivor} ${expect.survivor.name}`;
  const page = await db.collection("nodes").doc(duplicate).get();
  if (page.data()?.merged_into === survivor) {
    // What a run cut short after the merge has left there.
    await carryAlong(run, duplicate, {
      id: survivor,
      name: expect.survivor.name,
    });
    counts.done++;
    say(`  ${title}: already merged`);
    return;
  }
  const trial = rehearsal(db);
  const tried = await mergePages(
    {
      db: trial,
      commit: async (work) => void (await work.commit(NO_LABEL, () => {})),
    },
    merge,
  );
  const merged = "why" in tried ? tried : await mergePages(run, merge);
  if ("why" in merged) {
    counts.refused++;
    say(`  SKIP ${title}: ${merged.why}`);
    return;
  }
  for (const [kind, count] of Object.entries(merged.counts)) {
    counts[kind as keyof Counts] += count;
  }
  say(`  ${title}`);
  for (const line of merged.lines) say(line);
}

const NO_LABEL = { page: "", name: "" };
