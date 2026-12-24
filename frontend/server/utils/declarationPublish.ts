/**
 * What a settled reading of a BIP asset declaration does to the pages it is
 * for.
 *
 * Once readers agree on the birth date a crop shows (`recordAnswer`), or the
 * job's own reading settles it at upload (`machineSettles`: a typed date read
 * with high confidence, or an OCR date that is already a page's birth date),
 * the reading meets the pages for the first time - nothing on the BIP side
 * ever carries a date the site knows. Each page the crop's candidacies name
 * is one of:
 *
 * - without a birth date: recorded, nothing else. The pipeline's join proposes
 *   one from the register where the two agree; that is a reviewer's call.
 * - born on another day: flagged with a note on the page. Nothing is detached
 *   or changed - which of the two is wrong is for a person to say.
 * - born that day and public already: the declaration is linked on it.
 * - born that day and a draft: queued, and published by the site itself, a
 *   few a Warsaw day, with its KRS jobs and the candidacies the declaration
 *   was filed for. Two pages born that day are both held: one of them is the
 *   person, and the reading cannot say which.
 *
 * A date an admin settled on /admin/oswiadczenia (`decideExtract`) meets the
 * pages the same way, but a draft born that day is held (`admin_decision`)
 * and a public one is left as it is: the admin chose the date with the
 * pages' dates a click away, so it confirms nothing. It is linked on no page
 * and publishes none, the default until it is decided whether an admin's
 * date may (task decide-admin-settled-date-publication).
 *
 * What a public page shows is read off the crops when it is asked for
 * (`confirmedDeclarations`), not off the record: the record keeps what
 * matched when it was written, and the page's date, or the crop's, can
 * change after that.
 *
 * Publishing re-reads everything and holds the page rather than overrule
 * anybody (`publishPage`). The daily limit lives in the runtime config and is
 * 0 until it is set, so as shipped the site queues pages and publishes
 * none of them on its own. An admin can publish the queue from
 * /admin/oswiadczenia past the limit, at 0 too (`drainPublications` with
 * `pressedBy`), through the same checks. Nothing is published while a people
 * import may be writing pages, and a page a stale write of one took off the
 * site again is found and put back (`restoreReverted`).
 */
import type {
  DocumentData,
  DocumentReference,
  DocumentSnapshot,
  Firestore,
  WriteBatch,
} from "firebase-admin/firestore";
import { FieldValue, Timestamp } from "firebase-admin/firestore";
import type { AuditEntry } from "~~/shared/audit";
import { isoDay, warsawDate, warsawHour } from "~~/shared/dates";
import { pagesTouched } from "~~/shared/declarationPeople";
import {
  DECLARATION_ACTOR,
  nameFitsPage,
  PEOPLE_IMPORT_WINDOW,
  type DrainResult,
  type LocalOffice,
  type PageMatch,
  type PageOutcome,
  type PublicationEdgeHold,
  type PublicationHoldReason,
  type PublicationStatus,
  type RecheckResult,
  type SweepResult,
} from "~~/shared/declarations";
import { registerEntry } from "~~/shared/identifiers";
import { CONTENT_CHANGED_AT } from "~~/shared/lastmod";
import { withOwnParties } from "~~/shared/mainParty";
import type { Edge, Note, NoteSource, Revision } from "~~/shared/model";
import { approvedRevisionId, asArray, pageIsPublic } from "~~/shared/model";
import {
  partiesAfterApproval,
  partiesAfterRemoval,
  sameParties,
} from "~~/shared/pageParties";
import { showsCandidacyAndPaidPost } from "~~/shared/partyFloor";
import {
  latestPublishableRevision,
  normalizeUpdateTime,
} from "~~/shared/revisions";
import { isAutomatedUid, isPublicEmployment } from "~~/shared/stats";
import {
  placeClashes,
  placesAgree,
  regionTeryt,
  runsElsewhere,
  runsInPlaces,
  type Candidacy,
} from "~~/shared/twoPlaces";
import { recordAudit } from "./audit";
import {
  EXTRACTS,
  PUBLICATIONS,
  PUBLISH_LIMITS,
  READER_FINDS,
  unitOf,
} from "./declarations";
import {
  approveWaitingEdge,
  cascadeUnpublishEdges,
  EDGE_PUBLISH_CHUNK,
  edgeRevisionsForMany,
  publishEdgeInBatch,
  settledEdgeRefusal,
  waitingEdgeRefusal,
} from "./edgePublication";
import { edgeRelation, unnamedLocal } from "./edges";
import { peopleImportRunning } from "./jobs";
import { resolveMergedNode } from "./merge";
import { requeueQuietly } from "./readingQueue";
import {
  applyRevision,
  createRevisionTransaction,
  holdsRevision,
  nodeRevisions,
  withoutInternalFields,
} from "./revisions";

/** How long a page may stay `publishing` before the next pass takes it up
 * again. Publishing one takes seconds; longer means the pass that claimed it
 * died with it. */
export const STUCK_PUBLISHING_MS = 15 * 60_000;

/** Pages one pass over the queue takes up at most, so the request that runs
 * it stays a request. The next pass carries on. */
export const DRAIN_BATCH = 25;

/** Settled crops one sweep compares with their pages, of each kind. */
export const SWEEP_BATCH = 50;

/** How far back a sweep looks for pages this automation published that are
 * drafts again. The import's stale write lands seconds after the publication
 * it undoes, so a few days is plenty, and the sweep runs after every upload. */
export const REVERT_WINDOW_DAYS = 3;

/** Crops naming one page that publishing it reads, looking for a reading of
 * another birth date. A person has a declaration a year per office. */
const READINGS_PER_PAGE = 50;

const actor = { uid: DECLARATION_ACTOR };

/** A declaration as a page links it. */
export type LinkedDeclaration = {
  url: string;
  year: number | null;
  unit: string;
  office: LocalOffice | null;
};

/** What `declarationPublications/<page id>` holds. Never a date: the page has
 * its own, and the reading is on the crop. */
export type StoredPublication = {
  personId: string;
  status: PublicationStatus;
  reason: PublicationHoldReason | null;
  /** The settled crops whose date the page has. */
  extractIds: string[];
  declarations: LinkedDeclaration[];
  queuedAt?: Timestamp;
  /** When a pass took the page up, and the Warsaw day of the slot it took.
   * No day where an admin's press took it up: a press takes no slot. */
  claimedAt?: Timestamp;
  day?: string;
  heldAt?: Timestamp;
  publishedAt?: Timestamp;
  /** Whether the site published the page on its own: false where an admin
   * pressed for it. */
  autoPublished?: boolean;
  /** The uid of the admin whose press of „Opublikuj z kolejki” took the page
   * up last (`drainPublications`); none where the automation did. */
  pressedBy?: string;
  /** The import's revision approved on the way up, where the page had none. */
  approvedRevision?: string | null;
  edges?: {
    published: string[];
    held: { id: string; reason: PublicationEdgeHold }[];
    /** A namesake's runs this automation took off the page as it went up
     * (`namesakeRuns`), and after (`takeNamesakePlaceRunsOff`). */
    removed?: string[];
  };
  /** When a sweep found the page a draft again after this automation had put
   * it up, and nobody on record had taken it down. */
  revertedAt?: Timestamp;
  /** Who said the page will not be published, and when (`declinePublication`).
   * Gone again once it is put back. */
  declinedBy?: string;
  declinedAt?: Timestamp;
  /** The hold a publication by hand closed (`closeHoldOnPublication`): who
   * published the page, when, and what it was held for. */
  handPublished?: {
    uid: string;
    at: Timestamp;
    held: PublicationHoldReason | null;
  };
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
};

/** What `matchPages` concluded about one crop. */
export type MatchResult = {
  extractId: string;
  /** Null when the crop is not a settled full date, which compares with
   * nothing. */
  pageMatch: PageMatch | null;
  outcomes: Record<string, PageOutcome>;
  /** Whether anything was written. */
  changed: boolean;
};

/** What `publishPage` did. `confirmed` is a page somebody else made public
 * while it waited: nothing was published, and the day's slot is not used. */
export type PublishOutcome =
  | {
      status: "published";
      approvedRevision: string | null;
      edges: NonNullable<StoredPublication["edges"]>;
    }
  | { status: "held"; reason: PublicationHoldReason }
  | { status: "confirmed" };

/** A pass's hold on one page: the Warsaw day of the slot it went up under -
 * null for a press, which takes none - and the `claimedAt` this pass wrote,
 * which tells it whether the page is still its own when it comes to give the
 * slot back. */
type Claim = { day: string | null; claimedAt: Timestamp };

type StoredRevision = Revision & { id: string };

/** Whether `now` falls in `PEOPLE_IMPORT_WINDOW`. */
export function inPeopleImportWindow(now: Date): boolean {
  const hour = warsawHour(now);
  return hour >= PEOPLE_IMPORT_WINDOW.from && hour < PEOPLE_IMPORT_WINDOW.to;
}

/** Whether a people import may be writing pages now, as far as the runs it
 * reports say. A question that cannot be answered counts as yes: publishing a
 * page an hour late costs nothing, and one a stale write makes a draft again
 * leaves its relations live on a page nobody can open. */
async function peopleImportBusy(now: Date): Promise<boolean> {
  try {
    return await peopleImportRunning(now);
  } catch (error) {
    console.error(
      "[declarations] cannot tell whether a people import is running; " +
        "publishing nothing",
      error,
    );
    return true;
  }
}

// ---------------------------------------------------------------------------
// Comparing a settled reading with its pages
// ---------------------------------------------------------------------------

/**
 * Compares the date readers agreed on with each page the crop is for, and
 * acts on what it finds (see the top of this file).
 *
 * Idempotent: a second run over the same state writes nothing. The note is
 * filed once per crop and page, a declaration is linked once, and the crop is
 * written only when what it says about its pages changes. That is what lets
 * every caller - the answer that settled the crop, the upload of a crop that
 * came settled, the sweep - call it without asking whether another did.
 *
 * A crop that left any page undated or born on another day is marked to be
 * compared again (`pageRecheck`): the import may bring the undated page a
 * date, and a reviewer may correct the other one, and either can make the
 * crop a match - or a second page with its date, which holds both.
 *
 * A date an admin settled holds every draft born that day, for somebody to
 * publish by hand (`admin_decision`), and joins no record that readers or
 * the job made (`nextPublication`). A public page born that day gets no
 * record at all: it is up already, the admin's date links nothing on it, and
 * a hold would sit on the admin's list of held pages asking for nothing. A
 * page born on another day is flagged as for any reading.
 */
export async function matchPages(
  db: Firestore,
  extractId: string,
  now: Date = new Date(),
): Promise<MatchResult> {
  const extractRef = db.collection(EXTRACTS).doc(extractId);
  const extract = (await extractRef.get()).data();
  const agreed = agreedDay(extract);
  if (!extract || !agreed) {
    return { extractId, pageMatch: null, outcomes: {}, changed: false };
  }

  const byAdmin = settledByAdmin(extract);
  const pages = await livePages(db, asStrings(extract.personIds));
  const outcomes: Record<string, PageOutcome> = {};
  const born: LivePage[] = [];
  for (const page of pages) {
    const stored = birthDateOf(page.data);
    if (!stored) outcomes[page.id] = "no_date";
    else if (stored !== agreed) outcomes[page.id] = "different";
    else born.push(page);
  }
  for (const page of born) {
    outcomes[page.id] =
      byAdmin || born.length > 1
        ? "held"
        : pageIsPublic(page.data)
          ? "confirmed"
          : "queued";
  }

  const declaration = declarationOf(extract);
  let changed = false;
  for (const page of pages) {
    const outcome = outcomes[page.id]!;
    if (outcome === "no_date") continue;
    if (outcome === "held" && byAdmin && pageIsPublic(page.data)) continue;
    const wrote =
      outcome === "different"
        ? await flagAnotherDate(db, page.id, extractId, extract, now)
        : await recordPublication(db, page.id, {
            outcome,
            byAdmin,
            extractId,
            declaration,
            now,
          });
    changed = wrote || changed;
  }

  const pageMatch: PageMatch =
    born.length > 0
      ? "same"
      : Object.values(outcomes).includes("different")
        ? "different"
        : "no_date";
  const pageRecheck = Object.values(outcomes).some(
    (outcome) => outcome === "no_date" || outcome === "different",
  );
  if (
    extract.pageMatch !== pageMatch ||
    extract.pageRecheck !== pageRecheck ||
    !sameOutcomes(extract.pageOutcomes, outcomes)
  ) {
    await extractRef.update({
      pageMatch,
      pageOutcomes: outcomes,
      pageRecheck,
      pageCheckedAt: Timestamp.fromDate(now),
    });
    changed = true;
  }
  return { extractId, pageMatch, outcomes, changed };
}

