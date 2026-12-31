import { parseArgs } from "node:util";
import {
  FieldValue,
  Timestamp,
  type Firestore,
  type WriteBatch,
} from "firebase-admin/firestore";
import { z } from "zod";
import {
  clashingCandidacies,
  proposalWaits,
  readNodes,
} from "../../server/utils/declarationPublish";
import {
  EDGE_PUBLISH_CHUNK,
  edgeRevisionsForMany,
  publishEdgeInBatch,
} from "../../server/utils/edgePublication";
import {
  fileAddedParties,
  readPersonPage,
  type PersonPage,
} from "../../server/utils/pageParties";
import { sameStoredValue } from "../../server/utils/revisions";
import type { AuditEntry } from "../../shared/audit";
import { registerEntry } from "../../shared/identifiers";
import {
  approvedRevisionId,
  asArray,
  pageIsPublic,
  type Edge,
  type Revision,
} from "../../shared/model";
import { partiesAfterApproval } from "../../shared/pageParties";
import {
  connect,
  firstOf,
  lastWords,
  linkTo,
  openFile,
  parseAs,
  partyNames,
  runScript,
  saidByPerson,
  UsageError,
  whyNotNow,
} from "./reviewedRun";
import { receiptBeside } from "../migrate/receiptFile";

/**
 * Publishes the draft candidacies of a reviewed plan on person pages that are
 * public already, or takes them off again (decision on 2026-12-23).
 *
 * A run goes up as from the publish dialog: approved where it has no approved
 * revision, and its party added to a page whose list no person set
 * (shared/pageParties.ts). All of a page is one commit, so a run cut short
 * leaves whole pages, and running it again carries on.
 *
 * A run that is not what the plan says any more, or that somebody turned down,
 * hid or proposed to change, is refused with the reason, and the others go on
 * (`runRefusal`). So is one that would put the page in two places in one
 * election, and every run of a page that is somebody else's by now
 * (`pageRefusal`).
 *
 * Signed as a migration, with audit rows only where a script's take-down is
 * the last word: /aktywnosc reads 20,000 of them at most. The receipt, saved
 * beside the plan before each page's commit, is the record, and all `--undo`
 * has to go by.
 *
 * Usage, from frontend/ after `npx nuxt prepare`:
 *   run() { npx tsx --tsconfig .nuxt/tsconfig.server.json scripts/ops/publish-runs.ts "$@"; }
 *   run --input plan.json                             # dry run, emulator
 *   run --input plan.json --prod                      # dry run, PRODUCTION
 *   run --input plan.json --prod --limit 10 --commit  # the first ten pages
 *   run --undo plan-receipt-<time>.json --prod --commit
 * `--only <page id>` takes that one page.
 */

const AUTHOR = { uid: "migration:publish-own-candidacies" };

/** A run as the plan's reviewer saw it. */
const planRunSchema = z.object({
  edge: z.string().min(1),
  target: z.string().min(1),
  year: z.coerce.string().regex(/^\d{4}$/, "a year"),
  office: z.string().nullable(),
  committee: z.string().nullable(),
  elected: z.boolean(),
});

const planPageSchema = z.object({
  page: z.string().min(1),
  name: z.string().min(1),
  /** Its birth date and register link, by which the runs were matched. */
  born: z.string().nullable(),
  link: z.string().nullable(),
  runs: z.array(planRunSchema).min(1).max(EDGE_PUBLISH_CHUNK),
});

type PlanRun = z.infer<typeof planRunSchema>;
export type PlanPage = z.infer<typeof planPageSchema>;

/** A revision's verdict before the run, null for a field it did not have. */
const verdictSchema = z.object({
  id: z.string(),
  status: z.string().nullable(),
  review_user: z.string().nullable(),
  /** A Timestamp as its two numbers, anything else as it was stored. */
  review_time: z.unknown(),
  reject_reason: z.string().nullable(),
});

/** What a page names, and the revision it points at. */
const partyStateSchema = z.object({
  parties: z.unknown(),
  mainParty: z.string().nullable(),
  revision: z.string().nullable(),
});

