import { setTimeout } from "node:timers/promises";
import { getAuth } from "firebase-admin/auth";
import type { DocumentReference, Firestore } from "firebase-admin/firestore";
import { z } from "zod";
import { partiesOnlyBacked } from "../../app/utils/partyStatements";
import {
  edgeRevisions,
  publishEdgeInBatch,
  resolveEdgeEndpoints,
} from "../../server/utils/edgePublication";
import { notifyRevisionReviewed } from "../../server/utils/revisionNotifications";
import {
  applyRevisionInBatch,
  createRevisionTransaction,
  INTERNAL_FIELDS,
  rejectRevisionInBatch,
  relationEnds,
  sameStoredValue,
  withoutInternalFields,
} from "../../server/utils/revisions";
import { edgeEditSchema } from "../../shared/api";
import {
  CAMPAIGN_BATCH_GAP_MS,
  CAMPAIGN_BATCH_SIZE,
} from "../../shared/campaignPacing";
import type { PartyFields } from "../../shared/mainParty";
import { sortParties } from "../../shared/misc";
import {
  approvedRevisionId,
  asArray,
  edgeTypes,
  pageIsPublic,
  revisionCollection,
  revisionIsPending,
  type Revision,
} from "../../shared/model";
import { sameParties } from "../../shared/pageParties";
import {
  partyFieldsFor,
  partyTags,
  statedPartyFields,
} from "../../shared/partyTags";
import { AUTHOR, HIDDEN, hiddenByPerson, type Run } from "./person-merges";
import type { Recording } from "./receipt";

/**
 * The parts of remove-namesake-jobs.ts that do what an admin does by hand on
 * one page: settle a proposal, correct a job, put a relation up, add a party.
 */

type Fields = Record<string, unknown>;

/** What a relation said when it was reviewed, null for what it did not say. */
const seen = {
  name: z.string().nullable(),
  start_date: z.string().nullable(),
  end_date: z.string().nullable(),
};

/** A hidden relation of the page to put up. */
export const publicationSchema = z.object({
  edge: z.string().min(1),
  expect: z.object({
    type: z
      .enum(edgeTypes)
      .refine(
        (type) => type !== "election",
        "a candidacy goes up through publish-runs.ts",
      ),
    source: z.string().min(1),
    target: z.string().min(1),
    ...seen,
    /** The text beside it and the articles under it. A plan that names
     * neither saw neither. */
    content: z.string().nullable().default(null),
    references: z.array(z.string()).nullable().default(null),
  }),
});

/** A job of the page to correct. */
export const correctionSchema = z.object({
  edge: z.string().min(1),
  expect: z.object({ target: z.string().min(1), ...seen }),
  /** As the relation dialog sends them: "" takes a date off. */
  set: edgeEditSchema
    .pick({ name: true, start_date: true, end_date: true })
    .strict()
    .refine((set) => Object.keys(set).length > 0, "nothing to correct"),
});

/** What a page or a relation is, rather than says. */
const RELATION_IS = new Set(["type", "source", "target"]);

/** A proposal that waits on the page, or on a relation of it. */
export const proposalSchema = z
  .object({
    revision: z.string().min(1),
    /** The page or the relation it is about. */
    on: z.string().min(1),
    verdict: z.enum(["approve", "reject"]),
    /** Why it is turned down. Its author reads this in a mail. */
    reason: z.string().trim().min(1).optional(),
    /** Every field it would change, one it takes off included. */
    changes: z.record(
      z.string(),
      z.object({ from: z.unknown(), to: z.unknown() }),
    ),
    /** What to approve of one filed over an older page: these fields and no
     * other, as the review words them, "" for none. */
    set: z
      .record(
        z
          .string()
          .refine(
            (name) => !INTERNAL_FIELDS.has(name) && !RELATION_IS.has(name),
            "not a field to edit",
          ),
        z.union([z.string(), z.boolean(), z.array(z.string())]),
      )
      .optional(),
  })
  .refine(
    ({ verdict, reason }) => verdict === "approve" || reason !== undefined,
    "a rejection needs its reason",
  )
  .refine(
    ({ verdict, set }) => verdict === "approve" || set === undefined,
    "a rejection writes nothing",
  );

