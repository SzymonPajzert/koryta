/** The QA changelog: every user visible change, with what to do to convince
 * yourself it works.
 *
 * Adding a feature means adding an entry (`npm run qa:new -- <id>`), in the
 * same commit. The list is
 * plain TypeScript rather than data in firestore because it describes the code
 * as it is deployed - an entry is only meaningful next to the build that
 * contains the change, and it should be reviewed with it.
 *
 * What people did with an entry - checked it, found it broken - lives in the
 * `qaChecks` firestore collection instead, because that is per reader and
 * arrives long after the deploy. `id` is what joins the two, so ids are never
 * reused or renamed: doing so would silently move somebody's verdict onto a
 * different feature.
 *
 * An entry can also say which reports from /admin/opinie the change answers
 * (`fixes`), and those reports then show the entry and what its checkers
 * found - see `shared/feedbackFixes.ts`.
 */

import * as entries from "./qa/items";
import { QA_ORDER_BEFORE_SPLIT } from "./qa/orderBeforeSplit";
import type { QaCheckStatus } from "./qaStatus";

export type { QaCheckStatus } from "./qaStatus";
export { qaStatusLabels } from "./qaStatus";

/** Where in the site a change is visible, which decides who can check it. */
export type QaArea = "public" | "contributor" | "admin";

export type QaItem = {
  /** Stable, kebab-case, unique and never reused - it keys the stored checks.
   * Underscore free, so `${id}_${uid}` splits unambiguously. */
  id: string;
  /** What changed, in the language of somebody using the site. */
  title: string;
  /** Why it changed, or what it is for. One or two sentences. */
  description: string;
  /** What to click, in order, to see it. Each step stands on its own. */
  steps: string[];
  /** Where to start, if the change lives on one page. */
  link?: string;
  area: QaArea;
  /** Reports this change is meant to fix, as `feedback` document ids - the
   * part after `#fb-` in Slack's "Otwórz w panelu" link, or in the link on a
   * card's date on /admin/opinie. A claim made in the commit that makes the
   * fix: the report then shows this entry and what people found checking it,
   * and an admin closes the report once they say it works. Several entries
   * may name one report (a fix, then a fix of the fix). */
  fixes?: string[];
};

export const qaAreaConfig: Record<QaArea, { title: string; color: string }> = {
  public: { title: "Strona publiczna", color: "primary" },
  contributor: { title: "Dla zalogowanych", color: "info" },
  admin: { title: "Panel admina", color: "warning" },
};

const BEFORE_SPLIT = new Map(
  QA_ORDER_BEFORE_SPLIT.map((id, index) => [id, index]),
);

/** Every entry, each its own file in `shared/qa/items/`, and none says where it
 * goes: the ones added since the single array was split come first, by id,
 * then the array's own in its order. Newest first is when a change went live,
 * which only the server knows (`server/utils/qaReleases.ts`); /qa and
 * /aktywnosc both order by that, decision on 2026-11-28. An entry carries no
 * date: one typed by hand said when the entry was written, not when the change
 * reached anybody.
 *
 * The files are listed in `shared/qa/items.ts` (`npm run qa:index`) rather
 * than found with `import.meta.glob`, because this module also runs where Vite
 * does not: in Nitro, under tsx (`scripts/mcp`) and in Playwright specs. */