/** The settled full date of a crop, or null: a crop still read, read as a
 * year alone, unreadable or withdrawn compares with nothing. */
function agreedDay(extract: DocumentData | undefined): string | null {
  if (extract?.status !== "agreed") return null;
  const agreed = extract.agreed as { value?: unknown; kind?: unknown } | null;
  if (agreed?.kind !== "date" || typeof agreed.value !== "string") return null;
  return isoDay(agreed.value) ? agreed.value : null;
}

/**
 * Credits a reader with the people a date they typed found, as the answer is
 * saved: each live page of the crop whose birth date the date does not
 * contradict. A page without a birth date has nothing to contradict, and a
 * year alone is held to the year. The reward is for the reading, so it comes
 * at once, before anybody else has read the crop and whether or not the
 * person is ever published. One record a reader and a person, so a person
 * read twice is found once; the reader's „Znaleziono” counts them
 * (`queueFor`). A reader without an account is credited under the browser's
 * id and keeps it when they sign in (`claimAnswers`). Returns how many people
 * the date found.
 */
export async function creditFinds(
  db: Firestore,
  find: {
    uid: string;
    extractId: string;
    personIds: readonly string[];
    /** `YYYY-MM-DD` or `YYYY`, as `parseTypedDate` reads the typing. */
    value: string;
  },
  now: Date = new Date(),
): Promise<number> {
  const found = (await livePages(db, find.personIds)).filter(
    (page) => !contradicts(find.value, birthDateOf(page.data)),
  );
  if (found.length === 0) return 0;
  const at = Timestamp.fromDate(now);
  const batch = db.batch();
  for (const page of found) {
    batch.set(
      db.collection(READER_FINDS).doc(`${find.uid}_${page.id}`),
      { uid: find.uid, personId: page.id, extractId: find.extractId, at },
      { merge: true },
    );
  }
  await batch.commit();
  return found.length;
}

/** Whether a typed date says the person was born on another day than the
 * page's stored `YYYY-MM-DD`: a year alone is compared with the year, and a
 * page without a date contradicts nothing. */
function contradicts(typed: string, stored: string): boolean {
  if (!stored) return false;
  const length = Math.min(typed.length, stored.length);
  return typed.slice(0, length) !== stored.slice(0, length);
}

/** Whether the crop's date is one an admin settled (`decideExtract`), rather
 * than one readers agreed on without seeing the page's or the job read off a
 * typed form at upload. */
function settledByAdmin(extract: DocumentData | undefined): boolean {
  return (
    (extract?.agreed as { by?: unknown } | null | undefined)?.by === "admin"
  );
}

/** The page's birth date as stored, "" for none. Compared as written, the way
 * both its writers - the import and the edit form - write it. */
function birthDateOf(data: DocumentData | undefined): string {
  const value = data?.birthDate;
  return typeof value === "string" ? value.trim() : "";
}

type LivePage = { id: string; data: DocumentData };

/** The live person pages the ids name, each once, followed through merges:
 * a page merged since the crop was uploaded is compared as the page it went
 * into, and one that is gone, removed or not a person is not compared. */
async function livePages(
  db: Firestore,
  ids: readonly string[],
): Promise<LivePage[]> {
  const pages = new Map<string, LivePage>();
  for (const id of unique(ids)) {
    const { snapshot } = await resolveMergedNode(db, id);
    const data = snapshot?.data();
    if (!snapshot || data?.type !== "person" || data.deleted === true) {
      continue;
    }
    pages.set(snapshot.id, { id: snapshot.id, data });
  }
  return [...pages.values()];
}

function declarationOf(extract: DocumentData): LinkedDeclaration {
  return {
    url: typeof extract.url === "string" ? extract.url : "",
    year:
      typeof extract.declarationYear === "number"
        ? extract.declarationYear
        : null,
    ...unitOf(extract),
  };
}

/** Files the note that says the page's birth date is not the one read off
 * the declaration: one entry per crop, in the note the automation keeps on
 * the page (`<page>_<actor>`, where the rules put anybody's note on a person).
 *
 * A correction, so the admin dashboard counts it as waiting on somebody
 * (`noteNeedsAction`). It names the declaration and links it, and says
 * neither date: the page shows its own to whoever may see the page, and the
 * readers' one stays with the crop, where an admin compares the two. A note
 * on a person is read by any signed-in reader, and the readers of the
 * person's other crops are among them.
 */
async function flagAnotherDate(
  db: Firestore,
  pageId: string,
  extractId: string,
  extract: DocumentData,
  now: Date,
): Promise<boolean> {
  const ref = db.collection("notes").doc(`${pageId}_${DECLARATION_ACTOR}`);
  return db.runTransaction(async (tx) => {
    const note = (await tx.get(ref)).data() as Note | undefined;
    const sources = note?.sources ?? [];
    if (sources.some((entry) => entry.declarationExtractId === extractId)) {
      return false;
    }
    const url = typeof extract.url === "string" ? extract.url : "";
    const entry: NoteSource = {
      kind: "change_request",
      ...(url ? { url } : {}),
      note: anotherDateNote(extract),
      declarationExtractId: extractId,
    };
    const at = Timestamp.fromDate(now);
    tx.set(
      ref,
      {
        userUid: DECLARATION_ACTOR,
        nodeId: pageId,
        sources: [...sources, entry],
        // `createdAt` once, `updatedAt` whenever the author comes back, as
        // `saveNote` keeps them.
        ...(note ? { updatedAt: at } : { createdAt: at }),
      },
      { merge: true },
    );
    return true;
  });
}

/** The note's text: plain words, the declaration named well enough to find
 * the line in it. */
function anotherDateNote(extract: DocumentData): string {
  const { unit, office } = unitOf(extract);
  const where = [
    unit,
    office,
    typeof extract.declarationYear === "number"
      ? `za ${extract.declarationYear} r.`
      : null,
    typeof extract.page === "number"
      ? `strona ${extract.page + 1} pliku`
      : null,
  ]
    .filter(Boolean)
    .join(", ");
  return (
    "Automatyczne porównanie z oświadczeniem majątkowym: data urodzenia " +
    `odczytana z oświadczenia (${where}) nie zgadza się z datą zapisaną na ` +
    "tej stronie. Nic nie zostało zmienione ani odpięte. Do sprawdzenia, czy " +
    "to ta sama osoba i która data jest właściwa."
  );
}

/** Adds the crop to the page's publication record, in a transaction: two
 * crops of one person settled at once must not each write their own list. */
async function recordPublication(
  db: Firestore,
  pageId: string,
  args: {
    outcome: "queued" | "held" | "confirmed";
    /** The crop's date is an admin's: `held` then means `admin_decision`. */
    byAdmin: boolean;
    extractId: string;
    declaration: LinkedDeclaration;
    now: Date;
  },
): Promise<boolean> {
  const ref = db.collection(PUBLICATIONS).doc(pageId);
  return db.runTransaction(async (tx) => {
    const existing = (await tx.get(ref)).data() as
      StoredPublication | undefined;
    const next = nextPublication(existing, pageId, args);
    if (!next) return false;
    tx.set(ref, next, { merge: true });
    return true;
  });
}

/** Where a page's record goes once one more crop has the page's date, as the
 * fields to merge into it, or null when nothing changes.
 *
 * Published and publishing stay what they are: the page is up, or going up.
 * A hold outlasts a later match - it is a doubt nobody has settled - unless
 * the page has become public since, which settles it, and takes an admin's
 * no along. An admin's no (`declinedAt`) outlasts every other match, with the
 * reason it was held for: another crop with the page's date is no answer to
 * it, nor is a reading that would take over an admin's-date hold. Two pages
 * with the crop's date hold the page whatever it was waiting for; on a page
 * being
 * published that is left as the reason for the pass that holds its slot,
 * which holds the page and gives the slot back (`publishPage`): taking the
 * status from under it here would strand the slot.
 *
 * An admin's date only ever holds a page: one no record names yet, or one an
 * admin's date holds already. It joins no other record, where it would be
 * linked on the page and read as a match when the page is published. A
 * reading nobody chose takes a page only an admin's date held over as if it
 * were new, without the admin's crops: that hold stood for no doubt, only for
 * the lack of such a reading.
 */
function nextPublication(
  existing: StoredPublication | undefined,
  pageId: string,
  args: {
    outcome: "queued" | "held" | "confirmed";
    byAdmin: boolean;
    extractId: string;
    declaration: LinkedDeclaration;
    now: Date;
  },
): DocumentData | null {
  const declined = existing?.status === "held" && !!existing.declinedAt;
  const adminHold =
    existing?.status === "held" &&
    existing.reason === "admin_decision" &&
    !declined;
  if (args.byAdmin && existing && !adminHold) return null;
  const before = adminHold && !args.byAdmin ? undefined : existing;
  const was = before?.status;
  const status: PublicationStatus =
    was === "published" || was === "publishing"
      ? was
      : args.outcome === "queued" && was === "held"
        ? "held"
        : args.outcome;
  const reason: PublicationHoldReason | null =
    status === "held"
      ? (before?.reason ?? (args.byAdmin ? "admin_decision" : "two_pages"))
      : status === "publishing" &&
          (args.outcome === "held" || before?.reason === "two_pages")
        ? "two_pages"
        : null;
  const knownIds = before?.extractIds ?? [];
  const known = before?.declarations ?? [];
  const extractIds = unique([...knownIds, args.extractId]);
  const declarations = withDeclaration(known, args.declaration);

  if (
    before &&
    was === status &&
    (before.reason ?? null) === reason &&
    extractIds.length === knownIds.length &&
    declarations.length === known.length
  ) {
    return null;
  }

  const at = Timestamp.fromDate(args.now);
  return {
    personId: pageId,
    status,
    reason,
    extractIds,
    declarations,
    updatedAt: at,
    ...(existing ? {} : { createdAt: at }),
    // When the page first waited: the queue is first come, first served by
    // it, and the admin list of held pages is ordered by it, so a page held
    // the moment it matched - two pages with one date - is stamped too.
    ...((status === "queued" || status === "held") && !before?.queuedAt
      ? { queuedAt: at }
      : {}),
    ...(status === "held" && was !== "held" ? { heldAt: at } : {}),
    // A page that went public answers the admin's no as well.
    ...(declined && status !== "held"
      ? { declinedAt: FieldValue.delete(), declinedBy: FieldValue.delete() }
      : {}),
  };
}

/** The declarations with one more, unless it is linked already: one file is
 * one declaration however many of its pages were cut. */