const receiptPageSchema = z.object({
  page: z.string(),
  name: z.string(),
  runs: z.array(
    z.object({
      edge: z.string(),
      /** The approved revision it pointed at before. */
      pointer: z.string().nullable(),
      /** The one approved as it went up, where it pointed at none. */
      approved: verdictSchema.nullable(),
    }),
  ),
  /** Null where the list stayed as it was. */
  parties: z
    .object({ before: partyStateSchema, after: partyStateSchema })
    .nullable(),
});

const receiptSchema = z.object({
  target: z.string(),
  at: z.string(),
  pages: z.array(receiptPageSchema),
});

type Verdict = z.infer<typeof verdictSchema>;
export type ReceiptPage = z.infer<typeof receiptPageSchema>;
type ReceiptRun = ReceiptPage["runs"][number];

type StoredRevision = Revision & { id: string };

export function parsePlan(text: string): PlanPage[] {
  const { pages } = parseAs(
    z.object({ pages: z.array(planPageSchema).min(1) }),
    text,
  );
  const runs = pages.flatMap((page) => page.runs);
  if (new Set(pages.map(({ page }) => page)).size < pages.length) {
    throw new UsageError("Two entries are of the same page");
  }
  if (new Set(runs.map(({ edge }) => edge)).size < runs.length) {
    throw new UsageError("Two runs are the same relation");
  }
  return pages;
}

export function parseReceipt(text: string) {
  return parseAs(receiptSchema, text);
}

/** The pages a command takes: the one `only` names, or the first `limit`. */
export function pickPages<T extends { page: string }>(
  pages: readonly T[],
  { only, limit }: { only?: string; limit?: string },
): T[] {
  const kept = pages.filter(({ page }) => only === undefined || page === only);
  if (kept.length === 0) throw new UsageError(`No page is „${only}”`);
  return firstOf(kept, limit);
}

/** What one page's commit holds, and what is left out of it. */
type Work = {
  batch: WriteBatch;
  receipt: ReceiptPage;
  already: number;
  refused: { run: string; why: string }[];
};

function pageRefusal(page: PersonPage | null, plan: PlanPage): string | null {
  if (!page) return "no person page there, or removed or merged away";
  const { data } = page;
  if (!pageIsPublic(data)) return "the page is not public";
  if (data.needs_split) return "the page is marked as two people";
  const changed = notSame({
    name: data.name === plan.name,
    "birth date": (data.birthDate || null) === (plan.born || null),
    "register link": registerEntry(data.rejestrIo) === registerEntry(plan.link),
  });
  return changed.length > 0
    ? `the page is not as in the plan: ${changed.join(", ")}`
    : null;
}

const notSame = (same: Record<string, boolean>): string[] =>
  Object.entries(same).flatMap(([field, kept]) => (kept ? [] : [field]));

/** What the plan says of a run and the relation does not any more. */
function changedFields(run: PlanRun, edge: Edge): string[] {
  return notSame({
    place: edge.target === run.target,
    year: edge.start_date?.slice(0, 4) === run.year,
    office: (edge.position || null) === (run.office || null),
    committee: (edge.committee || null) === (run.committee || null),
    result: (edge.elected === true) === run.elected,
  });
}

/** Why a listed draft stays one, or null. */
function runRefusal(
  run: PlanRun,
  edge: Edge | undefined,
  known: {
    regions: Awaited<ReturnType<typeof readNodes>>;
    revisions: ReadonlyMap<string, readonly StoredRevision[]>;
    words: Awaited<ReturnType<typeof lastWords>>;
  },
): string | null {
  if (!edge) return "not a relation of the page";
  if (edge.deleted === true) return "removed";
  if (edge.type !== "election") return "not a candidacy";
  const changed = changedFields(run, edge);
  if (changed.length > 0) return `not as in the plan: ${changed.join(", ")}`;
  if (!pageIsPublic(known.regions.get(edge.target) ?? {})) {
    return "its region is not public";
  }
  const revisions = known.revisions.get(run.edge) ?? [];
  if (revisions.some(({ status }) => status === "rejected")) {
    return "a revision of it was rejected";
  }
  if (proposalWaits(revisions)) return "a person's proposal waits";
  return saidByPerson(known.words.get(run.edge), "unpublish")
    ? "hidden by a person"
    : null;
}

/** A field as it was, or off again where there was none. */
const orGone = (value: unknown) => value ?? FieldValue.delete();

