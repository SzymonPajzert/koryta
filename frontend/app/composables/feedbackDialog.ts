import type { FeedbackKind } from "~~/shared/model";

/** Whether the „Zgłoś” dialog is open.
 *
 * Shared state rather than a `ref` inside the launcher, so the card on `/pomoc`
 * opens the dialog that is already mounted instead of mounting a second copy
 * of it. `feedback/Launcher.vue`
 * hangs off `layouts/default.vue`, which the `gray` layout wraps, so it exists
 * on every route.
 *
 * `useState` and not `ref`, because a module-level ref on the server is shared
 * between requests: one reader opening the dialog would open it for whoever
 * rendered next.
 */
export const useFeedbackDialog = () =>
  useState<boolean>("feedback-dialog", () => false);

/** The kind the dialog opens on, which each way in names before it opens it:
 * the button a missing person, the card on /pomoc something that is wrong. */
export const useFeedbackDialogKind = () =>
  useState<FeedbackKind>("feedback-dialog-kind", () => "person");