function withDeclaration(
  declarations: readonly LinkedDeclaration[],
  declaration: LinkedDeclaration,
): LinkedDeclaration[] {
  const key = (d: LinkedDeclaration) => `${d.url}|${d.year}`;
  return declarations.some((d) => key(d) === key(declaration))
    ? [...declarations]
    : [...declarations, declaration];
}

function sameOutcomes(
  stored: unknown,
  outcomes: Record<string, PageOutcome>,
): boolean {
  if (!stored || typeof stored !== "object") return false;
  const before = stored as Record<string, unknown>;
  const keys = Object.keys(outcomes);
  return (
    Object.keys(before).length === keys.length &&
    keys.every((key) => before[key] === outcomes[key])
  );
}

// ---------------------------------------------------------------------------
// The queue
// ---------------------------------------------------------------------------

/**
 * Publishes queued pages, oldest first, while the Warsaw day's count is under
 * `limit`. Takes up no new page at a limit of 0, which is how the automatic
 * publication is switched off, and does nothing at all inside
 * `PEOPLE_IMPORT_WINDOW` or while a people import is running
 * (`peopleImportRunning`).
 *
 * Two steps a page. A transaction claims it - `queued` to `publishing` - and
 * takes a slot of the day, only while slots are left; then `publishPage` does
 * the writes, which are too many for one transaction. A page held on the way
 * gives its slot back, so a day's limit counts pages that went up. A pass that
 * dies after the claim leaves the page `publishing`; the first pass
 * `STUCK_PUBLISHING_MS` later takes it up again under the slot it already
 * holds, and `publishPage` carries on from wherever the writes stopped. That
 * one is finished at a limit of 0 too where the page is public already: the
 * page went up under the limit of its day, and leaving it without the
 * relations it went up for is the one state nobody chose.
 *
 * `pressedBy` makes the pass an admin's press of „Opublikuj z kolejki” on
 * /admin/oswiadczenia, with the admin's uid: publishing from the queue is an
 * admin's decision. A press takes up the queue past the limit, at 0 too, and
 * in no slot of the day: the slots are the automation's, which „Dziś” on the
 * overview counts, so a page held on the way has none to give back. Its claim
 * names the admin, and a page it puts up is not one the site published on its
 * own (`autoPublished`). The night window and a running import stop it as
 * they stop every pass, since the import's stale write would take the page
 * down again, and `publishPage` holds a page for it as for the automation.
 * A stuck page is finished on the terms it was claimed on, whichever pass
 * takes it up again: the automation's under its slot, a press's without one.
 * A press ends by counting the pages still waiting (`waiting`), for the admin
 * to press again.
 *
 * `maxPages` bounds the pages one call takes up; the reader whose answer
 * settled a crop is waiting for their next one, and the admin who pressed for
 * the page to answer (`PRESS_BATCH`).
 */
export async function drainPublications(
  db: Firestore,
  now: Date,
  limit: number,
  options: { maxPages?: number; pressedBy?: string } = {},
): Promise<DrainResult> {
  const pressedBy = options.pressedBy || null;
  // Whether the pass takes up new pages: the automation while it has a
  // limit, a press always.
  const on = limit > 0 || pressedBy !== null;
  const result: DrainResult = {
    day: warsawDate(now),
    limit,
    skipped: on ? null : "off",
    published: [],
    held: [],
    confirmed: [],
    failed: [],
    capReached: false,
    waiting: null,
  };
  const withWaiting = async (pass: DrainResult): Promise<DrainResult> =>
    pressedBy ? { ...pass, waiting: await stillWaiting(db) } : pass;
  if (inPeopleImportWindow(now)) {
    return withWaiting({ ...result, skipped: "night" });
  }

  const maxPages = options.maxPages ?? DRAIN_BATCH;
  const publications = db.collection(PUBLICATIONS);
  const stuckBefore = Timestamp.fromDate(
    new Date(now.getTime() - STUCK_PUBLISHING_MS),
  );
  const [stuckSnapshot, queuedSnapshot] = await Promise.all([
    publications
      .where("status", "==", "publishing")
      .where("claimedAt", "<=", stuckBefore)
      .orderBy("claimedAt", "asc")
      .limit(maxPages)
      .get(),
    on
      ? publications
          .where("status", "==", "queued")
          .orderBy("queuedAt", "asc")
          .limit(maxPages)
          .get()
      : null,
  ]);
  const stuckIds = stuckSnapshot.docs.map((doc) => doc.id);
  // The interrupted ones first: they were claimed already, under a slot of
  // their day or at a press.
  const ids = [
    ...(on ? stuckIds : await publicPages(db, stuckIds)),
    ...(queuedSnapshot?.docs.map((doc) => doc.id) ?? []),
  ];
  if (ids.length === 0) return withWaiting(result);
  if (await peopleImportBusy(now)) {
    return withWaiting({ ...result, skipped: "import" });
  }

  let taken = 0;
  for (const id of ids) {
    if (taken >= maxPages) break;
    const claim = await claimPublication(db, id, now, limit, pressedBy);
    if (claim === "cap") {
      result.capReached = true;
      break;
    }
    if (!claim) continue;
    taken += 1;
    try {
      const outcome = await publishPage(db, id, now);
      if (outcome.status === "published") {
        result.published.push(id);
        continue;
      }
      await releaseClaim(db, id, claim, outcome, now);
      if (outcome.status === "held") {
        result.held.push({ personId: id, reason: outcome.reason });
      } else {
        result.confirmed.push(id);
      }
    } catch (error) {
      console.error(`[declarations] publishing ${id} failed`, error);
      result.failed.push(id);
    }
  }
  return withWaiting(result);
}

/** The pages waiting in the queue, as the overview counts them: queued, or
 * taken up and not finished yet - by a pass under way, or by one cut short,
 * which the next takes up again. */
async function stillWaiting(db: Firestore): Promise<number> {
  const publications = db.collection(PUBLICATIONS);
  const counts = await Promise.all(
    (["queued", "publishing"] as const).map(
      async (status) =>
        (await publications.where("status", "==", status).count().get()).data()
          .count,
    ),
  );
  return counts.reduce((sum, count) => sum + count, 0);
}

/** Claims a page for this pass: a queued one takes a slot of the day if one
 * is left ("cap" if not), or at an admin's press none, in the admin's name; a
 * stuck one is taken up again on its own terms, its slot or its press. Null
 * when another pass got there first. */
async function claimPublication(
  db: Firestore,
  pageId: string,
  now: Date,
  limit: number,
  pressedBy: string | null,
): Promise<Claim | "cap" | null> {
  const ref = db.collection(PUBLICATIONS).doc(pageId);
  return db.runTransaction(async (tx) => {
    const publication = (await tx.get(ref)).data() as
      StoredPublication | undefined;
    const at = Timestamp.fromDate(now);
    if (publication?.status === "publishing") {
      if (millisOf(publication.claimedAt) > now.getTime() - STUCK_PUBLISHING_MS)
        return null;
      tx.update(ref, { claimedAt: at, updatedAt: at });
      return {
        day: publication.pressedBy
          ? null
          : (publication.day ?? warsawDate(now)),
        claimedAt: at,
      };
    }
    if (publication?.status !== "queued") return null;

    // An admin's no is never queued by this release, but an older one hands
    // an admin's-date hold to the next readers' crop with the page's date,
    // declined or not. Such a page goes back to its hold, still declined.
    if (publication.declinedAt) {
      tx.update(ref, {
        status: "held",
        reason: publication.reason ?? "admin_decision",
        heldAt: at,
        updatedAt: at,
      });
      return null;
    }

    // A page can come back to the queue with an earlier claim's terms still
    // on its record, so each claim clears the other kind's.
    if (pressedBy) {
      tx.update(ref, {
        status: "publishing",
        claimedAt: at,
        pressedBy,
        day: FieldValue.delete(),
        updatedAt: at,
      });
      return { day: null, claimedAt: at };
    }
    const day = warsawDate(now);
    const limitRef = db.collection(PUBLISH_LIMITS).doc(day);
    const count = Number((await tx.get(limitRef)).get("count") ?? 0);
    if (count >= limit) return "cap";
    tx.set(limitRef, { day, count: count + 1, updatedAt: at }, { merge: true });
    tx.update(ref, {
      status: "publishing",
      claimedAt: at,
      day,
      pressedBy: FieldValue.delete(),
      updatedAt: at,
    });
    return { day, claimedAt: at };
  });
}

/** Gives a page's slot back, where it took one, and records why it did not go
 * up, together - but only while the page is still this pass's: `publishing`,
 * under the claim it wrote. A pass slower than `STUCK_PUBLISHING_MS` has been
 * overtaken by the one that took the page up again, and what that one
 * recorded, and the slot it holds, are not this one's to change. */
async function releaseClaim(
  db: Firestore,
  pageId: string,
  claim: Claim,
  outcome: Exclude<PublishOutcome, { status: "published" }>,
  now: Date,
): Promise<void> {
  const ref = db.collection(PUBLICATIONS).doc(pageId);
  // A press took no slot, so it has none to give back.
  const limitRef = claim.day
    ? db.collection(PUBLISH_LIMITS).doc(claim.day)
    : null;
  await db.runTransaction(async (tx) => {
    const publicationSnapshot = await tx.get(ref);
    const limitSnapshot = limitRef ? await tx.get(limitRef) : null;
    const publication = publicationSnapshot.data() as
      StoredPublication | undefined;
    if (
      publication?.status !== "publishing" ||
      millisOf(publication.claimedAt) !== claim.claimedAt.toMillis()
    ) {
      return;
    }
    const at = Timestamp.fromDate(now);
    if (limitRef && limitSnapshot) {
      const count = Number(limitSnapshot.get("count") ?? 0);
      tx.set(
        limitRef,
        { day: claim.day, count: Math.max(0, count - 1), updatedAt: at },
        { merge: true },
      );
    }
    tx.update(
      ref,
      outcome.status === "held"
        ? { status: "held", reason: outcome.reason, heldAt: at, updatedAt: at }
        : { status: "confirmed", reason: null, updatedAt: at },
    );
  });
}

/** The ids among these whose page is public now. */
async function publicPages(
  db: Firestore,
  ids: readonly string[],
): Promise<string[]> {
  const found = await publicNodes(db, ids);
  return ids.filter((id) => found.has(id));
}

// ---------------------------------------------------------------------------
// A held page, looked at again
// ---------------------------------------------------------------------------

/**
 * An admin's „Sprawdź ponownie” on /admin/oswiadczenia: the one way a hold is
 * asked again. Nothing else reads a held page, since a hold outlasts a later
 * match (`nextPublication`), so without it a page stays held after whatever
 * held it has gone - a crop withdrawn, a post added, a page split.
 *
 * The page goes through `publishPage` the way an admin's press takes it up,
 * past the daily limit and in no slot, and the night window and a running
 * import stop it as they stop every pass: nothing is claimed then, and the
 * page stays as it was. A page that passes goes up with its relations. One
 * that does not is held again, for what stops it now, which can be another
 * reason than the one the admin looked at. A page found public already is
 * `confirmed`, which is how a hold left behind by a publication nobody closed
 * leaves the list - except one held for two pages, which is asked whether
 * another live page still has its date first: a public page is never checked
 * by `publishPage`, and confirming it would link a declaration that may be
 * the other page's.
 *
 * A pass that fails before the page went up puts the hold back as it was,
 * rather than leaving the page `publishing` with no reason; one that fails
 * after it leaves the claim for the next pass to finish.
 *
 * Throws a 404 for a page with no record and a 409 for one that is not held,
 * that an admin declined, or that only a person can publish (`claimHeld`).
 */