function verdictOf(revision: StoredRevision): Verdict {
  const { id, status, review_user, review_time, reject_reason } = revision;
  return {
    id,
    status: status ?? null,
    review_user: review_user ?? null,
    review_time:
      review_time instanceof Timestamp
        ? { seconds: review_time.seconds, nanoseconds: review_time.nanoseconds }
        : (review_time ?? null),
    reject_reason: reject_reason ?? null,
  };
}

/** The fields `verdictOf` read, as an update that puts them back. */
function verdictFields({ id: _id, review_time, ...rest }: Verdict) {
  const { seconds, nanoseconds } = (review_time ?? {}) as Partial<Timestamp>;
  const at =
    seconds === undefined ? review_time : new Timestamp(seconds, nanoseconds!);
  const fields = Object.entries({ ...rest, review_time: at });
  return Object.fromEntries(fields.map(([key, was]) => [key, orGone(was)]));
}

function partyState(data: PersonPage["data"]) {
  return {
    parties: (data.parties ?? null) as unknown,
    mainParty: (data.mainParty ?? null) as string | null,
    revision: approvedRevisionId(data.revision_id) ?? null,
  };
}

/** The commit that puts a page's runs up. */
async function publishing(db: Firestore, step: PlanPage): Promise<Work> {
  const page = await readPersonPage(db, step.page);
  const batch = db.batch();
  const receipt: ReceiptPage = {
    page: step.page,
    name: step.name,
    runs: [],
    parties: null,
  };
  const label = ({ year, office }: PlanRun) => [year, office || "?"].join(" ");
  const unfit = pageRefusal(page, step);
  if (!page || unfit) {
    const refused = step.runs.map((run) => ({ run: label(run), why: unfit! }));
    return { batch, receipt, already: 0, refused };
  }

  const relations = new Map(page.relations.map(({ id, data }) => [id, data]));
  const liveRuns = page.relations.filter(
    ({ data }) => data.type === "election" && pageIsPublic(data),
  );
  const up = liveRuns.filter(({ id }) =>
    step.runs.some(({ edge }) => edge === id),
  );
  const drafts = step.runs.filter(({ edge }) =>
    up.every(({ id }) => id !== edge),
  );
  const ids = drafts.map(({ edge }) => edge);
  const [regions, revisions, words] = await Promise.all([
    readNodes(
      db,
      drafts.map(({ target }) => target),
    ),
    edgeRevisionsForMany(db, ids),
    lastWords(db, ids),
  ]);

  const known = { regions, revisions, words };
  const why = new Map(
    drafts.map((run) => [
      run.edge,
      runRefusal(run, relations.get(run.edge), known),
    ]),
  );
  const fit = page.relations.filter(({ id }) => why.get(id) === null);
  const clashing = clashingCandidacies(step.page, [...liveRuns, ...fit]);
  const going = fit.filter(({ id }) => !clashing.has(id));
  for (const { id } of fit) {
    if (clashing.has(id)) why.set(id, "would stand in two places at once");
  }

  receipt.runs = going.map(({ id, data }) => {
    const own = revisions.get(id) ?? [];
    const { approvedRevision } = publishEdgeInBatch(
      db,
      batch,
      db.collection("edges").doc(id),
      data as unknown as Record<string, unknown>,
      own,
      AUTHOR,
      // A row only where the log's last word on it is a script's take-down: the
      // night allows nothing public after one.
      words.get(id)?.action === "unpublish",
    );
    const approved = own.find((revision) => revision.id === approvedRevision);
    return {
      edge: id,
      pointer: approvedRevisionId(data.revision_id) ?? null,
      approved: approved ? verdictOf(approved) : null,
    };
  });

  const after = {
    ...page,
    relations: page.relations.map((relation) =>
      going.includes(relation)
        ? { ...relation, data: { ...relation.data, published: true } }
        : relation,
    ),
  };
  const listed = [...up, ...going].map(({ data }) => data);
  const filed = fileAddedParties(db, batch, AUTHOR, after, listed);
  if (filed) {
    const before = partyState(page.data);
    receipt.parties = { before, after: { ...before, ...filed } };
  }
  // The list above is made from the page as it was read: not over what somebody
  // has set on it since, nor runs onto a page hidden since.
  const now = (await page.ref.get()).data() ?? {};
  if (
    !pageIsPublic(now) ||
    !sameStoredValue(partyState(now), partyState(page.data))
  ) {
    const why = "somebody changed the page this minute";
    return {
      batch,
      receipt: { ...receipt, runs: [], parties: null },
      already: up.length,
      refused: drafts.map((run) => ({ run: label(run), why })),
    };
  }
  return {
    batch,
    receipt,
    already: up.length,
    refused: drafts.flatMap((run) => {
      const reason = why.get(run.edge);
      return reason ? [{ run: label(run), why: reason }] : [];
    }),
  };
}