type Publication = z.infer<typeof publicationSchema>;
type Correction = z.infer<typeof correctionSchema>;
type Proposal = z.infer<typeof proposalSchema>;

/** A page while its step is taken: what it is written in, and its report. */
type Page = {
  run: Run;
  work: Recording;
  id: string;
  lines: string[];
};

/** A proposal this run has settled, for the mail to its author. */
export type Settled = {
  item: Proposal;
  revision: Revision;
  targetRef: DocumentReference;
  /** The page or the relation as it is left. */
  data: Fields;
};

/** "", null and an empty list say what a field that is not there says. */
const blank = (value: unknown) =>
  value === "" || (Array.isArray(value) && value.length === 0)
    ? null
    : (value ?? null);

const same = (a: unknown, b: unknown) => sameStoredValue(blank(a), blank(b));

function worded(value: unknown): string {
  const said = blank(value);
  if (said === null) return "none";
  return typeof said === "string" ? said : JSON.stringify(said);
}

type Changes = Proposal["changes"];

/** What approving `data` over `stored` changes, by field. A revision is all of
 * a page or a relation, so a field it leaves out goes. */
export function changesOf(
  stored: Fields,
  data: unknown,
  relation: boolean,
): Changes {
  const stated = (data ?? {}) as Fields;
  const now = withoutInternalFields(stored);
  const then: Fields = {
    ...withoutInternalFields(stated),
    ...(relation ? relationEnds(stored, stated) : {}),
    ...(stated.deleted === true ? { deleted: true } : {}),
  };
  const names = [...new Set([...Object.keys(now), ...Object.keys(then)])];
  return Object.fromEntries(
    names
      .filter((name) => !same(now[name], then[name]))
      .map((name) => [name, { from: blank(now[name]), to: blank(then[name]) }]),
  );
}

/** Each change as the report words it. */
const inWords = (changes: Changes): string =>
  Object.entries(changes)
    .map(([name, { from, to }]) => `${name} ${worded(from)} -> ${worded(to)}`)
    .join(", ");

/** The changes of `now` the review did not see, and the other way round. */
function unlike(now: Changes, reviewed: Changes): string[] {
  const names = new Set([...Object.keys(now), ...Object.keys(reviewed)]);
  return [...names].flatMap((name) => {
    const [is, was] = [now[name], reviewed[name]];
    if (!is) return [`it does not change ${name}`];
    if (was && same(is.from, was.from) && same(is.to, was.to)) return [];
    return [inWords({ [name]: is })];
  });
}

/** Whether a relation is the page's to fix. A job or a run is its person's
 * alone, as the parties of that page follow from it. */
const isOf = (page: string, { type, source, target }: Fields) =>
  source === page ||
  (target === page && type !== "employed" && type !== "election");

/** Why a relation of the page is not the one the review saw, or null. `now` is
 * the relation as the commit so far leaves it. */
function relationRefusal(
  page: string,
  { stored, now }: { stored?: Fields; now?: Fields },
  reviewed: Fields,
): string | null {
  if (!stored || !now) return "no such relation";
  if (now.deleted === true) return "was removed";
  if (!isOf(page, stored)) return "is not of this page";
  const other = Object.entries(reviewed).filter(
    ([name, was]) => !same(stored[name], was),
  );
  if (other.length === 0) return null;
  const each = other.map(
    ([name, was]) =>
      `${name} ${worded(stored[name])} now, the review saw ${worded(was)}`,
  );
  return each.join(", ");
}

/** Why a live relation cannot join its two pages, or null. */
async function endRefusal(
  db: Firestore,
  edge: string,
  stored: Fields,
): Promise<string | null> {
  const [source, target] = [String(stored.source), String(stored.target)];
  const ends = await resolveEdgeEndpoints(db, [{ id: edge, source, target }]);
  const hidden = ends.get(edge)!.blockedBy;
  return hidden.length === 0
    ? null
    : `${hidden.map(({ id, name }) => name ?? id).join(", ")} is not public`;
}

type StoredRevision = Revision & { id: string };

/** The proposal to change a relation that nobody has settled, as a refusal.
 *
 * `revisions` are the relation's, newest first. An import leaves the older
 * snapshots of a draft pending, and those propose nothing: they are from
 * before the one the relation shows. A person's always proposes something. */