export async function recheckPublication(
  db: Firestore,
  pageId: string,
  pressedBy: string,
  now: Date = new Date(),
): Promise<RecheckResult> {
  if (inPeopleImportWindow(now)) {
    return { outcome: "skipped", skipped: "night" };
  }
  if (await peopleImportBusy(now)) {
    return { outcome: "skipped", skipped: "import" };
  }
  const { claim, reason } = await claimHeld(db, pageId, now, pressedBy);
  let outcome: PublishOutcome;
  try {
    outcome =
      reason === "two_pages" && (await stillTwoPages(db, pageId))
        ? held("two_pages")
        : await publishPage(db, pageId, now);
  } catch (error) {
    // Back on hold as it was, unless the page went up before the failure:
    // then the claim stays, and the next pass finishes the relations on its
    // terms, as it does for a press cut short.
    const page = await db
      .collection("nodes")
      .doc(pageId)
      .get()
      .then(
        (snapshot) => snapshot.data(),
        () => undefined,
      );
    if (reason && page && !pageIsPublic(page)) {
      await releaseClaim(
        db,
        pageId,
        claim,
        { status: "held", reason },
        now,
      ).catch(() => {});
    }
    throw error;
  }
  if (outcome.status === "published") return { outcome: "published" };
  await releaseClaim(db, pageId, claim, outcome, now);
  return outcome.status === "held"
    ? { outcome: "held", reason: outcome.reason }
    : { outcome: "confirmed" };
}

/** Whether another live page is born on the day of the page's settled crops,
 * which is what a `two_pages` hold waits on. */
async function stillTwoPages(db: Firestore, pageId: string): Promise<boolean> {
  const [publication, page] = await db.getAll(
    db.collection(PUBLICATIONS).doc(pageId),
    db.collection("nodes").doc(pageId),
  );
  const born = birthDateOf(page?.data());
  const matching = (
    await agreedExtracts(db, asStrings(publication?.get("extractIds")))
  ).filter((extract) => agreedDay(extract) === born);
  return matching.length > 0 && anotherPageBornThatDay(db, pageId, matching);
}

/** Claims a held page for the admin who asked, the way a press claims a queued
 * one, and says what it was held for. The reason goes with it: `pageCheck`
 * takes a `two_pages` on the record at its word, and this is the one claim
 * that asks it again.
 *
 * A draft held on an admin's date is refused: `agreedExtracts` leaves such a
 * crop out, so the page would come back as no longer matching. So is a page an
 * admin declined, until it is put back. */
async function claimHeld(
  db: Firestore,
  pageId: string,
  now: Date,
  pressedBy: string,
): Promise<{ claim: Claim; reason: PublicationHoldReason | null }> {
  const ref = db.collection(PUBLICATIONS).doc(pageId);
  const nodeRef = db.collection("nodes").doc(pageId);
  return db.runTransaction(async (tx) => {
    const publication = (await tx.get(ref)).data() as
      StoredPublication | undefined;
    if (!publication) {
      throw createError({
        statusCode: 404,
        message: "Nie ma takiej publikacji.",
      });
    }
    if (publication.status !== "held") {
      throw createError({
        statusCode: 409,
        message: "Ta publikacja nie jest już wstrzymana.",
      });
    }
    if (publication.declinedAt) {
      throw createError({
        statusCode: 409,
        message: "Ta osoba jest odłożona: najpierw ją przywróć.",
      });
    }
    if (
      publication.reason === "admin_decision" &&
      !pageIsPublic((await tx.get(nodeRef)).data() ?? {})
    ) {
      throw createError({
        statusCode: 409,
        message: "Datę ustalił administrator: tę stronę publikuje się ręcznie.",
      });
    }
    const at = Timestamp.fromDate(now);
    tx.update(ref, {
      status: "publishing",
      reason: null,
      claimedAt: at,
      pressedBy,
      day: FieldValue.delete(),
      updatedAt: at,
    });
    return {
      claim: { day: null, claimedAt: at },
      reason: publication.reason ?? null,
    };
  });
}

// ---------------------------------------------------------------------------
// Publishing one page
// ---------------------------------------------------------------------------

/**
 * Publishes a queued page with its KRS jobs and the candidacies its
 * declarations were filed for, as `pipeline-declarations` - or holds it.
 *
 * Everything is read again rather than trusted from when the page was queued,
 * and the page is held, with the first reason that applies, unless:
 *
 * - it is still a live person page nobody marked as two people (`needs_split`);
 * - it still has a date one of its settled crops agreed on
 *   (`no_longer_matches`), and no other live page those crops name has that
 *   date too (`two_pages`) - asked again here, since a page can gain its date
 *   after the crop was compared;
 * - nobody kept it off the site: no unpublication on record, and no revision a
 *   person approved while it is a draft (`kept_hidden`) - an approval by the
 *   import, a migration or this automation is nobody's decision to hide it;
 * - no reviewer turned down a revision of it, short of a request to remove it
 *   (`revision_rejected`);
 * - no person's proposal about it is waiting, a removal included, however old
 *   (`pending_proposal`), and its newest revision was written automatically,
 *   so it is the import's and not a person's;
 * - it shows that newest revision as it stands (`no_revision`, also when there
 *   is none): that is the revision approved on the way up where the page has
 *   none approved, so what goes live is what was checked;
 * - the name readers agreed on, where they gave one, fits the page
 *   (`name_differs`);
 * - no settled crop that names the page, or that this automation flagged on
 *   it, was read as another birth date (`conflicting_reading`);
 * - somebody is paid for a public post on it (`no_public_post`): a live
 *   `employed` edge, drafts included, at a company the register shows the
 *   public sector owns, and not a seat on an organ nobody is paid to sit on -
 *   the site's own employment rule (`publicEmployment` in shared/stats.ts,
 *   `paidPublicPost` here). Every councillor files a declaration, so without
 *   this the queue publishes people whose page says nothing koryta.pl is for.
 *   A post that has ended counts: what the site records is that the money was
 *   public, not that it still is. Asked ahead of the candidacies, since a page
 *   this holds is one no candidacy would put up either;
 * - it has the candidacy the declaration was filed for - same year, the
 *   powiat or województwo the election edges point at, the office or a bare
 *   local one - and one only for each election (`no_candidacy_on_page`,
 *   `ambiguous_candidacy`);
 * - no reviewer rejected a revision of that candidacy and no person's own is
 *   waiting on it (`candidacy_reviewed`);
 * - none of its candidacies, drafts included, stand in two places in one
 *   election (`two_places`): the night's `test_nobody_stands_in_two_places_at_once`
 *   counts the published ones, and a draft beside them is a namesake's record
 *   on the page - whose committee the pipeline adds to the page's parties. A
 *   candidacy a reviewer rejected is not the page's and is left out. 169 of
 *   the 2,492 dated drafts with a candidacy on 2026-10-29 were held for this,
 *   266 on 2026-11-22. A clash the place of the declaration settles holds
 *   nothing: the runs elsewhere are a namesake's, and come off the page as it
 *   goes up, with his runs of other years in those places (`namesakeRuns`).
 *   232 of those 266 were such.
 *
 * Then the page goes up the way /api/nodes/publish puts it up: the import's
 * newest revision approved first, where the page has none approved or an
 * older one, in a commit of its own, then `published` with the audit row.
 * A namesake's runs come off first, in commits of their own. The page's commit
 * takes off the parties only those runs named, adds the parties of the
 * candidacies going up, and files „Inne” on a page that would go up naming no
 * party beside its candidacy and paid post (`fileParties`, rule in
 * shared/pageParties.ts).
 * `stats.isApproved` is left to the trigger in functions/src/nodes.ts, which
 * sets it on every change of visibility, as it does for that endpoint. The
 * relations follow in batches: the chosen candidacies as a reviewer's publish
 * would put them up (`publishEdgeInBatch`), and every job at a public company
 * that the people import's own rule for verified people would put live
 * (`approveWaitingEdge`) - where the page's birth date came with the register
 * entry the jobs are listed under (`dateCameWithEntry`). A job that rule
 * refuses, or at a company still in draft, stays off the site and is listed on
 * the record.
 *
 * A page found public already was published by somebody else while it waited
 * (`confirmed`), unless the last publication on record is this automation's:
 * then a pass was cut short after the page went up, and this one finishes the
 * relations. Such a page is never held - it went up under its day's slot, or
 * at an admin's press, and a hold would give the slot back for a page that is
 * live. What came in between holds the relations it is about instead: a
 * candidacy reviewed or standing in two places, every relation of a page
 * marked as two people.
 *
 * The record says whether the site published the page on its own
 * (`autoPublished`): not where the claim it went up under is an admin's press
 * (`pressedBy`), whose name the record keeps. The audit row and the approvals
 * are still this automation's: it is what read and checked the page, and what
 * the next pass recognises as its own work to finish or put back. The publish
 * row names the admin beside it (`pressed_by`), so that /aktywnosc and
 * /eksploruj/statystyki count the press as the admin's publication.
 */
