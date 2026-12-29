import type { DecodedIdToken } from "firebase-admin/auth";
import { isEstablishedAdmin } from "~~/server/utils/contributors";

/** Whether this administrator's own change goes live by their own hand.
 *
 * One on trial proposes, like everybody else, and another administrator
 * approves (decision on 2026-12-29). Read from the account and not from the
 * token, for the reason `isEstablishedAdmin` gives. */
export async function mayApproveOwnChange(
  user: DecodedIdToken,
): Promise<boolean> {
  return user.admin === true && (await isEstablishedAdmin(user.uid));
}

/** Refuses an administrator on trial a change that readers would see at once
 * and that cannot be filed for somebody else to approve. */
export async function refuseOnTrial(
  user: DecodedIdToken,
  message: string,
): Promise<void> {
  if (await mayApproveOwnChange(user)) return;
  throw createError({ statusCode: 403, message });
}

/** Refuses an administrator on trial a change they proposed themselves.
 *
 * `authors` are the revisions' `update_user`s. Somebody else's proposals are
 * what a trial is for, so those pass. */
export async function refuseOwnOnTrial(
  user: DecodedIdToken,
  authors: (string | undefined)[],
): Promise<void> {
  if (!authors.includes(user.uid)) return;
  await refuseOnTrial(
    user,
    "W okresie próbnym Twoją zmianę zatwierdza inny administrator.",
  );
}