function proposalRefusal(
  stored: Fields,
  revisions: readonly StoredRevision[],
): string | null {
  const says = ({ data }: StoredRevision) =>
    Object.keys(changesOf(stored, data, true)).length === 0;
  const shown = revisions.findIndex(
    (revision) => revision.status !== "rejected" && says(revision),
  );
  const proposes = ({ id, update_automatic }: StoredRevision) =>
    update_automatic !== true || id.startsWith("proposal_");
  const waiting = revisions.find(
    (revision, i) =>
      revision.status === "pending" &&
      !says(revision) &&
      (shown === -1 || i < shown || proposes(revision)),
  );
  return waiting ? `the proposal ${waiting.id} waits on it` : null;
}

/** A relation as it is stored, and as the commit so far leaves it, with its
 * revisions, the newest first. */
async function readRelation({ run, work }: Page, edge: string) {
  const { db } = run;
  const ref = db.collection("edges").doc(edge);
  const [snapshot, found] = await Promise.all([
    ref.get(),
    edgeRevisions(db, edge),
  ]);
  const revisions = found.map((revision) =>
    work.after(db.collection("revisions").doc(revision.id), revision),
  );
  const stored = snapshot.data();
  return { ref, stored, now: work.after(ref, stored), revisions };
}

/** A relation in a line of the report: its role or office, what it joins the
 * page to, and its dates. */
async function named(
  db: Firestore,
  relation: Fields,
  page: string,
): Promise<string> {
  const { source, target, position, name, type } = relation;
  const other = String(source === page ? target : source);
  const end = (await db.collection("nodes").doc(other).get()).data();
  const dates = [relation.start_date, relation.end_date].filter(Boolean);
  return (
    `${String(position || name || type)}, ${String(end?.name || other)}` +
    (dates.length > 0 ? ` (${dates.join(" - ")})` : "")
  );
}

function skip({ run, lines }: Page, what: string, why: string): void {
  run.counts.refused++;
  lines.push(`    SKIP ${what}: ${why}`);
}

function done({ run, lines }: Page, what: string, why: string): void {
  run.counts.done++;
  lines.push(`    done ${what}: ${why}`);
}

/** Whether settling a proposal tells anybody (`notifyRevisionReviewed`): not
 * about an import's, nor about the reviewer's own. */
function tellsAuthor(revision: Revision, reviewer: string | undefined) {
  const { update_user, update_automatic } = revision;
  return !!update_user && update_automatic !== true && update_user !== reviewer;
}

/** Why a waiting proposal cannot be settled as the plan says, or null. */
async function verdictRefusal(
  { run, id }: Page,
  { revision: name, on, verdict, changes }: Proposal,
  revision: Revision,
  stored: Fields | undefined,
): Promise<string | null> {
  const relation = revisionCollection(revision) === "edges";
  const data = revision.data as Fields;
  if (!stored) return `${on} is not there`;
  if (relation ? !isOf(id, stored) : on !== id) {
    return `${on} is not of this page`;
  }
  if (stored.deleted === true) return `${on} was removed`;
  const other = unlike(changesOf(stored, data, relation), changes);
  if (other.length > 0) return `not what the review saw: ${other.join(", ")}`;
  if (verdict === "reject") {
    const shown = approvedRevisionId(stored.revision_id) === name;
    return shown ? `it is what ${on} shows` : null;
  }
  if (data.deleted === true) return "it asks for a removal";
  return relation && pageIsPublic(stored)
    ? endRefusal(run.db, on, stored)
    : null;
}

/** Settles the proposals of a page as /api/revisions/approve and reject do,
 * bar what follows the commit: the mails (`tellAuthors`). The verdicts are the
 * reviewer's, not the script's: only a person's keep a hidden page from the
 * declarations automation (`keptHidden` and `turnedDown` in
 * server/utils/declarationPublish.ts). */