/** What a run of the receipt is not any more, or null where it is as it was
 * left. */
function changedSince(
  left: ReceiptRun,
  edge: Edge | undefined,
  revisions: readonly StoredRevision[],
  last: AuditEntry | undefined,
  at: string,
): string | null {
  if (!edge) return "not a relation of the page any more";
  if (!pageIsPublic(edge)) return "not public any more";
  // The run files no audit rows, so this is somebody putting it up again.
  if (saidByPerson(last, "publish") && last!.at > at) {
    return "published by a person since";
  }
  const { approved, pointer } = left;
  const now = approvedRevisionId(edge.revision_id) ?? null;
  if (now !== (approved?.id ?? pointer)) return "edited since";
  if (!approved) return null;
  const revision = revisions.find(({ id }) => id === approved.id);
  return revision?.status === "approved" && revision.review_user === AUTHOR.uid
    ? null
    : "reviewed since";
}

/** The commit that puts a page of the receipt of `at` back as it was. */
async function undoing(
  db: Firestore,
  left: ReceiptPage,
  at: string,
): Promise<Work> {
  const batch = db.batch();
  const work: Work = {
    batch,
    receipt: { ...left, runs: [], parties: null },
    already: 0,
    refused: [],
  };
  const page = await readPersonPage(db, left.page);
  const relations = new Map(page?.relations.map(({ id, data }) => [id, data]));
  const ids = left.runs.map(({ edge }) => edge);
  const [revisions, words] = await Promise.all([
    edgeRevisionsForMany(db, ids),
    lastWords(db, ids),
  ]);
  const revisionRef = (id: string) => db.collection("revisions").doc(id);

  let staysUp = false;
  for (const run of left.runs) {
    const { edge: id } = run;
    const edge = relations.get(id);
    const own = revisions.get(id) ?? [];
    const why = changedSince(run, edge, own, words.get(id), at);
    if (why) {
      work.refused.push({ run: run.edge, why });
      staysUp ||= !!edge && pageIsPublic(edge);
      continue;
    }
    work.receipt.runs.push(run);
    const { approved } = run;
    batch.update(db.collection("edges").doc(run.edge), {
      published: false,
      ...(approved ? { revision_id: FieldValue.delete() } : {}),
    });
    if (approved) {
      batch.update(revisionRef(approved.id), verdictFields(approved));
    }
  }

  if (!left.parties) return work;
  const { before, after } = left.parties;
  const others = page?.relations.filter(
    ({ id, data }) =>
      data.type === "election" && pageIsPublic(data) && !ids.includes(id),
  );
  const list = { parties: before.parties as string[] | null };
  if (!page || !sameStoredValue(partyState(page.data), after)) {
    work.refused.push({ run: "party list", why: "edited since" });
  } else if (staysUp) {
    work.refused.push({ run: "party list", why: "a run of it stays up" });
  } else if (
    partiesAfterApproval(list, others?.map(({ data }) => data) ?? [], false)
  ) {
    const why = "another public run names a party it adds";
    work.refused.push({ run: "party list", why });
  } else {
    work.receipt.parties = { before: after, after: before };
    batch.update(page.ref, {
      parties: orGone(before.parties),
      mainParty: orGone(before.mainParty),
      revision_id: orGone(before.revision && revisionRef(before.revision)),
    });
    // The run's own, which nothing points at now.
    batch.delete(revisionRef(after.revision!));
  }
  return work;
}

export type Outcome = {
  /** Pages written, and the runs and party lists on them; on a dry run, those
   * that would be. */
  pages: number;
  runs: number;
  lists: number;
  already: number;
  refused: { page: string; name: string; run: string; why: string }[];
  /** Why the run ended before the last page, if it did. */
  stopped: string | null;
};

/** Commits the work of one page after another; without `commit`, only says
 * what it is. */
