import { parseArgs } from "node:util";
import type { DocumentReference, Firestore } from "firebase-admin/firestore";
import { z } from "zod";
import { recordAudit } from "../../server/utils/audit";
import { afterHandPublication } from "../../server/utils/declarationDecisions";
import { removeEdgeInBatch } from "../../server/utils/edgeRemoval";
import {
  EDGE_PUBLISH_CHUNK,
  edgeRevisions,
  fetchEdgesForNode,
  unpublishEdgeInBatch,
} from "../../server/utils/edgePublication";
import {
  edgeDocumentId,
  edgeIdentity,
  type EdgeLike,
} from "../../server/utils/edges";
import { campaignQueue } from "../../server/utils/mailCampaigns";
import { readPersonPage } from "../../server/utils/pageParties";
import { setPagePublished } from "../../server/utils/pagePublication";
import {
  createRevisionTransaction,
  withoutInternalFields,
} from "../../server/utils/revisions";
import { registerEntry } from "../../shared/identifiers";
import { CONTENT_CHANGED_AT } from "../../shared/lastmod";
import { withOwnParties } from "../../shared/mainParty";
import { partyColors, sortParties } from "../../shared/misc";
import { asArray, pageIsPublic } from "../../shared/model";
import { partiesAfterApproval, sameParties } from "../../shared/pageParties";
import { showsCandidacyAndPaidPost } from "../../shared/partyFloor";
import {
  connect,
  openFile,
  parseAs,
  partyNames,
  runScript,
  UsageError,
  whyNotNow,
} from "../ops/reviewedRun";
import {
  correctionSchema,
  correctJobs,
  proposalSchema,
  publicationSchema,
  putUpRelations,
  settleProposals,
  tellAuthors,
  whyNoMail,
  withTags,
} from "./page-fixes";
import {
  AUTHOR,
  carryAlong,
  checkEdge,
  foldCopy,
  foldSchema,
  mergeSchema,
  runMerge,
  writtenBy,
  type Counts,
  type Run,
} from "./person-merges";
import {
  ChangedMeanwhile,
  commitSchema,
  recording,
  rehearsal,
  undoing,
  type CommitReceipt,
  type Recording,
} from "./receipt";
import { receiptBeside } from "./receiptFile";
import { reportRemaining } from "./remaining";

export { checkEdge } from "./person-merges";

/**
 * Carries out a plan of fixes to pages that somebody has reviewed page by page:
 * first of all, takes a namesake's jobs off a person's page.
 *
 * Until 2026-10-07 `people_merged` joined the rejestr.io entries of one name and
 * birth year into one row, and the row's payload carried both people's posts to
 * whichever page it reached. One entry is one row now, and the ingest never
 * matches a page that links another entry (`linksAnotherEntry` in
 * server/api/ingest/person.post.ts), but what the old rows wrote stays on the
 * pages, and namesakes' jobs came to them by other paths too.
 *
 * NOTHING HERE DECIDES WHOSE A JOB IS. Relations carry no record of the entry
 * they were read off (see `/api/nodes/split`), so that is a reviewer's
 * judgement, and the plan is where it is written down, each step with its
 * reason. It names people, so it stays out of the repository.
 *
 * Per page, in one commit, so no page is left half done:
 *   - `set_link`: an approved revision giving the page the register link of the
 *     person it is about, where its own was the namesake's or missing. Not
 *     where another live page already links that entry: that is a merge. "" for
 *     none, where the person has no entry: only beside a birth date, as the
 *     next upload gives a page without one the same namesake's link again.
 *   - `set_birth_date`: the register entry's birth date, in that same revision
 *     (or one of its own), where the page stores another person's. The ingest
 *     only fills a date a page lacks (`updatedPerson`), so a corrected link
 *     alone would leave the namesake's date there for good.
 *   - `remove`: the soft delete an administrator's „Usuń powiązanie” makes
 *     (`removeEdgeInBatch`), with the reason.
 *   - `move`: the job removed here and written, approved and unpublished, on
 *     the page of the entry it belongs to. A copy rather than a re-pointed
 *     `source`, so that this page keeps the removal and its reason. Where that
 *     page already says it, the job is only removed here.
 *   - `new_pages`: a draft page - name, link, birth date - for an entry that
 *     has none, to take its moved jobs. A second run finds it by its link and
 *     makes no other.
 *   - `remove_runs`: a namesake's candidacy, removed like a job. Its reason
 *     starts „Imiennik.”, which the night reads as somebody else's run
 *     (`is_verdict` in scrapers/koryta/download.py), so it keeps that PKW
 *     record off the person.
 *
 * And for a page carrying a press-list line about somebody else, which an upload
 * gave every page of a listed person's first and last name, with the list's
 * party and a „mentions” relation to the list:
 *   - `set_content`: the description, "" for none, in the same approved
 *     revision as a link.
 *   - `drop_parties`: the list's party off, in that revision. The parties left
 *     are pinned with `partiesSource: "manual"`, as a reviewer's edit pins
 *     them, or the night's set union would put back a party it matched to a
 *     namesake's candidacy. With `pin_parties: false` the list stays the
 *     night's to add to, and names „Inne” at least, as where an administrator
 *     takes a namesake's run off (decision on 2026-11-28, `fileRemovalParties`);
 *     a list pinned already stays pinned. The list stays whole where a listed
 *     run could not come off, or where it is not `expect_parties` any more.
 *   - `remove_mentions`: the relation to the list, removed like a job.
 *   - `unpublish`: hidden as `/api/nodes/publish` hides a page: its published
 *     relations with it, and its declaration's hold open again.
 *
 * And for a run or a person kept twice (person-merges.ts, decision on
 * 2026-12-23):
 *   - `set_elected`: the result PKW records on a run, in an approved revision.
 *     A loss is written as `elected: false`.
 *   - `folds`: a second copy of a run off the page, and the run it is a copy of
 *     put up in the same commit where only the copy was public.
 *   - `merges`, beside `pages` and after all of them: one page folded into the
 *     other as `/api/nodes/merge` folds it, once its copies of runs the other
 *     has are off (`folds`, a commit of their own). A draft that a public
 *     relation folds onto goes up, so no public post or run is lost. The page
 *     that stays names the plan's `parties`, not both lists together, and takes
 *     over the runs removed as a namesake's: the night reads them off the page.
 *     Notes and article facts follow in commits of their own. Where a run is cut
 *     short before them, carry-merged-leftovers.ts moves them.
 *
 * And for what an admin would otherwise do by hand, press by press
 * (page-fixes.ts):
 *   - `settle`: a waiting proposal approved or rejected, as from the review
 *     queue and in the name of the plan's `reviewer`. Its author is mailed once
 *     the page is committed, unless an import or the reviewer wrote it. The run
 *     stops once the site has sent a day's mails, and goes on from there when it
 *     is run another day. An undo takes no mail back.
 *     Most old proposals are a whole page of months ago, and approved as filed
 *     they would take off what it has learned since: `set` names the fields to
 *     approve, over the page as it stands.
 *   - `set_jobs`: the role, the start or the end of a job, as the relation
 *     dialog corrects them. The import knows a job by its role and start: one
 *     corrected to other than the register's gets the register's beside it.
 *   - `publish_edges`: a hidden relation put up, as from the publish dialog. No
 *     candidacy: those are publish-runs.ts's.
 *   - `add_parties`, `add_connected_parties` and `set_main_party`: the tags on
 *     a person's page, as the tag menu saves them, but that a list nobody has
 *     pinned stays the night's, which only adds to it. A main party pins it, and
 *     so does a party of their own made a tie: the night would choose its own,
 *     and add the party back.
 *   - `set_wikipedia`: the article the page links, "" for none, for good.
 * Such a step may be about a company's page too, but a job, a run and a party
 * are fixed on their person's.
 *
 * A page's proposals are settled first, as each is about the page or a relation
 * as it stands. Then come the relations that come off, move or fold, the
 * corrections, which are written over an approved proposal, and the relations
 * that go up, as corrected. The page's own fields are last: its parties follow
 * from the relations that show by then, and what the step says of a field goes
 * over what an approved proposal said of it.
 *
 * WHAT IT WILL NOT DO, each reported and skipped rather than guessed:
 *   - touch a page whose link is not the one the review saw - somebody has
 *     changed it since, so the review is out of date - nor, where it puts a
 *     birth date back, one storing another date than the review saw, nor,
 *     where it takes a description off, one saying anything else now;
 *   - touch a job or a candidacy that has moved, changed company or region,
 *     or carries a revision a person wrote: a reviewer's own edit outranks
 *     this list. Where a step on a candidacy names that person (`written_by`),
 *     the review saw the edit, and the candidacy goes;
 *   - fold a run into one that is not there any more, is another page's, another
 *     year's or in a hidden region, or would go up though a person hid it, nor,
 *     in a merge, into one that says less: the merge fills that one in;
 *   - merge two pages of two register entries or two birth dates, a public page
 *     into a draft, a pair whose name, link, description or parties are not what
 *     the review saw, or one that takes over 400 writes;
 *   - settle a proposal that says something else than the review saw, or would
 *     take off a field the plan does not name; correct or put up a relation that
 *     says something else by now or that a proposal waits on, nor put up one a
 *     person hid or one of whose two pages is a draft;
 *   - remove a job or a candidacy again, or write a link or a birth date the
 *     page already has. A second run writes nothing.
 *
 * A page's receipt is saved beside the plan before its commit is made, and
 * `--undo` puts the commits of a receipt back, the last one first, but not a
 * document that says something else by then, nor half a merge (`undoing` in
 * receipt.ts). The night stops once scripts have changed more than ten party
 * lists people pinned, so a run says how many it would change, and how many its
 * undo would, before it writes anything.
 *
 * Every write is signed `migration:remove-namesake-jobs` (`isMigrationUid`), but
 * a verdict on a proposal, which is the reviewer's. Like every script here it
 * cannot clear the Nitro handler cache the endpoints clear: a published page can
 * show a removed job for up to six hours.
 *
 * Usage, from frontend/ after `npx nuxt prepare`:
 *   run() { npx tsx --tsconfig .nuxt/tsconfig.server.json scripts/migrate/remove-namesake-jobs.ts "$@"; }
 *   run --input plan.json                             # dry run, emulator
 *   run --input plan.json --prod                      # dry run, PRODUCTION
 *   run --input plan.json --prod --commit             # apply, PRODUCTION
 *   run --undo plan-receipt-<time>.json --prod --commit
 * `--page <id>` does that one page, or both pages of its merge and the merge,
 * `--limit N` the first N pages of the plan, then its merges, `--tiers 1,2`
 * takes off only the candidacies of those tiers, and `--verbose` prints what the
 * shared server code logs as it files each write.
 */