export async function settleProposals(
  page: Page,
  proposals: readonly Proposal[],
): Promise<Settled[]> {
  const { run, work, id, lines } = page;
  const { db, counts, reviewer } = run;
  const signer = { uid: reviewer! };
  const settled: Settled[] = [];
  for (const item of proposals) {
    const { revision: name, on, verdict } = item;
    const ref = db.collection("revisions").doc(name);
    const revision = (await ref.get()).data() as Revision | undefined;
    if (!revision || (revision.node_id ?? revision.nodeId) !== on) {
      skip(page, name, `no such proposal on ${on}`);
      continue;
    }
    const approves = verdict === "approve";
    if (!revisionIsPending(revision)) {
      const already = revision.status === (approves ? "approved" : "rejected");
      (already ? done : skip)(page, name, `${revision.status} already`);
      continue;
    }
    const relation = revisionCollection(revision) === "edges";
    const targetRef = db.collection(relation ? "edges" : "nodes").doc(on);
    const stored = (await targetRef.get()).data();
    // A proposal is all of the page or the relation, so the second one approved
    // as it was filed would undo the first.
    const another = settled.some(
      ({ item: { on: other, verdict: was } }) =>
        approves && !item.set && was === "approve" && other === on,
    );
    const why = another
      ? `another proposal on ${on} is approved before it`
      : await verdictRefusal(page, item, revision, stored);
    if (why) {
      skip(page, name, why);
      continue;
    }

    const { batch } = work;
    const now = work.after(targetRef, stored!);
    // Where not all of a proposal is approved, it is filed again as what is:
    // the page goes on saying what its approved revision says, and loses no
    // field it has gained since.
    const part = item.set && { ...withoutInternalFields(now), ...item.set };
    const filed = part ? { ...revision, data: part } : revision;
    if (part) batch.update(ref, { data: part });
    if (approves) {
      // What the plan names is what the review agreed to lose.
      const overwriteNewer = Object.keys(item.set ?? item.changes);
      applyRevisionInBatch(db, batch, ref, filed, now, signer, {
        overwriteNewer,
      });
      counts.approved++;
    } else {
      rejectRevisionInBatch(db, batch, ref, targetRef, signer, item.reason!);
      counts.rejected++;
    }
    const data = work.after(targetRef, stored!);
    settled.push({ item, revision: filed, targetRef, data });

    const about = on === id ? "the page" : await named(db, stored!, id);
    const written = part ? changesOf(now, part, relation) : item.changes;
    const told = tellsAuthor(revision, reviewer);
    if (told) counts.mailed++;
    lines.push(
      `    ${verdict} ${name} on ${about}${part ? ", for this alone" : ""}: ` +
        (inWords(written) || "no change") +
        (told ? ". Its author is mailed" : ""),
    );
  }
  return settled;
}

/** Why the authors of proposals cannot be mailed from here, or null. Asked
 * before anything is written: no later run mails about a settled proposal. */
export async function whyNoMail(reviewer: string): Promise<string | null> {
  try {
    await getAuth().getUser(reviewer);
    return null;
  } catch (error) {
    return `the reviewer's account cannot be read: ${(error as Error).message}`;
  }
}

/** Mails the authors of the proposals a commit has settled, as the buttons do
 * (`notifyRevisionReviewed`), and says what became of each mail: a second run
 * finds the proposal settled and sends none. No faster than campaign mail
 * leaves: past Mailgun's rate a message is lost, not late
 * (shared/campaignPacing.ts). */
export async function tellAuthors(
  { db, say, reviewer }: Pick<Run, "db" | "say" | "reviewer">,
  settled: readonly Settled[],
  siteUrl: string,
): Promise<void> {
  for (const { item, revision, targetRef, data } of settled) {
    if (!tellsAuthor(revision, reviewer)) continue;
    const { revision: revisionId, verdict, reason } = item;
    const outcome = await notifyRevisionReviewed(db, {
      ...(verdict === "approve"
        ? { decision: "approved", published: pageIsPublic(data) }
        : { decision: "rejected", reason: reason! }),
      revisionId,
      revision,
      targetRef,
      reviewerUid: reviewer!,
      siteUrl,
    });
    say(`    mail about ${revisionId}: ${outcome}`);
    if (outcome === "sent") {
      await setTimeout(CAMPAIGN_BATCH_GAP_MS / CAMPAIGN_BATCH_SIZE);
    }
  }
}