export async function publishPage(
  db: Firestore,
  pageId: string,
  now: Date = new Date(),
): Promise<PublishOutcome> {
  const publicationRef = db.collection(PUBLICATIONS).doc(pageId);
  const nodeRef = db.collection("nodes").doc(pageId);
  const [publicationSnapshot, pageSnapshot] = await db.getAll(
    publicationRef,
    nodeRef,
  );
  const publication = publicationSnapshot?.data() as
    StoredPublication | undefined;
  const page = pageSnapshot?.data();
  if (!page || page.type !== "person") return held("needs_split");

  const audit = await pageAudit(db, pageId);
  // Never true of a removed or merged page, which is not public.
  const resumed = pageIsPublic(page);
  if (resumed && !lastPublishedHere(audit)) return { status: "confirmed" };
  if (!resumed && (page.deleted === true || page.merged_into)) {
    return held("needs_split");
  }

  const [extracts, revisions] = await Promise.all([
    agreedExtracts(db, publication?.extractIds ?? []),
    nodeRevisions(db, pageId),
  ]);
  const matching = extracts.filter(
    (extract) => agreedDay(extract) === birthDateOf(page),
  );

  // `approve` is the revision that goes up with the page, where it is not
  // the one the page has approved already.
  let approve: StoredRevision | null = null;
  if (!resumed) {
    const check = await pageCheck(db, {
      pageId,
      page,
      publication,
      audit,
      revisions,
      matching,
    });
    if ("reason" in check) return held(check.reason);
    approve = check.approve;
  }

  const edges = (
    await db.collection("edges").where("source", "==", pageId).get()
  ).docs.map((doc) => ({ id: doc.id, data: doc.data() as Edge }));

  const jobs = edges.filter(
    (edge) => edge.data.type === "employed" && edge.data.deleted !== true,
  );
  // Read whole, not just for whether each is public: the rule below asks who
  // owns the place and what supervises it.
  const companyNodes = await readNodes(
    db,
    jobs.map((job) => job.data.target),
  );
  // Nobody is paid for a public post on this page, so the site does not
  // publish it. Asked before the candidacies, which say nothing about whether
  // the page is one koryta.pl publishes at all; a draft job counts, since the
  // page goes up with its jobs and a company still in draft only holds the
  // relation (`company_draft`).
  if (
    !resumed &&
    !jobs.some((job) =>
      isPublicEmployment(job.data, companyNodes.get(job.data.target)),
    )
  ) {
    return held("no_public_post");
  }

  const elections = edges.filter(
    (edge) => edge.data.type === "election" && edge.data.deleted !== true,
  );
  const units = unitsOf(matching);
  const regions = await publicNodes(
    db,
    units.map((unit) => regionOf(unit)),
  );
  const choice = chooseCandidacies(elections, units, regions);
  const chosen = "chosen" in choice ? choice.chosen : [];
  if (!resumed && "reason" in choice) return held(choice.reason);

  const companies = publicAmong(companyNodes);
  const heldEdges: { id: string; reason: PublicationEdgeHold }[] = [];
  const waitingJobs = jobs.filter((job) => {
    const settled = settledEdgeRefusal(job.data as DocumentData);
    if (settled === "live" || settled === "deleted") return false;
    if (!companies.has(job.data.target)) {
      heldEdges.push({ id: job.id, reason: "company_draft" });
      return false;
    }
    if (settled) {
      heldEdges.push({ id: job.id, reason: settled });
      return false;
    }
    return true;
  });
  const waitingCandidacies = chosen.filter((edge) => !pageIsPublic(edge.data));
  // Every candidacy's, not only the chosen ones': a reviewer's no on any of
  // them says which records on the page are not the person's.
  const edgeRevisions = await edgeRevisionsForMany(db, [
    ...elections.map((edge) => edge.id),
    ...waitingJobs.map((job) => job.id),
  ]);

  // Somebody's word on a candidacy: a reviewer's no, or a person's own
  // version of it waiting. Before the page is up that holds the page; in a
  // pass finishing another's, the page is up already, and only the candidacy
  // stays off the site.
  const reviewed = new Map<string, PublicationEdgeHold>();
  for (const edge of waitingCandidacies) {
    const own = edgeRevisions.get(edge.id) ?? [];
    if (own.some(turnedDown)) {
      reviewed.set(edge.id, "rejected");
    } else if (
      own.some((each) => each.status === "pending" && writtenByPerson(each))
    ) {
      reviewed.set(edge.id, "by_hand");
    }
  }
  const considered = consideredCandidacies(elections, chosen, edgeRevisions);
  let clashing = clashingCandidacies(pageId, considered);
  // A clash the place of the declaration settles holds nothing: the runs
  // elsewhere are a namesake's, and come off the page as it goes up, with
  // his other runs there.
  let namesakes: StoredEdge[] = [];
  if (!resumed && reviewed.size === 0 && clashing.size > 0) {
    namesakes = namesakeRuns(pageId, considered, units, edgeRevisions) ?? [];
    const gone = new Set(namesakes.map((edge) => edge.id));
    clashing = clashingCandidacies(
      pageId,
      considered.filter((edge) => !gone.has(edge.id)),
    );
  }
  if (!resumed) {
    if (reviewed.size > 0) return held("candidacy_reviewed");
    if (clashing.size > 0) return held("two_places");
  }
  // A page marked as two people after it went up: nothing more goes up with
  // it until somebody splits it.
  const stopped = resumed && !!page.needs_split;
  const candidaciesToPublish = waitingCandidacies.filter((edge) => {
    const reason: PublicationEdgeHold | undefined = stopped
      ? "needs_split"
      : (reviewed.get(edge.id) ??
        (clashing.has(edge.id) ? "two_places" : undefined));
    if (reason) heldEdges.push({ id: edge.id, reason });
    return !reason;
  });

  const fromEntry = dateCameWithEntry(page, revisions);
  const jobsToPublish = waitingJobs.filter((job) => {
    const refusal = waitingEdgeRefusal(
      job.data as DocumentData,
      edgeRevisions.get(job.id) ?? [],
    );
    if (refusal === "live" || refusal === "deleted") return false;
    const reason: PublicationEdgeHold | null =
      refusal ??
      (stopped ? "needs_split" : fromEntry ? null : "date_not_from_entry");
    if (reason) heldEdges.push({ id: job.id, reason });
    return !reason;
  });

  let approvedRevision: string | null = null;
  let parties: FiledParties = { dropped: [], added: [] };
  if (!resumed) {
    // In commits of their own, first: one that fails leaves a draft whose
    // next pass finds the clash gone.
    await removeNamesakeRuns(db, namesakes, namesakeReason(units));
    // Its own commit, before the one below, as in /api/nodes/publish: the
    // worst a failure in between leaves is a page approved and still hidden,
    // which the next pass recognises as this automation's (`keptHidden`). No
    // notification: the revision is the import's, and its author is a robot
    // (`notifyRevisionReviewed` would find nobody to tell).
    if (approve) {
      await applyRevision(
        db,
        db.collection("revisions").doc(approve.id),
        approve,
        actor,
      );
      approvedRevision = approve.id;
    }
    const batch = db.batch();
    // What the page shows once this pass is through.
    const shown = [
      ...elections.filter(({ data }) => pageIsPublic(data)),
      ...candidaciesToPublish,
      ...jobs.filter(({ data }) => pageIsPublic(data)),
      ...jobsToPublish,
    ].map(({ data }) => ({ ...data, published: true }));
    parties = await fileParties(db, batch, nodeRef, {
      shown,
      companies: companyNodes,
      candidacies: elections,
      namesakes: new Set(namesakes.map((edge) => edge.id)),
      approved: candidaciesToPublish,
    });
    batch.update(nodeRef, {
      published: true,
      [CONTENT_CHANGED_AT]: now.toISOString(),
    });
    recordAudit(
      db,
      {
        action: "publish",
        collection: "nodes",
        target_id: pageId,
        user: DECLARATION_ACTOR,
        // The admin, where the page goes up under the claim of their press.
        // Not where a sweep puts a page back after a stale write
        // (`restoreReverted`, record `published`): that is this automation
        // repairing its own work, and nobody deciding a second time.
        ...(publication?.status === "publishing" && publication.pressedBy
          ? { pressed_by: publication.pressedBy }
          : {}),
      },
      batch,
    );
    await batch.commit();
  }

  const published = await publishRelations(
    db,
    [
      ...candidaciesToPublish.map((edge) => ({
        ...edge,
        kind: "candidacy" as const,
      })),
      ...jobsToPublish.map((job) => ({ ...job, kind: "job" as const })),
    ],
    edgeRevisions,
  );

  const at = Timestamp.fromDate(now);
  // What earlier passes put up stays on the record: a page put back after a
  // stale write finds its relations live already, and publishes none.
  const removed = unique([
    ...(publication?.edges?.removed ?? []),
    ...namesakes.map((edge) => edge.id),
  ]);
  const edgesRecord = {
    published: unique([...(publication?.edges?.published ?? []), ...published]),
    held: heldEdges,
    ...(removed.length > 0 ? { removed } : {}),
  };
  await publicationRef.set(
    {
      personId: pageId,
      status: "published",
      reason: null,
      publishedAt: at,
      // The day of the slot it went up under. A page an admin pressed for
      // took none, and was not published by the site on its own.
      ...(publication?.pressedBy
        ? {}
        : { day: publication?.day ?? warsawDate(now) }),
      autoPublished: !publication?.pressedBy,
      // A pass that finishes another's does not know what that one approved.
      ...(resumed ? {} : { approvedRevision }),
      edges: edgesRecord,
      updatedAt: at,
    },
    { merge: true },
  );
  console.info(
    `[declarations] published ${pageId} with ${published.length} relation(s), ` +
      `${heldEdges.length} held` +
      (namesakes.length > 0
        ? `, ${namesakes.length} namesake run(s) taken off`
        : "") +
      (parties.dropped.length > 0
        ? `, without ${parties.dropped.join(", ")}`
        : "") +
      (parties.added.length > 0 ? `, with ${parties.added.join(", ")}` : ""),
  );
  return { status: "published", approvedRevision, edges: edgesRecord };
}

function held(reason: PublicationHoldReason): PublishOutcome {
  return { status: "held", reason };
}

/** The checks on the page itself, before it first goes up, in the order the
 * reasons are reported (`publishPage`): the first that applies, or the
 * revision to approve on the way up - null where the page shows the one it
 * has approved already. */
async function pageCheck(
  db: Firestore,
  args: {
    pageId: string;
    page: DocumentData;
    publication: StoredPublication | undefined;
    audit: readonly AuditEntry[];
    revisions: readonly StoredRevision[];
    matching: readonly DocumentData[];
  },
): Promise<
  { reason: PublicationHoldReason } | { approve: StoredRevision | null }
> {
  const { pageId, page, publication, audit, revisions, matching } = args;
  if (page.needs_split) return { reason: "needs_split" };
  if (matching.length === 0) return { reason: "no_longer_matches" };
  if (
    publication?.reason === "two_pages" ||
    (await anotherPageBornThatDay(db, pageId, matching))
  ) {
    return { reason: "two_pages" };
  }
  if (await keptHidden(db, page, audit, revisions)) {
    return { reason: "kept_hidden" };
  }
  // A request to remove the page that a reviewer turned down is the one no
  // that says the page should stay; any other is a reviewer disputing what
  // the page says, which the automation does not settle by approving an
  // older revision of the import's in its place.
  if (
    revisions.some(
      (revision) =>
        turnedDown(revision) &&
        (revision.data as DocumentData | undefined)?.deleted !== true,
    )
  ) {
    return { reason: "revision_rejected" };
  }
  // Every revision, not just the newest: a removal request is never the
  // revision a page would go up with, and the import files a revision of its
  // own over a correction it knows nothing about.
  if (
    revisions.some(
      (revision) => revision.status === "pending" && writtenByPerson(revision),
    )
  ) {
    return { reason: "pending_proposal" };
  }
  const newest = latestPublishableRevision([...revisions]);
  if (newest && newest.update_automatic !== true) {
    return { reason: "pending_proposal" };
  }
  // Approving writes the revision over the page, so it has to be the page as
  // it stands: the date the readers matched, the name they checked, and
  // nothing the page has lost since, the way an edge is approved only where
  // it holds the revision (`publishCandidateRevision`). Of the 5,946 dated
  // drafts of 2026-10-29 with none approved and the import's revision the
  // newest, 34 did not show it.
  if (!newest || !holdsRevision(page, newest.data)) {
    return { reason: "no_revision" };
  }
  const misnamed = matching.some(
    (extract) =>
      typeof extract.agreedName === "string" &&
      extract.agreedName.trim() !== "" &&
      !nameFitsPage(extract.agreedName, String(page.name ?? "")),
  );
  if (misnamed) return { reason: "name_differs" };
  const other = await readingsOfAnotherDay(db, pageId, birthDateOf(page));
  if (other.length > 0) return { reason: "conflicting_reading" };
  return {
    approve: approvedRevisionId(page.revision_id) === newest.id ? null : newest,
  };
}

/** Whether a person rejected the revision. A migration's rejection closes a
 * snapshot a newer one replaced, and the import's a proposal of its own it no
 * longer makes: neither says anything against the page or the candidacy. */
function turnedDown(revision: Revision): boolean {
  return (
    revision.status === "rejected" && !isAutomatedUid(revision.review_user)
  );
}

/** The page's own rows of the audit log. */
async function pageAudit(db: Firestore, pageId: string): Promise<AuditEntry[]> {
  const snapshot = await db
    .collection("audit")
    .where("target_id", "==", pageId)
    .get();
  return snapshot.docs
    .map((doc) => doc.data() as AuditEntry)
    .filter((row) => row.collection === "nodes");
}

/** Whether the last decision on record about who may see the page is this
 * automation publishing it. */
function lastPublishedHere(audit: readonly AuditEntry[]): boolean {
  const last = audit
    .filter((row) => row.action === "publish" || row.action === "unpublish")
    .sort((a, b) => String(a.at).localeCompare(String(b.at)))
    .at(-1);
  return last?.action === "publish" && last.user === DECLARATION_ACTOR;
}

/** Whether somebody kept the page off the site: took it off once, or
 * approved a revision of it and left it hidden.
 *
 * Only a person's approval is such a decision. The import approves its own
 * revisions where it is told to (`autoapprove`), the merge migrations approve
 * what they write, and this automation approves the import's revision in a
 * pass that may stop before the page goes up: 99 of the 113 drafts with an
 * approved revision on 2026-10-29 were approved by one of those, none of them
 * a person choosing to keep a page hidden. An approval with nobody on record
 * is counted as a person's. */