/** A birth date as a page stores it. */
const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "a date written YYYY-MM-DD");

const removal = z.object({
  edge: z.string().min(1),
  /** The company the job is at, as the review saw it. */
  target: z.string().min(1),
  /** The register entry whose post it is. */
  entry: z.string().min(1),
  reason: z.string().trim().min(1),
  /** The same job on its entry's own page, when the review found one there. */
  duplicate_of: z.string().min(1).optional(),
});

const move = z.object({
  edge: z.string().min(1),
  target: z.string().min(1),
  entry: z.string().min(1),
  /** The entry's own page, which gets the job; left out for the page this run
   * creates for it (`new_pages`). */
  to: z.string().min(1).optional(),
  reason: z.string().trim().min(1),
});

/** A draft page for an entry that has none, made to take its jobs. */
const newPage = z.object({
  entry: z.string().min(1),
  name: z.string().trim().min(1),
  birthDate: z.string().min(1).optional(),
});

/** The relation to a press list that names somebody else. */
const mentionRemoval = z.object({
  edge: z.string().min(1),
  /** The list's page, as the review saw it. */
  target: z.string().min(1),
  reason: z.string().trim().min(1),
});

/** A namesake's candidacy. */
const runRemoval = z.object({
  edge: z.string().min(1),
  /** The region it is filed under, as the review saw it. */
  target: z.string().min(1),
  /** For the report, not checked. An office nobody stored is "" or null. */
  year: z.union([z.string().min(1), z.number()]),
  office: z.string().nullable(),
  reason: z
    .string()
    .trim()
    .startsWith("Imiennik.", "a reason starting „Imiennik.”"),
  /** The plan's own grade of the evidence, for `--tiers`. */
  tier: z.number().optional(),
  written_by: writtenBy,
});

/** What PKW records of a run. */
const result = z.object({
  edge: z.string().min(1),
  /** The region it is filed under, as the review saw it. */
  target: z.string().min(1),
  elected: z.boolean(),
});

/** A party the site has a chip for: any other is stored and never seen. */
const siteParty = z
  .string()
  .refine((name) => Object.hasOwn(partyColors, name), "not one of the site's");

/** Whether a step puts a party tag on its page, or chooses the main one. */
const tagsPage = (step: {
  add_parties?: string[];
  add_connected_parties?: string[];
  set_main_party?: string;
}) =>
  !!step.add_parties?.length ||
  !!step.add_connected_parties?.length ||
  step.set_main_party !== undefined;

