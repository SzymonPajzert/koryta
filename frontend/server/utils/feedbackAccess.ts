import type { DecodedIdToken } from "firebase-admin/auth";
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