/** Corrects jobs of a page as an admin's edit in the relation dialog does. */
export async function correctJobs(
  page: Page,
  corrections: readonly Correction[],
): Promise<void> {
  const { run, work, id, lines } = page;
  for (const { edge, expect, set } of corrections) {
    const relation = await readRelation(page, edge);
    const { ref, stored, now, revisions } = relation;
    const changes: Changes = Object.fromEntries(
      Object.entries(set)
        .filter(([name, to]) => !same(now?.[name], to))
        .map(([name, to]) => [name, { from: now?.[name], to }]),
    );
    if (now && now.deleted !== true && Object.keys(changes).length === 0) {
      done(page, edge, "says so already");
      continue;
    }
    const reviewed = { type: "employed", ...expect };
    const why =
      relationRefusal(id, relation, reviewed) ??
      proposalRefusal(stored!, revisions);
    if (why) {
      skip(page, edge, why);
      continue;
    }
    createRevisionTransaction(
      run.db,
      work.batch,
      AUTHOR,
      ref,
      { ...withoutInternalFields(now!), ...set },
      {
        stored: now,
        approve: true,
        published: now!.published === true,
        onlyChanges: true,
      },
    );
    run.counts.corrected++;
    const what = await named(run.db, now!, id);
    lines.push(`    correct ${what}: ${inWords(changes)}`);
  }
}

/** Puts up hidden relations of a page as /api/edges/publish does, bar the
 * parties that follow, which go into the page's own revision. The ones that
 * went up. */
export async function putUpRelations(
  page: Page,
  publications: readonly Publication[],
): Promise<Fields[]> {
  const { run, work, id, lines } = page;
  const { db, counts } = run;
  const up: Fields[] = [];
  for (const { edge, expect } of publications) {
    const relation = await readRelation(page, edge);
    const { ref, stored, now, revisions } = relation;
    if (now && pageIsPublic(now)) {
      done(page, edge, "public already");
      continue;
    }
    const why =
      relationRefusal(id, relation, expect) ??
      (await endRefusal(db, edge, stored!)) ??
      proposalRefusal(stored!, revisions) ??
      ((await hiddenByPerson(db, edge)) ? HIDDEN : null);
    if (why) {
      skip(page, edge, why);
      continue;
    }
    publishEdgeInBatch(db, work.batch, ref, now!, revisions, AUTHOR);
    counts.up++;
    up.push(work.after(ref, stored!));
    lines.push(`    put up ${await named(db, now!, id)}`);
  }
  return up;
}

/** Party tags to put on a page: its own parties, drawn full, the ones it is
 * only tied to, drawn pale, and its main party. */
type Tags = { full: string[]; pale: string[]; main?: string };

/** The party fields a page stores with these tags on it, as the tag menu saves
 * them; undefined where it stores them already, and pinned where `pin` asks
 * for that. `shown` are the page's relations a reader sees: a party that only a
 * PKW backing among them names is drawn full once it is confirmed. */
export function withTags(
  page: PartyFields,
  shown: Parameters<typeof partiesOnlyBacked>[0],
  { full, pale, main }: Tags,
  pin: boolean,
) {
  const onlyBacked = [...partiesOnlyBacked(shown)];
  const others = partyTags(page, onlyBacked).filter(
    ({ party }) => !full.includes(party) && !pale.includes(party),
  );
  const drawn = (tie: boolean) =>
    others.filter((tag) => !!tag.tie === tie).map((tag) => tag.party);
  const fields = partyFieldsFor(
    page,
    { full: [...drawn(false), ...full], pale: [...drawn(true), ...pale] },
    onlyBacked,
  );
  if (main !== undefined) fields.mainParty = main;
  const stated = statedPartyFields(page, fields);
  const held = (name: string) => (page as Fields)[name];
  const list = (name: string) => asArray(held(name) as string[] | undefined);
  const stays = Object.entries(stated).every(([name, value]) =>
    typeof value === "string"
      ? value === (held(name) ?? "")
      : sameParties(value, list(name)),
  );
  const pinned = held("partiesSource") === "manual";
  if (stays && (pinned || !pin)) return undefined;
  const own = list("parties");
  const parties = sameParties(fields.parties, own)
    ? own
    : sortParties(fields.parties);
  return { ...stated, parties };
}