export const planSchema = z.object({
  pages: z.array(
    z
      .object({
        page: z.string().min(1),
        /** The register link the page carried when it was reviewed. */
        expect_link: z.string().nullable(),
        /** The link to leave, "" for none. */
        set_link: z.string().optional(),
        /** The birth date the page stored when it was reviewed. A page may be
         * held to it with none to set, as to its link. */
        expect_birth_date: z.string().nullable().optional(),
        /** The page's own entry's birth date, to replace another person's. */
        set_birth_date: isoDate.optional(),
        remove: z.array(removal).default([]),
        move: z.array(move).default([]),
        new_pages: z.array(newPage).default([]),
        /** The description the page carried when it was reviewed. */
        expect_content: z.string().nullable().optional(),
        /** The description to leave, "" for none. */
        set_content: z.string().optional(),
        /** The parties the page named when it was reviewed. */
        expect_parties: z.array(z.string().min(1)).optional(),
        drop_parties: z.array(z.string().min(1)).default([]),
        /** Parties to add as the person's own, and as ones they are only tied
         * to: a full tag on the page, and a pale one. */
        add_parties: z.array(siteParty).optional(),
        add_connected_parties: z.array(siteParty).optional(),
        /** The main party the page stored when it was reviewed. */
        expect_main_party: z.string().nullable().optional(),
        set_main_party: siteParty.optional(),
        /** Whether the list left is set by hand from then on. Left out, it is
         * where a party comes off, a main one is chosen or one of the page's
         * own becomes a tie: the night would undo each. It is not where one is
         * only added. */
        pin_parties: z.boolean().optional(),
        /** The Wikipedia link the page carried when it was reviewed. */
        expect_wikipedia: z.string().nullable().optional(),
        /** The link to leave, "" for none. */
        set_wikipedia: z
          .string()
          .regex(/^(https:\/\/\w+\.wikipedia\.org\/wiki\/\S+)?$/, "no article")
          .optional(),
        remove_mentions: z.array(mentionRemoval).default([]),
        remove_runs: z.array(runRemoval).default([]),
        set_elected: z.array(result).default([]),
        folds: z.array(foldSchema).default([]),
        settle: z.array(proposalSchema).optional(),
        set_jobs: z.array(correctionSchema).optional(),
        publish_edges: z
          .array(publicationSchema)
          .max(EDGE_PUBLISH_CHUNK)
          .optional(),
        unpublish: z.boolean().default(false),
      })
      .refine(
        (step) =>
          step.move.every(
            (item) =>
              item.to !== undefined ||
              step.new_pages.some((page) => page.entry === item.entry),
          ),
        "A move with no page to go to needs a new page for its entry.",
      )
      .refine(
        (step) =>
          step.set_birth_date === undefined ||
          step.expect_birth_date !== undefined,
        "A birth date to write needs the one the review saw (expect_birth_date, null for none).",
      )
      .refine(
        (step) =>
          step.set_link !== "" ||
          !!(step.set_birth_date ?? step.expect_birth_date),
        "A page left with no link needs its person's birth date (set_birth_date, or expect_birth_date where it is right).",
      )
      .refine(
        (step) =>
          step.set_content === undefined || step.expect_content !== undefined,
        "A description to write needs the one the review saw (expect_content, null for none).",
      )
      .refine(
        (step) =>
          step.set_wikipedia === undefined ||
          step.expect_wikipedia !== undefined,
        "A Wikipedia link to write needs the one the review saw (expect_wikipedia, null for none).",
      )
      .refine(
        (step) => !tagsPage(step) || step.expect_parties !== undefined,
        "A party to add needs the list the review saw (expect_parties).",
      )
      .refine(
        (step) =>
          step.set_main_party === undefined ||
          step.expect_main_party !== undefined,
        "A main party needs the one the review saw (expect_main_party, null for none).",
      )
      .transform((step) => ({
        ...step,
        pin_parties:
          step.pin_parties ??
          (step.drop_parties.length > 0 ||
            step.set_main_party !== undefined ||
            !!step.add_connected_parties?.some((party) =>
              step.expect_parties?.includes(party),
            )),
      })),
  ),
  merges: z.array(mergeSchema).default([]),
  /** Whose verdicts `settle` holds. They are signed so, and the reviewer's own
   * proposals are mailed to nobody. */
  reviewer: z.string().min(1).optional(),
});

const receiptSchema = z.object({
  target: z.string(),
  at: z.string(),
  pages: z.array(commitSchema),
});

export type Plan = z.infer<typeof planSchema>;
export type PageStep = Plan["pages"][number];
export type NewPage = z.infer<typeof newPage>;

/** The step with only the candidacies of these tiers, or all of them where no
 * tiers are named. One the plan gives no tier is in none. */
export function ofTiers(
  step: PageStep,
  tiers: readonly number[] | undefined,
): PageStep {
  if (!tiers) return step;
  return {
    ...step,
    remove_runs: step.remove_runs.filter(
      (run) => run.tier !== undefined && tiers.includes(run.tier),
    ),
  };
}

export function registerLink(entry: string): string {
  return `https://rejestr.io/osoby/${entry}`;
}

/** A page made for an entry the way `/api/nodes/split` makes one for the
 * second person of a page: the person's name, link and date, nothing else -
 * the night fills in the rest from the entry's own row once it reads the link.
 */
export function newPerson(page: NewPage): Record<string, unknown> {
  return {
    type: "person",
    name: page.name,
    parties: [],
    rejestrIo: registerLink(page.entry),
    ...(page.birthDate ? { birthDate: page.birthDate } : {}),
  };
}

export type PageVerdict =
  ({ ok: true } & ReturnType<typeof leftToWrite>) | { ok: false; why: string };

function storedBirthDate(stored: Record<string, unknown>): string | null {
  return typeof stored.birthDate === "string" && stored.birthDate
    ? stored.birthDate
    : null;
}

function storedContent(stored: Record<string, unknown>): string {
  return typeof stored.content === "string" ? stored.content : "";
}

const storedArticle = (stored: Record<string, unknown>) =>
  String(stored.wikipedia ?? "");

/** The page's parties without the plan's, or undefined where there is nothing
 * to write: none of them is there and the list is already pinned, or is not to
 * be. */
export function partiesLeft(
  stored: Record<string, unknown>,
  drop: readonly string[],
  pin = true,
): string[] | undefined {
  if (drop.length === 0) return undefined;
  const held = Array.isArray(stored.parties)
    ? (stored.parties as string[])
    : [];
  const kept = held.filter((party) => !drop.includes(party));
  const pinned = stored.partiesSource === "manual";
  if (kept.length === held.length && (pinned || !pin)) return undefined;
  return sortParties(kept);
}

/** What a step may say about a page that is no person's: a company has
 * relations to put up, proposals and a Wikipedia link too. */
const ANY_PAGE = new Set<string>([
  "page",
  "expect_link",
  "pin_parties",
  "settle",
  "publish_edges",
  "expect_wikipedia",
  "set_wikipedia",
] satisfies (keyof PageStep)[]);

const fitsAnyPage = (step: PageStep) =>
  Object.entries(step).every(
    ([key, value]) =>
      ANY_PAGE.has(key) ||
      !value ||
      (Array.isArray(value) && value.length === 0),
  );

/** What the step says of the page's links, birth date, description and parties
 * that the page does not say yet. */
function leftToWrite(stored: Record<string, unknown>, step: PageStep) {
  const {
    set_link: link,
    set_birth_date: born,
    set_content: content,
    set_wikipedia: article,
  } = step;
  return {
    linkToWrite:
      registerEntry(stored.rejestrIo) === registerEntry(link)
        ? undefined
        : link,
    birthDateToWrite: storedBirthDate(stored) === born ? undefined : born,
    contentToWrite: storedContent(stored) === content ? undefined : content,
    wikipediaToWrite: storedArticle(stored) === article ? undefined : article,
    /** The parties left once the plan's are off. */
    partiesToWrite: partiesLeft(stored, step.drop_parties, step.pin_parties),
  };
}