async function onEach<T extends { page: string; name: string }>(
  pages: readonly T[],
  commit: boolean,
  workOn: (page: T) => Promise<Work>,
  save: (page: ReceiptPage) => void = () => {},
): Promise<Outcome> {
  const outcome: Outcome = {
    pages: 0,
    runs: 0,
    lists: 0,
    already: 0,
    refused: [],
    stopped: null,
  };
  for (const each of pages) {
    outcome.stopped = commit ? await whyNotNow() : null;
    if (outcome.stopped) break;
    const { page, name } = each;
    const { batch, receipt, already, refused } = await workOn(each);
    const { runs, parties } = receipt;
    outcome.already += already;
    outcome.refused.push(...refused.map((row) => ({ page, name, ...row })));
    if (runs.length === 0 && !parties) continue;
    if (commit) {
      save(receipt);
      await batch.commit();
    }
    outcome.pages++;
    outcome.runs += runs.length;
    if (parties) outcome.lists++;
    const [from, to] = [parties?.before, parties?.after].map((state) =>
      partyNames(asArray(state?.parties as string[] | null)),
    );
    const change = parties ? `, parties: ${from} -> ${to}` : "";
    console.log(`${name}, runs: ${runs.length}${change}  ${linkTo(page)}`);
  }
  return outcome;
}

/** Puts up the runs of the plan. `save` gets a page's receipt before its
 * commit, so nothing is up that no receipt names. */
export function publishRuns(
  db: Firestore,
  pages: readonly PlanPage[],
  commit: boolean,
  save: (page: ReceiptPage) => void,
): Promise<Outcome> {
  return onEach(pages, commit, (page) => publishing(db, page), save);
}

/** Puts the pages of a receipt back as they were. */
export function undoRuns(
  db: Firestore,
  { at, pages }: { at: string; pages: readonly ReceiptPage[] },
  commit: boolean,
): Promise<Outcome> {
  return onEach(pages, commit, (page) => undoing(db, page, at));
}

/** What the run did, under the headings `did` and `left`: the refused by
 * their reason, then the totals. */
export function report(outcome: Outcome, did: string, left: string): void {
  const { pages, runs, lists, already, refused, stopped } = outcome;
  for (const why of new Set(refused.map((row) => row.why))) {
    const rows = refused.filter((row) => row.why === why);
    console.log(`\n${left}, ${why}: ${rows.length}`);
    for (const page of new Set(rows.map((row) => row.page))) {
      const own = rows.filter((row) => row.page === page);
      const names = own.map((row) => row.run).join(", ");
      console.log(`  ${own[0]!.name}: ${names}  ${linkTo(page)}`);
    }
  }
  console.log(
    `\n${did}: ${runs} runs on ${pages} pages, party lists changed: ${lists}. ` +
      `Already public: ${already}. ${left}: ${refused.length}.`,
  );
  if (pages > 0) {
    console.log("Readers may see the old pages for up to six hours.");
  }
  if (stopped) console.log(`Stopped: ${stopped}. Run it again later.`);
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      input: { type: "string" },
      undo: { type: "string" },
      only: { type: "string" },
      limit: { type: "string" },
      prod: { type: "boolean", default: false },
      commit: { type: "boolean", default: false },
    },
  });
  const { commit } = values;
  const { path, text } = openFile(values);
  const { db, target } = await connect(values);

  if (values.undo) {
    const receipt = parseReceipt(text);
    if (receipt.target !== target) {
      throw new UsageError(`That receipt is from ${receipt.target}`);
    }
    const pages = pickPages(receipt.pages, values);
    console.log(`${pages.length} of ${receipt.pages.length} pages:`);
    const outcome = await undoRuns(db, { at: receipt.at, pages }, commit);
    report(outcome, commit ? "Taken off" : "Would take off", "Left alone");
    return;
  }

  const plan = parsePlan(text);
  const pages = pickPages(plan, values);
  console.log(`${pages.length} of ${plan.length} pages:`);
  const receipt = receiptBeside<ReceiptPage>(path, { target });
  try {
    const outcome = await publishRuns(db, pages, commit, receipt.save);
    report(outcome, commit ? "Published" : "Would publish", "Refused");
  } finally {
    receipt.say();
  }
}

if (process.argv[1]?.endsWith("publish-runs.ts")) runScript(main);
