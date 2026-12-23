import { z } from "zod";
import { defineEventHandler, getValidatedQuery, setResponseHeader } from "h3";
import { requireAdmin } from "~~/server/utils/auth";
import {
  unansweredDecisions,
  waitingCounts,
  waitingPeople,
  type WaitingCounts,
  type WaitingPerson,
} from "~~/server/utils/waitingWork";

const queryValidator = z.object({
  /** Who waits and since when, not only how much. /admin alone asks for it:
   * it costs a read per waiting item, where the counts cost one each. */
  people: z.enum(["true", "false"]).default("false"),
});

export type AdminWaiting = WaitingCounts & {
  /** Decisions nobody has answered on /admin/zadania, the owner's own list:
   * null for any other admin, and when they could not be counted. */
  decisions: number | null;
  /** Whose proposals and reports they are, longest wait first, when asked
   * for. */
  people?: WaitingPerson[];
};

/** What waits for an admin's answer: the number on „Admin” in the bar, up to a
 * minute old, and „Czekają na odpowiedź” on /admin. Whose work it leaves out
 * is in `waitingWork.ts`. */
export default defineEventHandler(async (event): Promise<AdminWaiting> => {
  const caller = await requireAdmin(event);
  const query = await getValidatedQuery(event, (q) => queryValidator.parse(q));
  // Uids, so never kept by anything between the server and the admin.
  setResponseHeader(event, "Cache-Control", "private, no-store");

  const [waiting, decisions] = await Promise.all([
    query.people === "true"
      ? waitingPeople(caller).then(withSums)
      : waitingCounts(caller),
    caller.owner === true
      ? unansweredDecisions().catch((err) => {
          console.error("Could not count the unanswered decisions", err);
          return null;
        })
      : null,
  ]);
  return { ...waiting, decisions };
});

/** Summed from the rows, so the bar and the list below it say the same. */
function withSums(people: WaitingPerson[]) {
  const sum = (kind: keyof WaitingCounts) =>
    people.reduce((all, person) => all + person[kind], 0);
  return { people, proposals: sum("proposals"), reports: sum("reports") };
}