/** Whether a page is still the one the review saw, and whether its links,
 * birth date, description and parties still need writing. */
export function checkPage(
  stored: Record<string, unknown> | undefined,
  step: PageStep,
): PageVerdict {
  if (!stored) return { ok: false, why: "no such page" };
  if (stored.type !== "person" && !fitsAnyPage(step)) {
    return { ok: false, why: "not a person" };
  }
  if (stored.deleted === true || typeof stored.merged_into === "string") {
    return { ok: false, why: "removed or merged away since the review" };
  }
  const left = leftToWrite(stored, step);
  const linked = step.set_link !== undefined && left.linkToWrite === undefined;
  const now = registerEntry(stored.rejestrIo);
  if (!linked && now !== registerEntry(step.expect_link)) {
    return {
      ok: false,
      why:
        `links ${String(stored.rejestrIo ?? "nothing")} now, the review saw ` +
        `${step.expect_link ?? "nothing"}: re-review it`,
    };
  }
  const born = storedBirthDate(stored);
  const dated =
    step.set_birth_date !== undefined && left.birthDateToWrite === undefined;
  if (
    step.expect_birth_date !== undefined &&
    !dated &&
    born !== step.expect_birth_date
  ) {
    return {
      ok: false,
      why:
        `stores the birth date ${born ?? "none"} now, the review saw ` +
        `${step.expect_birth_date ?? "none"}: re-review it`,
    };
  }
  if (
    left.contentToWrite !== undefined &&
    storedContent(stored) !== (step.expect_content ?? "")
  ) {
    return {
      ok: false,
      why: "its description changed since the review: re-review it",
    };
  }
  const wikipedia = storedArticle(stored);
  if (
    left.wikipediaToWrite !== undefined &&
    wikipedia !== (step.expect_wikipedia ?? "")
  ) {
    return {
      ok: false,
      why:
        `links the article ${wikipedia || "none"} now, the review saw ` +
        `${step.expect_wikipedia || "none"}: re-review it`,
    };
  }
  return { ok: true, ...left };
}

/** A moved job as it is written on the other entry's page: the same fields,
 * that page as its source, nothing the document owns rather than says. */
export function movedCopy(
  stored: Record<string, unknown>,
  to: string,
): Record<string, unknown> {
  return { ...withoutInternalFields(stored), source: to };
}

const nothing = (): Counts => ({
  remove: 0,
  move: 0,
  link: 0,
  birthDate: 0,
  pages: 0,
  content: 0,
  parties: 0,
  mentions: 0,
  runs: 0,
  results: 0,
  copies: 0,
  raised: 0,
  merges: 0,
  hidden: 0,
  up: 0,
  corrected: 0,
  approved: 0,
  rejected: 0,
  mailed: 0,
  wikipedia: 0,
  done: 0,
  refused: 0,
  pinned: 0,
  pinnedByUndo: 0,
  back: 0,
});

function say(line: string) {
  console.log(line);
}

/** Every page of the given person entry other than `except`. */
async function pagesLinking(
  db: Firestore,
  link: string,
  except: string,
): Promise<string[]> {
  const snapshot = await db
    .collection("nodes")
    .where("rejestrIo", "==", link)
    .get();
  return snapshot.docs
    .filter((doc) => {
      const data = doc.data();
      return (
        doc.id !== except &&
        data.type === "person" &&
        data.deleted !== true &&
        typeof data.merged_into !== "string"
      );
    })
    .map((doc) => doc.id);
}

/** A person's relations once `work` is written, and the companies of their
 * jobs. */
async function relationsAfter(db: Firestore, work: Recording, pageId: string) {
  const { relations, companyOf } = (await readPersonPage(db, pageId))!;
  const after = relations.map(({ id, data }) =>
    work.after(db.collection("edges").doc(id), data),
  );
  return { relations: after, companyOf };
}

/** The parties to leave on a page whose list stays the night's: those in
 * `left`, those of the relations that went up or were approved live
 * (`fileApprovedParties`), and „Inne” at least, where a candidacy and a paid
 * public post show. Undefined where the page names them already. */
function followingParties(
  page: Record<string, unknown>,
  left: string[],
  live: readonly Record<string, unknown>[],
  { relations, companyOf }: Awaited<ReturnType<typeof relationsAfter>>,
): string[] | undefined {
  const floor =
    pageIsPublic(page) && showsCandidacyAndPaidPost(relations, companyOf);
  const person = {
    parties: left,
    partiesSource: page.partiesSource as string | undefined,
  };
  const parties = partiesAfterApproval(person, live, floor) ?? left;
  return sameParties(asArray(page.parties as string[]), parties)
    ? undefined
    : parties;
}

/** Why a step's main party cannot be chosen, or null. */
function mainPartyRefusal(
  page: Record<string, unknown>,
  { set_main_party: main, expect_main_party }: PageStep,
  tags: NonNullable<ReturnType<typeof withTags>>,
): string | null {
  if (main === undefined) return null;
  const now = String(page.mainParty ?? "");
  const seen = expect_main_party ?? "";
  if (now !== main && now !== seen) {
    return `the main one is ${now || "none"} now, the review saw ${seen || "none"}`;
  }
  return [...tags.parties, ...(tags.connectedParties ?? [])].includes(main)
    ? null
    : `${main} is none of them`;
}

/** What a step writes of its page's parties, each undefined where it stays:
 * the list, with what follows from its relations in `live`, and the fields of
 * the tags beside it. `stays` is why the plan's own change is not made. */
async function partyChange(
  db: Firestore,
  work: Recording,
  step: PageStep,
  page: {
    /** The parties the page named before the step. */
    held: string[];
    now: Record<string, unknown>;
    live: readonly Record<string, unknown>[];
    runStays: boolean;
  },
): Promise<{
  parties?: string[];
  tags?: ReturnType<typeof withTags>;
  stays: string | null;
}> {
  const { held, now, live, runStays } = page;
  const tagging = tagsPage(step);
  const left = partiesLeft(now, step.drop_parties, step.pin_parties);
  if (now.type !== "person" || (!left && !tagging && live.length === 0)) {
    return { stays: null };
  }
  const read =
    tagging || !step.pin_parties
      ? await relationsAfter(db, work, step.page)
      : null;
  const own = asArray<string>(now.parties as string[] | undefined);
  const following = (list: string[] | undefined) =>
    read && !step.pin_parties && (list || live.length > 0)
      ? followingParties(now, list ?? own, live, read)
      : list;

  const shown = read?.relations.filter((relation) =>
    pageIsPublic(now) ? pageIsPublic(relation) : relation.deleted !== true,
  );
  const tags =
    tagging && shown
      ? withTags(
          { ...now, ...(left ? withOwnParties(now, left) : {}) },
          shown,
          {
            full: step.add_parties ?? [],
            pale: step.add_connected_parties ?? [],
            main: step.set_main_party,
          },
          step.pin_parties,
        )
      : undefined;
  const parties = following(tags?.parties ?? left);
  if (!tags && (!left || !parties)) return { parties, stays: null };

  const seen = step.expect_parties ?? held;
  const stays =
    left && runStays
      ? "a run it goes with stays"
      : !sameParties(held, seen)
        ? `${partyNames(held)} now, the review saw ${partyNames(seen)}`
        : tags
          ? mainPartyRefusal(now, step, tags)
          : null;
  return stays
    ? { parties: following(undefined), stays }
    : { parties, tags, stays };
}