async function keptHidden(
  db: Firestore,
  page: DocumentData,
  audit: readonly AuditEntry[],
  revisions: readonly StoredRevision[],
): Promise<boolean> {
  if (audit.some((row) => row.action === "unpublish")) return true;
  const approved = approvedRevisionId(page.revision_id);
  if (!approved) return false;
  const revision =
    revisions.find((each) => each.id === approved) ??
    ((await db.collection("revisions").doc(approved).get()).data() as
      Revision | undefined);
  return !isAutomatedUid(revision?.review_user);
}

/** Whether a live page other than this one, among those the crops name, has
 * the date they agreed on. The crop was compared with its pages when it
 * settled; one of them may have had no date then, and the import may have
 * brought it since. */
async function anotherPageBornThatDay(
  db: Firestore,
  pageId: string,
  extracts: readonly DocumentData[],
): Promise<boolean> {
  for (const extract of extracts) {
    const agreed = agreedDay(extract);
    const pages = await livePages(db, asStrings(extract.personIds));
    if (
      pages.some(
        (page) => page.id !== pageId && birthDateOf(page.data) === agreed,
      )
    ) {
      return true;
    }
  }
  return false;
}

/** The settled crops the page is named on, or that this automation flagged on
 * it, that were read as a date the page does not have: what
 * `conflicting_reading` holds a page for, and what /admin/oswiadczenia shows on
 * its row. A declaration of the same person that disagrees is a doubt the
 * matching one does not settle, and the note the automation filed about it is
 * still waiting for somebody. The flagged ones are read again rather than
 * counted, so a page whose date a reviewer has since corrected to the reading
 * is not held for it. */
export async function readingsOfAnotherDay(
  db: Firestore,
  pageId: string,
  born: string,
): Promise<DocumentSnapshot[]> {
  const [note, named] = await Promise.all([
    db.collection("notes").doc(`${pageId}_${DECLARATION_ACTOR}`).get(),
    db
      .collection(EXTRACTS)
      .where("personIds", "array-contains", pageId)
      .limit(READINGS_PER_PAGE)
      .get(),
  ]);
  const crops = new Map<string, DocumentSnapshot>(
    named.docs.map((doc) => [doc.id, doc]),
  );
  const flagged = unique(
    ((note.data() as Note | undefined)?.sources ?? [])
      .map((entry) => entry.declarationExtractId)
      .filter((id): id is string => typeof id === "string" && !crops.has(id)),
  );
  if (flagged.length > 0) {
    const snapshots = await db.getAll(
      ...flagged.map((id) => db.collection(EXTRACTS).doc(id)),
    );
    for (const snapshot of snapshots) {
      if (snapshot.data()) crops.set(snapshot.id, snapshot);
    }
  }
  return [...crops.values()].filter((crop) => {
    const day = agreedDay(crop.data());
    return day !== null && day !== born;
  });
}

/** Whether the page's birth date came with the register entry its jobs are
 * listed under, so that a declaration confirming the date says something
 * about whose jobs they are.
 *
 * The jobs on a page are its register entry's: the import never sends a page
 * another entry's payload (`refuseAnotherEntry`). The date need not be that
 * entry's. The import never rewrites a stored one, so a page that linked its
 * entry before a person typed a date, or got its date from somewhere else
 * first, can store somebody else's: seven pages of the 10-10 export reached
 * through their own entry did, four of them a namesake's. A councillor whose
 * declaration matches that date is the date's owner, and the entry's board
 * seats would go up under the councillor's name.
 *
 * So the oldest revision that carries the date must have been written by the
 * import, not a person, and link the entry the page links now - or none, on a
 * page with none, whose jobs came from payloads the import matched to it by
 * name and that very date. 5,960 of the 6,017 dated drafts of 2026-10-29
 * qualify.
 */
function dateCameWithEntry(
  page: DocumentData,
  revisions: readonly StoredRevision[],
): boolean {
  const born = birthDateOf(page);
  const first = revisions
    .filter((revision) => {
      const data = revision.data as DocumentData | undefined;
      return (
        !turnedDown(revision) &&
        data?.deleted !== true &&
        birthDateOf(data) === born
      );
    })
    .sort(oldestFirst)[0];
  if (!first || writtenByPerson(first)) return false;
  return (
    registerEntry((first.data as DocumentData).rejestrIo) ===
    registerEntry(page.rejestrIo)
  );
}

function oldestFirst(a: StoredRevision, b: StoredRevision): number {
  const timeA = normalizeUpdateTime(a.update_time) ?? "";
  const timeB = normalizeUpdateTime(b.update_time) ?? "";
  if (timeA !== timeB) return timeA < timeB ? -1 : 1;
  return a.id.localeCompare(b.id);
}

/** The crops still settled on a full date, of those named. One an admin has
 * settled since it was recorded is left out unless `byAdmin` says otherwise:
 * an admin's date is no match the automation acts on (`matchPages`), so a
 * page whose crop an admin corrected to the page's date is held as no longer
 * matching, not published on it. */
async function agreedExtracts(
  db: Firestore,
  ids: readonly string[],
  { byAdmin = false }: { byAdmin?: boolean } = {},
): Promise<DocumentData[]> {
  if (ids.length === 0) return [];
  const snapshots = await db.getAll(
    ...unique(ids).map((id) => db.collection(EXTRACTS).doc(id)),
  );
  return snapshots
    .map((snapshot) => snapshot.data())
    .filter(
      (data): data is DocumentData =>
        agreedDay(data) !== null && (byAdmin || !settledByAdmin(data)),
    );
}

/**
 * The declarations a page's record may show on the page
 * (/api/nodes/<id>/declarations): those of its crops that still confirm the
 * page's birth date as it stands, settled on that very day, each file once.
 *
 * An admin's date counts here, though the automation publishes nothing on it
 * (`agreedExtracts`): a page somebody published, or whose date an admin
 * settled, shows its declaration all the same (decision on 2026-11-18).
 *
 * The record lists the crops that matched when it was written, and nothing
 * takes one off it: since then a reviewer may have corrected the page's
 * date, and an admin may have withdrawn the crop or settled it on another
 * day, the page's new one included. So the crops are read again here, the
 * way `publishPage` reads them, rather than the record trusted.
 */
export async function confirmedDeclarations(
  db: Firestore,
  record: DocumentData | undefined,
  page: DocumentData,
): Promise<LinkedDeclaration[]> {
  const born = birthDateOf(page);
  if (!born) return [];
  const crops = await agreedExtracts(db, asStrings(record?.extractIds), {
    byAdmin: true,
  });
  return crops
    .filter((crop) => agreedDay(crop) === born)
    .reduce<LinkedDeclaration[]>(
      (linked, crop) => withDeclaration(linked, declarationOf(crop)),
      [],
    );
}

type Unit = {
  teryt: string;
  level?: string;
  office: string;
  year: number;
  /** „powiat tucholski”, as the crawler names the office's unit. */
  unitName?: string;
};

/** The units the crops were filed for, each once. */
function unitsOf(extracts: readonly DocumentData[]): Unit[] {
  const units = new Map<string, Unit>();
  for (const extract of extracts) {
    for (const unit of Array.isArray(extract.units) ? extract.units : []) {
      if (typeof unit?.teryt !== "string" || !unit.office || !unit.year) {
        continue;
      }
      units.set(`${unit.teryt}|${unit.office}|${unit.year}`, unit as Unit);
    }
  }
  return [...units.values()];
}

/** The region node a unit's candidacies point at. The election edges are
 * filed under the powiat (a gmina's or a city's) or the województwo (the
 * sejmik), never under the gmina itself. */
function regionOf(unit: Unit): string {
  return `teryt${placeOf(unit)}`;
}

/** The TERYT code of that region: the place a unit's declaration puts the
 * person in. */
function placeOf(unit: Unit): string {
  return unit.teryt.slice(0, unit.level === "wojewodztwo" ? 2 : 4);
}

/** These ids' nodes, those that exist, read in chunks of 100. */
async function readNodes(
  db: Firestore,
  ids: readonly string[],
): Promise<Map<string, DocumentData>> {
  const wanted = unique(ids.filter((id) => typeof id === "string" && id));
  const found = new Map<string, DocumentData>();
  for (let i = 0; i < wanted.length; i += 100) {
    const snapshots = await db.getAll(
      ...wanted.slice(i, i + 100).map((id) => db.collection("nodes").doc(id)),
    );
    for (const snapshot of snapshots) {
      if (snapshot.exists) found.set(snapshot.id, snapshot.data() ?? {});
    }
  }
  return found;
}

/** The ids among these nodes whose page is public. */
function publicAmong(nodes: ReadonlyMap<string, DocumentData>): Set<string> {
  const found = new Set<string>();
  for (const [id, data] of nodes) {
    if (pageIsPublic(data)) found.add(id);
  }
  return found;
}

/** The ids among these whose node is public. */
async function publicNodes(
  db: Firestore,
  ids: readonly string[],
): Promise<Set<string>> {
  return publicAmong(await readNodes(db, ids));
}

type StoredEdge = { id: string; data: Edge };

/** The one of a unit's candidacies that names its office, where nothing the
 * others say is against it: each is a bare local one, on no other committee's
 * list and with no win it lacks. Whichever run such a copy stands for, the
 * declaration's is the one of its office. All of them otherwise. */
function namedOverBare(matches: readonly StoredEdge[]): readonly StoredEdge[] {
  const named = matches.filter(({ data }) => !unnamedLocal(data));
  const run = named[0]?.data;
  if (named.length !== 1 || !run) return matches;
  const contradicts = ({ data }: StoredEdge) =>
    edgeRelation(data, run) === "conflict" || (!!data.elected && !run.elected);
  return matches.some((match) => match.data !== run && contradicts(match))
    ? matches
    : named;
}

/** The page's candidacies the declaration was filed for: for each unit, the
 * one election edge of its year in its region, for its office or a bare local
 * one („Samorząd”, or none in a year of local elections only). A by-election
 * is a contest of its own and never one of them. Two edges for one election
 * leave the automation unable to say which is the declaration's, unless only
 * one of them names the office (`namedOverBare`). */
function chooseCandidacies(
  elections: readonly StoredEdge[],
  units: readonly Unit[],
  publicRegions: ReadonlySet<string>,
):
  | { chosen: StoredEdge[] }
  | { reason: "no_candidacy_on_page" | "ambiguous_candidacy" } {
  const chosen = new Map<string, StoredEdge>();
  const byElection = new Map<string, Set<string>>();
  for (const unit of units) {
    const region = regionOf(unit);
    const matches = namedOverBare(
      elections.filter(
        ({ data }) =>
          data.by_election !== true &&
          String(data.start_date ?? "").slice(0, 4) === String(unit.year) &&
          data.target === region &&
          (data.position === unit.office || unnamedLocal(data)),
      ),
    );
    if (matches.length > 1) return { reason: "ambiguous_candidacy" };
    // A relation cannot go up while one of its ends is a draft.
    if (!publicRegions.has(region)) continue;
    const election = `${unit.year}|${unit.office}`;
    for (const match of matches) {
      chosen.set(match.id, match);
      byElection.set(
        election,
        (byElection.get(election) ?? new Set()).add(match.id),
      );
    }
  }
  if ([...byElection.values()].some((ids) => ids.size > 1)) {
    return { reason: "ambiguous_candidacy" };
  }
  if (chosen.size === 0) return { reason: "no_candidacy_on_page" };
  return { chosen: [...chosen.values()] };
}

