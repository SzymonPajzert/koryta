import type { DecodedIdToken } from "firebase-admin/auth";
import { Filter } from "firebase-admin/firestore";
import type { Feedback } from "~~/shared/model";

/** Whether this admin may read the report.
 *
 * A request from /rodo names the person it is about, carries their address
 * and often why they ask, so only the owner reads it. Every other admin,
 * trial ones included, sees the rest of the feedback as before.
 */
export const canReadFeedback = (
  user: DecodedIdToken,
  report: Pick<Feedback, "kind">,
): boolean => report.kind !== "gdpr" || user.owner === true;

/** The same rule for a count, which reads no report to ask it of: a filter for
 * the reports this admin may not read, or null when they may read them all. */
export const unreadableFeedback = (user: DecodedIdToken): Filter | null =>
  user.owner === true ? null : Filter.where("kind", "==", "gdpr");