/** One page of the plan, in one commit. */
async function runPage(run: Run, step: PageStep): Promise<void> {
  const { db, counts, say } = run;
  const pageRef = db.collection("nodes").doc(step.page);
  const pageSnap = await pageRef.get();
  const page = pageSnap.data();
  const verdict = checkPage(pageSnap.exists ? page : undefined, step);
  const title = `${step.page} ${String(page?.name ?? "?")}${page?.published === true ? " [published]" : ""}`;
  const { settle = [], set_jobs = [], publish_edges = [] } = step;
  // Everything the page's step lists, for the count of what a refused page
  // leaves undone.
  const listed =
    step.remove.length +
    step.move.length +
    step.remove_mentions.length +
    step.remove_runs.length +
    step.set_elected.length +
    step.folds.length +
    settle.length +
    set_jobs.length +
    publish_edges.length;
  if (!verdict.ok) {
    say(`  SKIP ${title}: ${verdict.why}`);
    counts.refused += listed;
    return;
  }

  const work = recording(db);
  const { batch } = work;
  const lines: string[] = [];

  if (verdict.linkToWrite) {
    const others = await pagesLinking(db, verdict.linkToWrite, step.page);
    if (others.length > 0) {
      say(
        `  SKIP ${title}: ${verdict.linkToWrite} already has a page ` +
          `(${others.join(", ")}) - merge them instead`,
      );
      counts.refused += listed;
      return;
    }
  }

  /** Takes a listed relation off the page, or reports why it stays. */
  async function takeOff(
    item: { edge: string; target: string; reason: string; written_by?: string },
    type: "mentions" | "election",
  ): Promise<boolean> {
    const edgeRef = db.collection("edges").doc(item.edge);
    const stored = work.after(edgeRef, (await edgeRef.get()).data());
    const check = checkEdge(
      stored,
      step.page,
      item.target,
      stored ? await edgeRevisions(db, item.edge) : [],
      type,
      item.written_by,
    );
    if (!check.act) {
      if (check.done) counts.done++;
      else counts.refused++;
      lines.push(
        `    ${check.done ? "done" : "SKIP"} ${item.edge}: ${check.why}`,
      );
      return false;
    }
    await removeEdgeInBatch(db, batch, AUTHOR, edgeRef, stored!, item.reason);
    return true;
  }

  // First, as each is about the page or a relation as it stands. What the
  // step says of the same one is written over it.
  const at = { run, work, id: step.page, lines };
  const settled = await settleProposals(at, settle);

  for (const item of step.remove_mentions) {
    if (!(await takeOff(item, "mentions"))) continue;
    counts.mentions++;
    lines.push(`    remove the mention ${item.edge}`);
  }

  const refusedBefore = counts.refused;
  for (const item of step.remove_runs) {
    if (!(await takeOff(item, "election"))) continue;
    counts.runs++;
    const run = [item.year, item.office].filter(Boolean).join(" ");
    lines.push(`    remove the candidacy ${item.edge} (${run})`);
  }

  const runStays = counts.refused > refusedBefore;

  for (const { edge, target, elected } of step.set_elected) {
    const edgeRef = db.collection("edges").doc(edge);
    const stored = work.after(edgeRef, (await edgeRef.get()).data());
    const was = String(stored?.elected ?? "not stored");
    if (stored && stored.deleted !== true && stored.elected === elected) {
      counts.done++;
      lines.push(`    done ${edge}: elected ${was}`);
      continue;
    }
    const revisions = stored ? await edgeRevisions(db, edge) : [];
    const check = checkEdge(stored, step.page, target, revisions, "election");
    if (!check.act) {
      counts.refused++;
      lines.push(`    SKIP ${edge}: ${check.why}`);
      continue;
    }
    const { revisionRef } = createRevisionTransaction(
      db,
      batch,
      AUTHOR,
      edgeRef,
      { ...withoutInternalFields(stored!), elected },
      { stored: stored!, approve: true, onlyChanges: true },
    );
    recordAudit(
      db,
      {
        action: "approve",
        collection: "edges",
        target_id: edge,
        revision_id: revisionRef.id,
        user: AUTHOR.uid,
      },
      batch,
    );
    counts.results++;
    lines.push(`    elected ${was} -> ${elected} on ${edge}`);
  }

  for (const item of step.folds) {
    const fold = await foldCopy(db, work, item, step.page, step.page);
    lines.push(fold.line);
    if (fold.act) {
      counts.copies++;
      if (fold.raised) counts.raised++;
    } else if (fold.done) counts.done++;
    else counts.refused++;
  }

  for (const item of step.remove) {
    const edgeRef = db.collection("edges").doc(item.edge);
    const stored = work.after(edgeRef, (await edgeRef.get()).data());
    const check = checkEdge(
      stored,
      step.page,
      item.target,
      stored ? await edgeRevisions(db, item.edge) : [],
    );
    if (!check.act) {
      if (check.done) counts.done++;
      else counts.refused++;
      lines.push(
        `    ${check.done ? "done" : "SKIP"} ${item.edge}: ${check.why}`,
      );
      continue;
    }
    if (item.duplicate_of) {
      const twin = await db.collection("edges").doc(item.duplicate_of).get();
      if (!twin.exists || twin.data()?.deleted === true) {
        counts.refused++;
        lines.push(
          `    SKIP ${item.edge}: the copy on the entry's own page ` +
            `(${item.duplicate_of}) is gone, so the reason no longer holds`,
        );
        continue;
      }
    }
    await removeEdgeInBatch(db, batch, AUTHOR, edgeRef, stored!, item.reason);
    counts.remove++;
    lines.push(`    remove ${item.edge} (${item.entry})`);
  }

  // The moves that can go ahead, read before any page is made for them: a page
  // made for an entry whose every job turned out to be gone would be empty.
  const moving: {
    item: PageStep["move"][number];
    edgeRef: DocumentReference;
    stored: Record<string, unknown>;
  }[] = [];
  for (const item of step.move) {
    const edgeRef = db.collection("edges").doc(item.edge);
    const stored = work.after(edgeRef, (await edgeRef.get()).data());
    const check = checkEdge(
      stored,
      step.page,
      item.target,
      stored ? await edgeRevisions(db, item.edge) : [],
    );
    if (!check.act) {
      if (check.done) counts.done++;
      else counts.refused++;
      lines.push(
        `    ${check.done ? "done" : "SKIP"} ${item.edge}: ${check.why}`,
      );
      continue;
    }
    moving.push({ item, edgeRef, stored: stored! });
  }

  // Where each moving job goes. A page named in the plan is checked to still be
  // its entry's; an entry of `new_pages` gets the page already linking it -
  // made by an earlier run, a night or a person - or one made here, which is
  // not in the database yet and holds nothing.
  const pageOf = new Map<string, { id: string; made: boolean }>();
  for (const wanted of step.new_pages) {
    if (!moving.some(({ item }) => !item.to && item.entry === wanted.entry)) {
      continue;
    }
    const existing = await pagesLinking(
      db,
      registerLink(wanted.entry),
      step.page,
    );
    if (existing.length > 1) {
      lines.push(
        `    SKIP a page for ${wanted.entry}: it has ${existing.length} ` +
          `(${existing.join(", ")}) - merge them first`,
      );
      continue;
    }
    if (existing.length === 1) {
      pageOf.set(wanted.entry, { id: existing[0]!, made: false });
      continue;
    }
    const madeRef = db.collection("nodes").doc();
    const { revisionRef } = createRevisionTransaction(
      db,
      batch,
      AUTHOR,
      madeRef,
      newPerson(wanted),
      // Approved because the review is what found the person, and a draft:
      // like the page a split makes, it is for somebody to read before it is
      // in front of anybody.
      { approve: true, published: false },
    );
    recordAudit(
      db,
      {
        action: "approve",
        collection: "nodes",
        target_id: madeRef.id,
        revision_id: revisionRef.id,
        user: AUTHOR.uid,
      },
      batch,
    );
    pageOf.set(wanted.entry, { id: madeRef.id, made: true });
    counts.pages++;
    lines.push(
      `    new page ${madeRef.id} for ${wanted.entry} (${wanted.name})`,
    );
  }

  // The copies this batch writes, by identity. Two jobs of a page can say one
  // spell - the same company, role and start, written twice by an upload - and
  // they land on one relation on the other page, as the ingest would write
  // them. The batch cannot be read back, so the query below would not see the
  // first copy: without this the second would take the same document id and
  // silently replace it.
  const copied = new Map<string, string>();
  for (const { item, edgeRef, stored } of moving) {
    const target = item.to
      ? { id: item.to, made: false }
      : pageOf.get(item.entry);
    if (!target) {
      counts.refused++;
      lines.push(`    SKIP ${item.edge}: no page for ${item.entry} to take it`);
      continue;
    }
    const to = target.id;
    if (item.to) {
      const destination = await db.collection("nodes").doc(to).get();
      const dest = destination.data();
      if (
        !destination.exists ||
        dest?.type !== "person" ||
        dest.deleted === true ||
        typeof dest.merged_into === "string" ||
        registerEntry(dest.rejestrIo) !== item.entry
      ) {
        counts.refused++;
        lines.push(
          `    SKIP ${item.edge}: ${to} is no longer the live page of ${item.entry}`,
        );
        continue;
      }
    }

    const copy = movedCopy(stored, to);
    const identity = edgeIdentity(copy as EdgeLike);
    const earlier = copied.get(identity);
    if (earlier) {
      await removeEdgeInBatch(db, batch, AUTHOR, edgeRef, stored, item.reason);
      counts.move++;
      lines.push(
        `    move ${item.edge} -> ${to} (the same spell as ${earlier}, ` +
          `copied in this run)`,
      );
      continue;
    }
    const there = target.made
      ? []
      : (
          await db
            .collection("edges")
            .where("source", "==", to)
            .where("target", "==", copy.target)
            .where("type", "==", copy.type)
            .get()
        ).docs;
    const twin = there.find(
      (doc) =>
        doc.data().deleted !== true &&
        edgeIdentity(doc.data() as EdgeLike) === identity,
    );
    let created: DocumentReference | undefined;
    if (!twin) {
      created = db.collection("edges").doc(edgeDocumentId(copy as EdgeLike));
      const taken = target.made ? undefined : await created.get();
      if (taken?.exists) {
        // The id this job would take there belongs to a relation somebody
        // removed from that page: writing over it would undo that removal.
        counts.refused++;
        lines.push(
          `    SKIP ${item.edge}: ${created.id} on ${to} exists` +
            (taken.data()?.deleted === true ? " and was removed" : ""),
        );
        continue;
      }
      const { revisionRef } = createRevisionTransaction(
        db,
        batch,
        AUTHOR,
        created,
        copy,
        // Approved because the review attributed it; a draft like any job the
        // ingest files for a page nobody has published.
        { approve: true, published: false },
      );
      recordAudit(
        db,
        {
          action: "approve",
          collection: "edges",
          target_id: created.id,
          revision_id: revisionRef.id,
          user: AUTHOR.uid,
        },
        batch,
      );
      copied.set(identity, created.id);
    }
    await removeEdgeInBatch(db, batch, AUTHOR, edgeRef, stored, item.reason);
    counts.move++;
    lines.push(
      `    move ${item.edge} -> ${to} ` +
        (created ? `as ${created.id}` : `(already there: ${twin!.id})`),
    );
  }

  await correctJobs(at, set_jobs);
  const up = await putUpRelations(at, publish_edges);

  // The page itself after its relations: its parties follow them. What the step
  // says of it goes over a proposal approved above, which may say otherwise.
  const now = work.after(pageRef, page!);
  const { linkToWrite, birthDateToWrite, contentToWrite, wikipediaToWrite } =
    leftToWrite(now, step);
  const approved = settled.filter(({ item }) => item.verdict === "approve");
  const live = [...approved.map(({ data }) => data), ...up].filter(
    (relation) =>
      relation.source === step.page &&
      (relation.type === "election" || relation.type === "employed") &&
      pageIsPublic(relation),
  );
  const held = asArray<string>(page!.parties);
  const list = { held, now, live, runStays };
  const { parties, tags, stays } = await partyChange(db, work, step, list);
  if (stays) {
    counts.refused++;
    lines.push(`    SKIP the parties: ${stays}`);
  }
  const pinning =
    (parties !== undefined || tags !== undefined) && step.pin_parties;
  const reviewed =
    linkToWrite !== undefined ||
    birthDateToWrite !== undefined ||
    contentToWrite !== undefined ||
    wikipediaToWrite !== undefined ||
    tags !== undefined ||
    pinning;
  const revised = reviewed || parties !== undefined;
  const said: string[] = [];
  if (revised) {
    const { revisionRef } = createRevisionTransaction(
      db,
      batch,
      AUTHOR,
      pageRef,
      {
        ...withoutInternalFields(now),
        ...(linkToWrite !== undefined ? { rejestrIo: linkToWrite } : {}),
        ...(birthDateToWrite ? { birthDate: birthDateToWrite } : {}),
        ...(contentToWrite !== undefined ? { content: contentToWrite } : {}),
        ...(wikipediaToWrite !== undefined
          ? { wikipedia: wikipediaToWrite, wikipediaSource: "manual" }
          : {}),
        ...tags,
        ...(parties ? withOwnParties({ ...now, ...tags }, parties) : {}),
        ...(pinning ? { partiesSource: "manual" } : {}),
      },
      // Approved, and published or not as it was: the review is what decided
      // whose page it is. Hiding it, where the plan says so, comes last. A list
      // that only follows from the page's runs is nobody's word.
      {
        stored: now,
        approve: true,
        automatic: !reviewed,
        onlyChanges: true,
      },
    );
    recordAudit(
      db,
      {
        action: "approve",
        collection: "nodes",
        target_id: step.page,
        revision_id: revisionRef.id,
        user: AUTHOR.uid,
      },
      batch,
    );
    if (linkToWrite !== undefined) {
      counts.link++;
      said.push(
        `    link ${String(now.rejestrIo || "none")} -> ${linkToWrite || "none"}`,
      );
    }
    if (birthDateToWrite) {
      counts.birthDate++;
      said.push(
        `    birth date ${String(now.birthDate ?? "none")} -> ${birthDateToWrite}`,
      );
    }
    if (contentToWrite !== undefined) {
      counts.content++;
      said.push(
        `    description ${contentToWrite ? `-> ${contentToWrite}` : "taken off"}`,
      );
    }
    if (wikipediaToWrite !== undefined) {
      counts.wikipedia++;
      said.push(
        `    Wikipedia ${String(now.wikipedia || "none")} -> ${wikipediaToWrite || "none"}`,
      );
    }
    if (parties !== undefined || tags) counts.parties++;
    if (parties !== undefined) {
      said.push(
        `    parties ${JSON.stringify(page!.parties ?? [])} -> ` +
          JSON.stringify(parties) +
          (pinning || page!.partiesSource === "manual" ? ", pinned" : ""),
      );
    }
    for (const [field, value] of Object.entries(tags ?? {})) {
      if (field === "parties") continue;
      const was = JSON.stringify(now[field] ?? "none");
      said.push(`    ${field} ${was} -> ${JSON.stringify(value)}`);
    }
  }
  if (step.set_link !== undefined && linkToWrite === undefined) counts.done++;
  if (step.set_birth_date && !birthDateToWrite) counts.done++;
  if (step.set_content !== undefined && contentToWrite === undefined) {
    counts.done++;
  }
  if (step.set_wikipedia !== undefined && wikipediaToWrite === undefined) {
    counts.done++;
  }
  const named = step.drop_parties.length > 0 || tagsPage(step);
  if (named && !parties && !tags && !stays) counts.done++;

  // Last, and as `/api/nodes/publish` hides a page: the relations still
  // published first, so that none outlives its page, then the page.
  let hidden = false;
  if (step.unpublish && !pageIsPublic(page!)) {
    counts.done++;
    lines.push("    already hidden");
  } else if (step.unpublish) {
    const shown = (await fetchEdgesForNode(db, step.page)).filter((edge) =>
      pageIsPublic(work.after(db.collection("edges").doc(edge.id), edge)),
    );
    if (shown.length > EDGE_PUBLISH_CHUNK) {
      // Two writes each, on top of the rest: past this the batch could pass
      // Firestore's 500, and a page has to be done whole or not at all.
      counts.refused++;
      lines.push(
        `    SKIP hiding it: ${shown.length} published relations, ` +
          "hide it in the admin",
      );
    } else {
      for (const edge of shown) {
        unpublishEdgeInBatch(
          db,
          batch,
          db.collection("edges").doc(edge.id),
          AUTHOR,
        );
      }
      setPagePublished(db, batch, step.page, false, AUTHOR);
      hidden = true;
      counts.hidden++;
      lines.push(`    hide the page and ${shown.length} published relations`);
    }
  }
  // When the page last visibly changed (shared/lastmod.ts), as hiding it says
  // by itself.
  if (revised && !hidden) {
    batch.update(pageRef, { [CONTENT_CHANGED_AT]: new Date().toISOString() });
  }

  say(`  ${title}`);
  for (const line of [...said, ...lines]) say(line);
  if (work.size() > 0) {
    await run.commit(work, step.page, String(page?.name ?? "?"));
    if (hidden) await run.moveHold(step.page, false);
    await run.tell(settled);
  }
}

