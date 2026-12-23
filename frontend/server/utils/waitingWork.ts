import type { DecodedIdToken } from "firebase-admin/auth";
import { Filter, getFirestore } from "firebase-admin/firestore";
import type { Firestore } from "firebase-admin/firestore";
import { OPEN_CAP, OPEN_STATUSES } from "~~/shared/feedbackQueue";
import type { Feedback } from "~~/shared/model";
import { TRUSTED_REVIEWERS } from "~~/shared/reviewers";
import { normalizeUpdateTime } from "~~/shared/revisions";
import { TASKS_COLLECTION } from "~~/shared/tasks";
import { listOwners } from "~~/server/utils/contributors";
import {
  canReadFeedback,
  unreadableFeedback,
} from "~~/server/utils/feedbackAccess";
import { opsDb } from "~~/server/utils/opsTasks";

/** What others sent and no admin has answered yet: proposals filed by hand and
 * still pending, and open reports. An admin's own are never among them, and
 * the owner's are in nobody's (decision on 2026-12-23).
 *
 * Asked in two ways, because of what they cost. The number on „Admin” is asked
 * for on the way into every page, so `countWaiting` counts: a read per query
 * for every thousand that wait. Who waits, and since when, takes a read per
 * item - some 300 in December 2026 - so only /admin asks for it. */

/** Somebody whose work waits. `uid` is null for the reports sent without
 * signing in, which wait together as one row. */
export type WaitingPerson = {
  uid: string | null;
  proposals: number;
  reports: number;
  /** When the oldest of them came in, which is what the list is sorted by. */
  since: string;
  trusted: boolean;
};

export type WaitingCounts = { proposals: number; reports: number };

/** One waiting proposal or report: who sent it and when. */
export type WaitingItem = { uid: string | null; at: string | null };

/** The pending proposals of everybody but `leftOut`: what „Bez moich” asks of
 * the review queue, so its index serves this too. Those written before
 * `update_user` was are left out with them - they name nobody to answer. */
const proposalsOfOthers = (db: Firestore, leftOut: string[]) =>
  db
    .collection("revisions")
    .where("update_automatic", "==", false)
    .where("status", "==", "pending")
    .where("update_user", "not-in", leftOut)
    .orderBy("update_time", "desc");

const openReports = (db: Firestore) =>
  db.collection("feedback").where("adminStatus", "in", [...OPEN_STATUSES]);

export async function countWaiting(
  db: Firestore,
  caller: DecodedIdToken,
  leftOut: string[],
): Promise<WaitingCounts> {
  const theirs = Filter.where("userUid", "in", leftOut);
  const unreadable = unreadableFeedback(caller);
  // Taken off the count of all, since `not-in` would drop the reports sent
  // without signing in as well: they have no writer to compare.
  const [proposals, open, notShown] = await Promise.all([
    proposalsOfOthers(db, leftOut).count().get(),
    openReports(db).count().get(),
    openReports(db)
      .where(unreadable ? Filter.or(theirs, unreadable) : theirs)
      .count()
      .get(),
  ]);
  return {
    proposals: proposals.data().count,
    reports: open.data().count - notShown.data().count,
  };
}

/** Everybody `countWaiting` counts the work of, longest wait first. */
export async function readWaitingPeople(
  db: Firestore,
  caller: DecodedIdToken,
  leftOut: string[],
): Promise<WaitingPerson[]> {
  const [proposals, reports] = await Promise.all([
    proposalsOfOthers(db, leftOut).select("update_user", "update_time").get(),
    // Capped as /api/feedback/list caps them: past it something other than
    // the team is writing.
    openReports(db)
      .select("userUid", "createdAt", "kind")
      .limit(OPEN_CAP)
      .get(),
  ]);
  return tallyWaiting(
    proposals.docs.map((doc) => ({
      uid: doc.get("update_user"),
      at: isoOf(doc.get("update_time")),
    })),
    reports.docs.flatMap((doc): WaitingItem[] => {
      const report = doc.data() as Pick<
        Feedback,
        "userUid" | "createdAt" | "kind"
      >;
      const uid = report.userUid ?? null;
      if (uid && leftOut.includes(uid)) return [];
      if (!canReadFeedback(caller, report)) return [];
      return [{ uid, at: isoOf(report.createdAt) }];
    }),
  );
}