/** Whether a revision is a person's word: written by hand, by somebody who is
 * not a pipeline or a migration. The old uploader wrote under a person's uid
 * with `update_automatic` set, and the merge migrations without it. */
function writtenByPerson(revision: Revision): boolean {
  return (
    revision.update_automatic !== true && !isAutomatedUid(revision.update_user)
  );
}

/** A stored candidacy of the page, as the two-places rule reads it. */
function candidacyOn(pageId: string) {
  return ({ data }: StoredEdge): Candidacy => ({
    personId: pageId,
    regionId: data.target,
    startDate: data.start_date,
    position: data.position,
    byElection: data.by_election,
  });
}

/** The ids of the candidacies among `rows` that put the person in two places
 * in one election - grouped by the election, the way the night counts them,
 * so a European run beside a local one in 2024 is two contests. Grouped by
 * `placeClashes`, as the publish dialog and the person page group them. */
export function clashingCandidacies(
  pageId: string,
  rows: readonly StoredEdge[],
): Set<string> {
  const clashes = placeClashes(rows, candidacyOn(pageId));
  return new Set(clashes.flatMap((clash) => clash.rows.map((row) => row.id)));
}

/** The candidacies the two-places rule is asked about: all of the page's
 * but those a reviewer rejected, which are not the person's - unless the
 * declaration was filed for one. */
function consideredCandidacies(
  elections: readonly StoredEdge[],
  chosen: readonly StoredEdge[],
  edgeRevisions: ReadonlyMap<string, readonly Revision[]>,
): StoredEdge[] {
  const chosenIds = new Set(chosen.map((edge) => edge.id));
  return elections.filter(
    (edge) =>
      chosenIds.has(edge.id) ||
      !(edgeRevisions.get(edge.id) ?? []).some(turnedDown),
  );
}

/** The page's runs that stand in two places beside a run where its
 * declarations were filed (`units`): a namesake's, which the page goes up
 * without (decision on 2026-11-22). PKW records are attached to everybody
 * they fit, so a common name brings other people's runs; the declaration,
 * whose birth date is the page's, says which place is the person's. With
 * them, his runs of other years in those places (`runsInPlaces`, decision on
 * 2026-12-09).
 *
 * Null where that does not settle every clash (`runsElsewhere`), and where a
 * clashing run it would take off is not the import's alone (`vouchedFor`).
 * That is a person's word, which the automation leaves to a reviewer. A run
 * of another year a person stands behind just stays on the page: it clashes
 * with no run of the person's, so it holds nothing. */
function namesakeRuns(
  pageId: string,
  candidacies: readonly StoredEdge[],
  units: readonly Unit[],
  edgeRevisions: ReadonlyMap<string, readonly Revision[]>,
): StoredEdge[] | null {
  const candidacyOf = candidacyOn(pageId);
  const runs = runsElsewhere(
    placeClashes(candidacies, candidacyOf),
    candidacyOf,
    units.map(placeOf),
  );
  const vouched = vouchedFor(edgeRevisions);
  if (!runs || runs.some(vouched)) return null;
  const clashing = new Set(runs.map(({ id }) => id));
  const sameplace = runsInPlaces(
    candidacies.filter(({ id }) => !clashing.has(id)),
    candidacyOf,
    placesOf(runs),
  );
  return [...runs, ...sameplace.filter((run) => !vouched(run))];
}

/** Whether a run is a person's word rather than the import's alone: live, or
 * somebody wrote or reviewed a version of it. */
function vouchedFor(edgeRevisions: ReadonlyMap<string, readonly Revision[]>) {
  return ({ id, data }: StoredEdge): boolean =>
    pageIsPublic(data) ||
    (edgeRevisions.get(id) ?? []).some(
      (revision) =>
        writtenByPerson(revision) ||
        (!!revision.review_user && !isAutomatedUid(revision.review_user)),
    );
}

/** The TERYT codes the runs stand in, each once. */
function placesOf(runs: readonly StoredEdge[]): string[] {
  return unique(
    runs.flatMap(({ data }) => {
      const teryt = regionTeryt(data.target);
      return teryt ? [teryt] : [];
    }),
  );
}

/** The runs a pass would take off a draft held for two places now - none
 * where no clash is left - or null where the place of its declarations does
 * not settle its clashes, or the page is public or gone: what
 * scripts/migrate/requeue-settled-two-places-holds.ts asks of each such hold.
 * Read as `publishPage` reads them: the crops with the page's date, the
 * candidacies they were filed for, the reviewers' word. */
export async function namesakeRunsOnPage(
  db: Firestore,
  pageId: string,
): Promise<string[] | null> {
  const [publicationSnapshot, pageSnapshot] = await db.getAll(
    db.collection(PUBLICATIONS).doc(pageId),
    db.collection("nodes").doc(pageId),
  );
  const publication = publicationSnapshot?.data() as
    StoredPublication | undefined;
  const page = pageSnapshot?.data();
  // A page publishPage would hold for being no page at all, or that is up.
  if (
    page?.type !== "person" ||
    page.deleted === true ||
    page.merged_into ||
    pageIsPublic(page)
  ) {
    return null;
  }
  const units = unitsOf(
    (await agreedExtracts(db, publication?.extractIds ?? [])).filter(
      (extract) => agreedDay(extract) === birthDateOf(page),
    ),
  );
  const elections = (
    await db.collection("edges").where("source", "==", pageId).get()
  ).docs
    .map((doc) => ({ id: doc.id, data: doc.data() as Edge }))
    .filter(
      (edge) => edge.data.type === "election" && edge.data.deleted !== true,
    );
  const regions = await publicNodes(
    db,
    units.map((unit) => regionOf(unit)),
  );
  const choice = chooseCandidacies(elections, units, regions);
  const edgeRevisions = await edgeRevisionsForMany(
    db,
    elections.map((edge) => edge.id),
  );
  const considered = consideredCandidacies(
    elections,
    "chosen" in choice ? choice.chosen : [],
    edgeRevisions,
  );
  const runs = namesakeRuns(pageId, considered, units, edgeRevisions);
  return runs && runs.map((edge) => edge.id);
}

/** What `takeNamesakePlaceRunsOff` takes off a page, or would: the runs, and
 * what the page's parties lose with them. `vouched` are runs there a person
 * stands behind, which stay. */
export type NamesakePlaceRuns = {
  runs: string[];
  vouched: string[];
  parties: FiledParties;
};

/**
 * Takes off a page this automation put up the namesake's runs it left there:
 * those in the places it took his clashing runs off in, in years with no
 * clash, which `namesakeRuns` takes too since the decision on 2026-12-09.
 * With them go the parties only they named, and the page names „Inne” where
 * it would then name none (`fileParties`). For the pages up before that
 * (scripts/migrate/take-namesake-place-runs-off.ts), which signs the writes
 * `by`. Nothing is written unless `commit`.
 *
 * The places are those of the runs on the record (`edges.removed`) still
 * taken off: one somebody put back is not known to be his. A run in the
 * place of the person's declarations stays, as does one a person stands
 * behind (`vouchedFor`). Null for a page that is not public, or marked as two
 * people, whose record took no run off, or whose declarations no longer have
 * its birth date.
 */
export async function takeNamesakePlaceRunsOff(
  db: Firestore,
  pageId: string,
  { by, commit }: { by: string; commit: boolean },
): Promise<NamesakePlaceRuns | null> {
  const publicationRef = db.collection(PUBLICATIONS).doc(pageId);
  const nodeRef = db.collection("nodes").doc(pageId);
  const [publicationSnapshot, pageSnapshot] = await db.getAll(
    publicationRef,
    nodeRef,
  );
  const publication = publicationSnapshot?.data() as
    StoredPublication | undefined;
  const page = pageSnapshot?.data();
  const taken = publication?.edges?.removed ?? [];
  if (
    page?.type !== "person" ||
    !pageIsPublic(page) ||
    page.merged_into ||
    page.needs_split ||
    taken.length === 0
  ) {
    return null;
  }
  const units = unitsOf(
    (await agreedExtracts(db, publication?.extractIds ?? [])).filter(
      (extract) => agreedDay(extract) === birthDateOf(page),
    ),
  );
  if (units.length === 0) return null;

  const edges = (
    await db.collection("edges").where("source", "==", pageId).get()
  ).docs.map((doc) => ({ id: doc.id, data: doc.data() as Edge }));
  const gone = edges.filter(
    ({ id, data }) => taken.includes(id) && data.deleted === true,
  );
  const elections = edges.filter(
    ({ data }) => data.type === "election" && data.deleted !== true,
  );
  const home = units.map(placeOf);
  const there = runsInPlaces(
    elections,
    candidacyOn(pageId),
    placesOf(gone),
  ).filter(({ data }) => {
    const teryt = regionTeryt(data.target) ?? "";
    return !home.some((place) => placesAgree(teryt, place));
  });
  const vouched = vouchedFor(
    await edgeRevisionsForMany(
      db,
      there.map(({ id }) => id),
    ),
  );
  const runs = there.filter((run) => !vouched(run));
  const found = {
    runs: runs.map(({ id }) => id),
    vouched: there.filter(vouched).map(({ id }) => id),
  };
  const none: FiledParties = { dropped: [], added: [] };
  if (runs.length === 0) return { ...found, parties: none };

  const jobs = edges.filter(
    ({ data }) => data.type === "employed" && data.deleted !== true,
  );
  const args: PartiesArgs = {
    shown: edges.map(({ data }) => data).filter(pageIsPublic),
    companies: await readNodes(
      db,
      jobs.map(({ data }) => data.target),
    ),
    candidacies: elections,
    namesakes: new Set(found.runs),
    approved: [],
  };
  if (!commit) {
    return { ...found, parties: partiesToFile(page, args)?.filed ?? none };
  }

  // The list first: once the runs are off, nothing says which parties only
  // they named, while a run a failure leaves is found again next time.
  const writer = { uid: by };
  const batch = db.batch();
  const parties = await fileParties(db, batch, nodeRef, args, writer);
  batch.update(publicationRef, {
    "edges.removed": unique([...taken, ...found.runs]),
    updatedAt: Timestamp.now(),
  });
  await batch.commit();
  await removeNamesakeRuns(db, runs, namesakeReason(units), writer);
  return { ...found, parties };
}

/** Why a namesake's run came off the page, as its removal records it: the
 * place the person's declarations say. */
function namesakeReason(units: readonly Unit[]): string {
  const places = unique(
    units.flatMap((unit) => (unit.unitName ? [unit.unitName] : [])),
  );
  const reason =
    "Imiennik. Oświadczenie majątkowe tej osoby jest z innego miejsca";
  return places.length > 0 ? `${reason}: ${places.join(", ")}.` : `${reason}.`;
}

/** Takes a namesake's runs off the page the way an admin's removal does
 * (/api/edges/delete): each kept with `deleted` and the reason, under an
 * approved revision and an audit row, in this automation's name or the
 * migration's (`by`). The people import leaves a removed run as it is when
 * it sends the run again. */
async function removeNamesakeRuns(
  db: Firestore,
  runs: readonly StoredEdge[],
  reason: string,
  by: { uid: string } = actor,
): Promise<void> {
  for (let i = 0; i < runs.length; i += EDGE_PUBLISH_CHUNK) {
    const batch = db.batch();
    for (const { id, data } of runs.slice(i, i + EDGE_PUBLISH_CHUNK)) {
      const edgeRef = db.collection("edges").doc(id);
      // As /api/edges/delete: withheld from `stored`, so that this revision
      // is the one that states them.
      const {
        deleted: _deleted,
        delete_reason: _reason,
        ...stored
      } = data as DocumentData;
      const { revisionRef } = createRevisionTransaction(
        db,
        batch,
        by,
        edgeRef,
        {
          ...withoutInternalFields(data as DocumentData),
          deleted: true,
          delete_reason: reason,
        },
        { automatic: true, approve: true, published: false, stored },
      );
      recordAudit(
        db,
        {
          action: "delete",
          collection: "edges",
          target_id: id,
          revision_id: revisionRef.id,
          user: by.uid,
          reason,
        },
        batch,
      );
    }
    await batch.commit();
  }
}