/** Puts one commit of a receipt back. */
async function runUndo(run: Run, receipt: CommitReceipt): Promise<void> {
  const { page, name, documents } = receipt;
  const { work, back, already, kept } = await undoing(run.db, receipt);
  run.counts.back += back;
  run.counts.done += already;
  run.counts.refused += kept.length;
  run.say(`  ${page} ${name}: ${back} back as they were`);
  for (const { path, why } of kept) run.say(`    SKIP ${path}: ${why}`);
  // The commits before this one in the undo have sent back what the merge took
  // along. Where it stays, so does that.
  const into = documents.find(({ after }) => after?.merged_into)?.after;
  if (into && kept.length > 0) {
    await carryAlong(run, page, { id: String(into.merged_into), name });
  }
  if (work.size() === 0) return;
  await run.commit(work, page, name);
  const own = `nodes/${page}`;
  const hidden = documents.some(
    ({ path, after }) =>
      path === own && after?.published === false && !after.merged_into,
  );
  if (hidden && kept.every(({ path }) => path !== own)) {
    await run.moveHold(page, true);
  }
}

type Step = (run: Run) => Promise<void>;

/** Takes the steps one after another: in the database where `save` gets the
 * receipt of each commit, in a rehearsal of it where there is no `save`. */
async function take(
  db: Firestore,
  steps: readonly Step[],
  say: Run["say"],
  mail: { reviewer?: string; siteUrl: string },
  save?: (receipt: CommitReceipt) => void,
): Promise<{ counts: Counts; stopped: string | null }> {
  const counts = nothing();
  const run: Run = {
    db: save ? db : rehearsal(db),
    counts,
    say,
    commit: async (work, page, name) => {
      const pinned = await work.commit({ page, name }, save ?? (() => {}));
      counts.pinned += pinned.changed;
      counts.pinnedByUndo += pinned.undoing;
    },
    reviewer: mail.reviewer,
    tell: async (settled) => {
      if (save) await tellAuthors(run, settled, mail.siteUrl);
    },
    moveHold: async (page, published) => {
      if (save) await afterHandPublication(db, page, AUTHOR.uid, published);
    },
  };
  const room =
    save && mail.reviewer
      ? (await campaignQueue(db, new Date())).leftToday
      : Infinity;
  for (const step of steps) {
    const stopped = save
      ? ((await whyNotNow()) ?? mailSpent(counts, room))
      : null;
    if (stopped) return { counts, stopped };
    const before = { ...counts };
    try {
      await step(run);
    } catch (error) {
      if (!(error instanceof ChangedMeanwhile)) throw error;
      Object.assign(counts, before, { refused: before.refused + 1 });
      say(`    SKIP all of it, ${error.message}: run it again`);
    }
  }
  return { counts, stopped: null };
}