/** The people behind the waiting items, longest wait first; on a tie, the one
 * with more waiting goes first. */
export function tallyWaiting(
  proposals: readonly WaitingItem[],
  reports: readonly WaitingItem[],
): WaitingPerson[] {
  const people = new Map<string | null, WaitingPerson>();
  const add = ({ uid, at }: WaitingItem, kind: "proposals" | "reports") => {
    let person = people.get(uid);
    if (!person) {
      const trusted = uid !== null && TRUSTED_REVIEWERS.has(uid);
      person = { uid, proposals: 0, reports: 0, since: "", trusted };
      people.set(uid, person);
    }
    person[kind] += 1;
    if (at && (!person.since || at < person.since)) person.since = at;
  };
  for (const item of proposals) add(item, "proposals");
  for (const item of reports) add(item, "reports");

  // A row with no date at all goes last: it waits, but nobody knows since when.
  return [...people.values()].sort(
    (a, b) =>
      Number(!a.since) - Number(!b.since) ||
      a.since.localeCompare(b.since) ||
      b.proposals + b.reports - (a.proposals + a.reports),
  );
}

/** A time as one ISO form, so that the strings sort as the instants do. */
function isoOf(value: unknown): string | null {
  const text = normalizeUpdateTime(value);
  if (!text) return null;
  const at = Date.parse(text);
  return Number.isNaN(at) ? null : new Date(at).toISOString();
}

/** Decisions on the owner's task list that nobody has answered: the open ones,
 * and those in progress with no answer picked. Picking one is what puts it in
 * progress (shared/tasks.ts), so there are few of those to read. */
export async function countUnansweredDecisions(
  ops: Firestore,
): Promise<number> {
  const decisions = ops
    .collection(TASKS_COLLECTION)
    .where("kind", "==", "decision");
  const [open, doing] = await Promise.all([
    decisions.where("status", "==", "open").count().get(),
    decisions.where("status", "==", "doing").select("picked").get(),
  ]);
  return (
    open.data().count + doing.docs.filter((doc) => !doc.get("picked")).length
  );
}

/** Whose work `caller`'s answer leaves out. */
async function leftOutFor(caller: DecodedIdToken): Promise<string[]> {
  const owners = caller.owner === true ? [] : await ownerAccounts();
  return [...new Set([caller.uid, ...owners])];
}

/** Kept for an hour: finding the owner walks the account list, and whose it is
 * hardly ever changes. */
const ownerAccounts = defineCachedFunction(listOwners, {
  name: "owner-accounts",
  maxAge: 3600,
  swr: false,
  getKey: () => "all",
});

/** Kept for a minute, so going from page to page costs no reads, and for each
 * admin apart, since each leaves out somebody else. Not `swr`, which would
 * greet the first admin of the morning with last night's. */
export const waitingCounts = defineCachedFunction(
  async (caller: DecodedIdToken): Promise<WaitingCounts> =>
    countWaiting(getFirestore("koryta-pl"), caller, await leftOutFor(caller)),
  {
    name: "admin-waiting-counts",
    maxAge: 60,
    swr: false,
    getKey: (caller: DecodedIdToken) =>
      `${caller.owner === true ? "owner" : "admin"}-${caller.uid}`,
  },
);

/** Never kept: whoever was just answered has to be gone from the list. */
export async function waitingPeople(
  caller: DecodedIdToken,
): Promise<WaitingPerson[]> {
  const leftOut = await leftOutFor(caller);
  return readWaitingPeople(getFirestore("koryta-pl"), caller, leftOut);
}

export const unansweredDecisions = defineCachedFunction(
  (): Promise<number> => countUnansweredDecisions(opsDb()),
  {
    name: "admin-unanswered-decisions",
    maxAge: 60,
    swr: false,
    getKey: () => "all",
  },
);