export const QA_ITEMS: QaItem[] = Object.values(entries).sort(
  (a, b) =>
    (BEFORE_SPLIT.get(a.id) ?? -1) - (BEFORE_SPLIT.get(b.id) ?? -1) ||
    (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
);

/** `items` in the order of `ids`, the server's newest first; an entry the
 * server did not list keeps its place, ahead of the rest. */
export function orderByRelease<T extends Pick<QaItem, "id">>(
  items: readonly T[],
  ids: readonly string[],
): T[] {
  const rank = new Map(ids.map((id, index) => [id, index]));
  return [...items].sort(
    (a, b) => (rank.get(a.id) ?? -1) - (rank.get(b.id) ?? -1),
  );
}

/** One reader's verdict on one changelog entry.
 *
 * Stored in `qaChecks` under the id `${itemId}_${userUid}`, so a person has at
 * most one verdict per entry and the firestore rule can check ownership from
 * the document id alone - the same shape `votes` uses.
 */
export type QaCheck = {
  itemId: string;
  userUid: string;
  status: QaCheckStatus;
  /** What was wrong, or anything worth saying about a change that works. */
  feedback?: string;
  createdAt?: string;
  updatedAt?: string;
};

export function qaCheckId(itemId: string, userUid: string): string {
  return `${itemId}_${userUid}`;
}

/** Where an entry stands for one person.
 *
 * Verification is per reader, not per entry: an entry somebody else has been
 * through is still unchecked for everybody who has not looked at it, because
 * what QA is worth is a second pair of eyes. A verdict says only what its
 * author found; it never settles the entry for anyone else.
 */
export type QaItemState = "unchecked" | "ok" | "issue";

export function qaItemState(
  itemId: string,
  checks: readonly QaCheck[],
  userUid: string | undefined,
): QaItemState {
  if (!userUid) return "unchecked";
  const mine = checks.find(
    (check) => check.itemId === itemId && check.userUid === userUid,
  );
  return mine?.status ?? "unchecked";
}

export const qaStateConfig: Record<
  QaItemState,
  { title: string; color: string }
> = {
  unchecked: { title: "Do sprawdzenia", color: "grey" },
  ok: { title: "Sprawdzone", color: "success" },
  issue: { title: "Zgłoszony problem", color: "error" },
};

/** How many entries are in each state for this reader, for the badge on the
 * toolbar. */
export function qaStateCounts(
  items: readonly QaItem[],
  checks: readonly QaCheck[],
  userUid: string | undefined,
): Record<QaItemState, number> {
  const counts: Record<QaItemState, number> = {
    unchecked: 0,
    ok: 0,
    issue: 0,
  };
  for (const item of items) counts[qaItemState(item.id, checks, userUid)] += 1;
  return counts;
}

/** The entries nobody has given a verdict on, `items` being in the order they
 * are listed in. */
export function qaUnratedItems<T extends Pick<QaItem, "id">>(
  items: readonly T[],
  checks: readonly QaCheck[],
): T[] {
  const rated = new Set(checks.map((check) => check.itemId));
  return items.filter((item) => !rated.has(item.id));
}

/** Whether anybody other than `userUid` reported a problem with an entry.
 *
 * Someone else's report does not decide this reader's verdict, but it is worth
 * knowing before they start: it says what to look for. */
export function qaReportedByOthers(
  itemId: string,
  checks: readonly QaCheck[],
  userUid: string | undefined,
): boolean {
  return checks.some(
    (check) =>
      check.itemId === itemId &&
      check.status === "issue" &&
      check.userUid !== userUid,
  );
}

/** Whether a verdict is worth putting in front of the team, and not just
 * recording as this reader's own tick.
 *
 * Everything somebody writes on /qa goes through the same intake as the "Zgłoś"
 * button - the same endpoint, the same Slack channel, the same queue - so what
 * decides is whether there is anything to tell. A plain "działa" with nothing
 * written is a checkbox, and re-saving the same verdict with the same words is
 * not news either: both would arrive as noise in a channel whose value is that
 * everything in it deserves reading.
 */
export function qaVerdictIsReportable(
  status: QaCheckStatus,
  note: string,
  previous: QaCheck | null,
): boolean {
  const text = note.trim();
  if (status === "ok" && !text) return false;
  if (
    previous?.status === status &&
    (previous.feedback ?? "").trim() === text
  ) {
    return false;
  }
  return true;
}

/** What the report says.
 *
 * The entry and the verdict travel in `FeedbackContext.qa`, so this is the
 * checker's own words - and a stand-in when a problem was reported without
 * any, because a report with an empty body is rejected by the API and losing
 * it would be worse than forwarding a bare "something is wrong here". An "ok"
 * never reaches this without a note; `qaVerdictIsReportable` stops it first.
 */
export function qaFeedbackMessage(note: string): string {
  return note.trim() || "Zgłoszono problem bez opisu.";
}

/** The report kind a verdict files as.
 *
 * A problem is a bug; a change that works but drew a comment is somebody
 * saying how it could be better, which is what `idea` already means. Nothing
 * about the QA origin is lost either way - `context.qa` carries it.
 */
export function qaFeedbackKind(status: QaCheckStatus): "bug" | "idea" {
  return status === "issue" ? "bug" : "idea";
}