/** Why no more authors can be mailed today, or null. `room` is how many mails
 * the day had left, whatever else the site sent: one past them is refused and
 * never sent again (shared/campaignPacing.ts). */
function mailSpent({ mailed }: Counts, room: number): string | null {
  return mailed < room
    ? null
    : `the site has sent a day's mails, ${mailed} of them from here`;
}

export async function main(): Promise<void> {
  const { values } = parseArgs({
    args: process.argv.slice(2),
    options: {
      input: { type: "string" },
      undo: { type: "string" },
      page: { type: "string" },
      limit: { type: "string" },
      tiers: { type: "string" },
      prod: { type: "boolean", default: false },
      commit: { type: "boolean", default: false },
      verbose: { type: "boolean", default: false },
    },
  });
  const { input, undo, page: only, prod, commit } = values;
  const { path, text } = openFile({ input, undo });
  const limit = Number(values.limit ?? Number.POSITIVE_INFINITY);
  if (!(limit > 0)) {
    console.error("--limit takes a positive number of pages.");
    process.exit(2);
  }
  const tiers = values.tiers?.split(",").map(Number);
  if (tiers && !tiers.every(Number.isFinite)) {
    console.error("--tiers takes tier numbers, as 1,2.");
    process.exit(2);
  }
  if (undo && (only || tiers || Number.isFinite(limit))) {
    throw new UsageError("--undo puts back the whole receipt");
  }

  const { info } = console;
  // The authors of proposals are looked up beside the pages.
  if (!prod) process.env.FIREBASE_AUTH_EMULATOR_HOST ||= "127.0.0.1:9099";
  const { db, target } = await connect({ prod, commit });

  let steps: Step[];
  let leftOut = 0;
  let reviewer: string | undefined;
  if (undo) {
    const receipt = parseAs(receiptSchema, text);
    if (receipt.target !== target) {
      throw new UsageError(`That receipt is from ${receipt.target}`);
    }
    steps = [...receipt.pages].reverse().map((of) => (run) => runUndo(run, of));
    say(`${steps.length} commits of the receipt, the last one first:`);
  } else {
    const plan = planSchema.parse(JSON.parse(text));
    const picked = plan.merges.filter(
      (merge) => !only || [merge.duplicate, merge.survivor].includes(only),
    );
    // A merge is reviewed as its pages are once their steps are done.
    const ids = [only, ...picked.flatMap((of) => [of.duplicate, of.survivor])];
    const pages = plan.pages
      .filter((step) => !only || ids.includes(step.page))
      .slice(0, limit);
    const merges = picked.slice(0, limit - pages.length);
    if (pages.some(({ settle }) => settle?.length)) {
      ({ reviewer } = plan);
      if (!reviewer) {
        throw new UsageError("Whose verdicts on proposals? Name the reviewer");
      }
      const why = prod ? await whyNoMail(reviewer) : null;
      if (why && commit) throw new UsageError(`Not now: ${why}`);
      if (why) say(`--commit would refuse now: ${why}`);
    }
    const tiered = pages.map((step) => ofTiers(step, tiers));
    for (const [i, step] of pages.entries()) {
      leftOut += step.remove_runs.length - tiered[i]!.remove_runs.length;
    }
    steps = [
      ...tiered.map(
        (step): Step =>
          (run) =>
            runPage(run, step),
      ),
      ...merges.map(
        (merge): Step =>
          (run) =>
            runMerge(run, merge),
      ),
    ];
    say(
      `${pages.length} of the plan's ${plan.pages.length} pages, ` +
        `${merges.length} of its ${plan.merges.length} merges:`,
    );
  }

  const siteUrl = prod ? "https://koryta.pl" : "http://localhost:3000";
  const mail = { reviewer, siteUrl };
  if (commit) {
    const { counts } = await take(db, steps, () => {}, mail);
    say(`Before anything is written. ${pinnedLists(counts, !!undo)}`);
  }
  // The shared server code logs every approval and audit entry it files, which
  // buries the per-page report under a few hundred lines. `--verbose` keeps it.
  if (values.verbose) console.info = info;
  const receipt = receiptBeside<CommitReceipt>(path, { target });
  const save = undo ? () => {} : receipt.save;
  try {
    const taken = await take(db, steps, say, mail, commit ? save : undefined);
    report(taken.counts, { commit, undo: !!undo, leftOut: tiers && leftOut });
    if (taken.stopped) say(`Stopped: ${taken.stopped}. Run it again later.`);
  } finally {
    receipt.say();
  }
}