/** What `fileParties` changed on the page's list. */
export type FiledParties = { dropped: string[]; added: string[] };

/** What `fileParties` reads: what the page shows, the companies of its jobs,
 * its candidacies, which of them are the namesake's, and which go up with
 * it. */
type PartiesArgs = {
  shown: readonly Edge[];
  companies: ReadonlyMap<string, DocumentData>;
  candidacies: readonly StoredEdge[];
  namesakes: ReadonlySet<string>;
  approved: readonly StoredEdge[];
};

/** The parties a page names, where they change (rule in
 * shared/pageParties.ts): without those only the namesake's runs taken off it
 * name, with those the candidacies going up with it name, and „Inne” where it
 * would still name none while it shows a candidacy and a paid public post.
 * Null where the list stays: as it is, or a person set it, and it is
 * theirs. */
function partiesToFile(
  stored: DocumentData,
  args: PartiesArgs,
): { parties: string[]; filed: FiledParties } | null {
  if (stored.partiesSource === "manual") return null;
  const before = asArray(stored.parties as string[] | null);
  const kept =
    partiesAfterRemoval(
      { parties: before },
      args.candidacies,
      args.namesakes,
      false,
    ) ?? before;
  const parties =
    partiesAfterApproval(
      { parties: kept },
      args.approved.map(({ data }) => data),
      showsCandidacyAndPaidPost(args.shown, (id) => args.companies.get(id)),
    ) ?? kept;
  // As it was, too, where a lone „Inne” is dropped and named again.
  if (sameParties(before, parties)) return null;
  return {
    parties,
    filed: {
      dropped: before.filter((party) => !parties.includes(party)),
      added: parties.filter((party) => !before.includes(party)),
    },
  };
}

/** Files in `batch` the parties a page names (`partiesToFile`), in this
 * automation's name or the migration's (`by`). The page is read again, for
 * what the approval just before wrote on it. */
async function fileParties(
  db: Firestore,
  batch: WriteBatch,
  nodeRef: DocumentReference,
  args: PartiesArgs,
  by: { uid: string } = actor,
): Promise<FiledParties> {
  const stored = (await nodeRef.get()).data();
  const next = stored && partiesToFile(stored, args);
  if (!stored || !next) return { dropped: [], added: [] };
  createRevisionTransaction(
    db,
    batch,
    by,
    nodeRef,
    {
      ...withoutInternalFields(stored),
      ...withOwnParties(stored, next.parties),
    },
    { automatic: true, approve: true, stored },
  );
  return next.filed;
}

/** Puts the relations up, `EDGE_PUBLISH_CHUNK` a commit. The ids that went
 * up. */
async function publishRelations(
  db: Firestore,
  relations: readonly (StoredEdge & { kind: "candidacy" | "job" })[],
  revisions: Map<string, StoredRevision[]>,
): Promise<string[]> {
  const published: string[] = [];
  for (let i = 0; i < relations.length; i += EDGE_PUBLISH_CHUNK) {
    const batch = db.batch();
    const done: string[] = [];
    for (const relation of relations.slice(i, i + EDGE_PUBLISH_CHUNK)) {
      const stored = relation.data as unknown as Record<string, unknown>;
      const own = revisions.get(relation.id) ?? [];
      if (relation.kind === "candidacy") {
        publishEdgeInBatch(
          db,
          batch,
          db.collection("edges").doc(relation.id),
          stored,
          own,
          actor,
          false,
        );
        done.push(relation.id);
      } else if (
        await approveWaitingEdge(db, batch, relation.id, stored, actor, own)
      ) {
        done.push(relation.id);
      }
    }
    await batch.commit();
    published.push(...done);
  }
  return published;
}

// ---------------------------------------------------------------------------
// A publication a stale write undid
// ---------------------------------------------------------------------------

/**
 * Finds the pages this automation published in the last `REVERT_WINDOW_DAYS`
 * that are drafts again although nobody took them down, and puts them back up
 * - or, where something since holds them, takes their relations down with
 * them and records why.
 *
 * The people import reads a page outside a transaction and writes it back
 * whole with the visibility it read (server/api/ingest/person.post.ts). A page
 * this automation publishes while that request is in flight is a draft again
 * when it lands, with no revision approved and no line in the audit log, its
 * candidacy and jobs still live, and its record still saying `published`; the
 * trigger may even leave `stats.isApproved` set on the draft. Nothing else
 * would look at it again. `drainPublications` keeps out of every run the jobs
 * report, so this is for the one that slips through: a run that did not
 * report, a request already in flight when the run began.
 *
 * "Nobody took it down" is the audit log: the last publish or unpublish of the
 * page is this automation's publish. A person who hid it is on record, and
 * their page stays down. A removed or merged page is the merge's to tidy.
 *
 * Whatever the daily limit: the page went up under the limit of its day, or
 * at an admin's press, and a page put back is not another one. A page an
 * admin pressed for is put back as one: its record keeps the admin's name,
 * and the site does not call it its own. The check is `publishPage` itself, run
 * again in full, so a page that no longer passes it is not put back; it is
 * held, and every relation still live on it is taken down
 * (`cascadeUnpublishEdges`), since none may outlive its end.
 */
export async function restoreReverted(
  db: Firestore,
  now: Date,
): Promise<SweepResult["reverted"]> {
  const result: SweepResult["reverted"] = { restored: [], held: [] };
  if (inPeopleImportWindow(now)) return result;
  const since = Timestamp.fromDate(
    new Date(now.getTime() - REVERT_WINDOW_DAYS * 86_400_000),
  );
  const recent = await db
    .collection(PUBLICATIONS)
    .where("status", "==", "published")
    .where("publishedAt", ">=", since)
    .orderBy("publishedAt", "asc")
    .limit(SWEEP_BATCH)
    .get();
  if (recent.empty) return result;
  const pages = await db.getAll(
    ...recent.docs.map((doc) => db.collection("nodes").doc(doc.id)),
  );
  const reverted: string[] = [];
  for (const snapshot of pages) {
    const page = snapshot.data();
    if (!page || pageIsPublic(page) || page.deleted === true) continue;
    if (page.merged_into) continue;
    if (lastPublishedHere(await pageAudit(db, snapshot.id))) {
      reverted.push(snapshot.id);
    }
  }
  if (reverted.length === 0) return result;
  if (await peopleImportBusy(now)) return result;

  for (const pageId of reverted) {
    console.info(`[declarations] ${pageId} is a draft again; putting it back`);
    try {
      const outcome = await publishPage(db, pageId, now);
      const at = Timestamp.fromDate(now);
      const record = db.collection(PUBLICATIONS).doc(pageId);
      if (outcome.status === "published") {
        await record.update({ revertedAt: at });
        result.restored.push(pageId);
      } else if (outcome.status === "held") {
        await cascadeUnpublishEdges(db, pageId, actor);
        await record.update({
          status: "held",
          reason: outcome.reason,
          heldAt: at,
          revertedAt: at,
          updatedAt: at,
        });
        result.held.push({ personId: pageId, reason: outcome.reason });
      }
    } catch (error) {
      // The next sweep finds it again: the record still says `published`.
      console.error(`[declarations] putting ${pageId} back failed`, error);
    }
  }
  return result;
}

// ---------------------------------------------------------------------------
// After an answer, an upload, and on the job's schedule
// ---------------------------------------------------------------------------

/** The pages a comparison that wrote something reached: their people's
 * other crops have a new place in the readers' queue (`requeueCrops`). */
function pagesNewlyReached(matched: readonly MatchResult[]): string[] {
  return unique(
    matched
      .filter((match) => match.changed)
      .flatMap((match) => Object.keys(match.outcomes)),
  );
}

/** Compares the crops just settled with their pages, moves the other crops
 * of the people they reached to their new place in the readers' queue, then
 * takes up the publication queue once. What both the answer that settles a
 * crop and the upload of crops that come settled do. */
export async function matchAndDrain(
  db: Firestore,
  extractIds: readonly string[],
  now: Date,
  limit: number,
  options: { maxPages?: number } = {},
): Promise<{ matched: MatchResult[]; drain: DrainResult }> {
  const matched: MatchResult[] = [];
  try {
    for (const id of unique(extractIds)) {
      matched.push(await matchPages(db, id, now));
    }
  } finally {
    // Even when a comparison fails: those before it reached their people.
    await requeueQuietly(db, pagesNewlyReached(matched));
  }
  return { matched, drain: await drainPublications(db, now, limit, options) };
}

/**
 * What the job on predator calls after every upload: compares the settled
 * crops that have not been compared yet - an answer or an upload whose own
 * comparison failed, or a crop an upload named more pages for - and those
 * marked to be compared again (`pageRecheck`), which left a page without a
 * birth date or with another one, in case the nightly import or a reviewer
 * has changed that since. The other crops of the people a comparison reached
 * move to their new place in the readers' queue. Then it puts back what a
 * stale write took down (`restoreReverted`) and takes up the publication
 * queue.
 *
 * The ones compared again go least recently compared first: a crop compared
 * to no effect is stamped and goes to the back, so each sweep reaches others.
 *
 * Says which pages it compared, put back or took up (`touched`), for the
 * people count to move them.
 */
export async function sweepDeclarations(
  db: Firestore,
  now: Date,
  limit: number,
  options: { batch?: number } = {},
): Promise<SweepResult & { touched: string[] }> {
  const size = options.batch ?? SWEEP_BATCH;
  const extracts = db.collection(EXTRACTS);
  const [unmatched, recheck] = await Promise.all([
    extracts
      .where("status", "==", "agreed")
      .where("agreed.kind", "==", "date")
      .where("pageMatch", "==", null)
      .limit(size)
      .get(),
    extracts
      .where("status", "==", "agreed")
      .where("pageRecheck", "==", true)
      .orderBy("pageCheckedAt", "asc")
      .limit(size)
      .get(),
  ]);

  let changed = 0;
  const matched: MatchResult[] = [];
  try {
    for (const doc of unmatched.docs) {
      const match = await matchPages(db, doc.id, now);
      matched.push(match);
      if (match.changed) changed += 1;
    }
    for (const doc of recheck.docs) {
      const match = await matchPages(db, doc.id, now);
      matched.push(match);
      if (match.changed) {
        changed += 1;
      } else {
        await extracts
          .doc(doc.id)
          .update({ pageCheckedAt: Timestamp.fromDate(now) });
      }
    }
  } finally {
    // Even when a comparison fails: those before it reached their people.
    await requeueQuietly(db, pagesNewlyReached(matched));
  }

  const reverted = await restoreReverted(db, now);
  const drain = await drainPublications(db, now, limit);
  return {
    checked: unmatched.size + recheck.size,
    changed,
    reverted,
    drain,
    touched: pagesTouched({ matched, drain, reverted }),
  };
}

// ---------------------------------------------------------------------------

function millisOf(value: unknown): number {
  if (value && typeof (value as Timestamp).toMillis === "function") {
    return (value as Timestamp).toMillis();
  }
  if (value instanceof Date) return value.getTime();
  if (typeof value === "string") return Date.parse(value) || 0;
  return 0;
}

function unique<T>(values: readonly T[]): T[] {
  return [...new Set(values)];
}

function asStrings(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((v): v is string => typeof v === "string" && v.length > 0)
    : [];
}