function pinnedLists({ pinned, pinnedByUndo }: Counts, undo: boolean): string {
  return (
    `Pinned lists changed: ${pinned}.` +
    (undo ? "" : ` By an --undo of it: ${pinnedByUndo}.`)
  );
}

function report(
  counts: Counts,
  of: { commit: boolean; undo: boolean; leftOut: number | undefined },
): void {
  const { commit, undo, leftOut } = of;
  const rest = `Already done: ${counts.done}. Skipped: ${counts.refused}.`;
  if (undo) {
    say(
      `\n${commit ? "Put" : "Would put"} back: ${counts.back} pages, ` +
        `relations and votes. ${rest}`,
    );
  } else {
    say(
      `\n${commit ? "Wrote" : "Would write"}: ${counts.link} links, ` +
        `${counts.birthDate} birth dates, ` +
        `${counts.pages} new pages, ${counts.remove} removals, ` +
        `${counts.move} moves, ${counts.content} descriptions, ` +
        `${counts.parties} party lists, ${counts.mentions} mentions, ` +
        `${counts.runs} candidacies, ${counts.results} results, ` +
        `${counts.copies} copies folded, ${counts.merges} pages merged, ` +
        `${counts.raised} drafts put up, ${counts.hidden} pages hidden. ` +
        rest +
        (leftOut === undefined ? "" : ` Left out by --tiers: ${leftOut}.`),
    );
    const { up, corrected, approved, rejected, mailed, wikipedia } = counts;
    if (up + corrected + approved + rejected + wikipedia > 0) {
      say(
        `Also: ${up} relations put up, ${corrected} jobs corrected, ` +
          `${approved} proposals approved, ${rejected} rejected ` +
          `(authors to mail: ${mailed}), ${wikipedia} Wikipedia links.`,
      );
    }
  }
  say(pinnedLists(counts, undo));
  if (commit) return;
  if (undo) {
    reportRemaining({ back: counts.back });
  } else {
    reportRemaining({
      links: counts.link,
      birthDates: counts.birthDate,
      pages: counts.pages,
      removals: counts.remove,
      moves: counts.move,
      descriptions: counts.content,
      parties: counts.parties,
      mentions: counts.mentions,
      candidacies: counts.runs,
      results: counts.results,
      copies: counts.copies,
      merges: counts.merges,
      hidden: counts.hidden,
      relationsUp: counts.up,
      corrections: counts.corrected,
      proposals: counts.approved + counts.rejected,
      wikipedia: counts.wikipedia,
    });
  }
  say("\nDry run. Re-run with --commit to apply.");
}

if (process.argv[1]?.endsWith("remove-namesake-jobs.ts")) runScript(main);
