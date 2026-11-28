/** What a reader concluded about one QA entry. Apart from shared/qa.ts because
 * the Functions build reaches it through a symlink, and qa.ts's import of
 * every entry would not resolve from there. */
export type QaCheckStatus = "ok" | "issue";

/** How a verdict reads in prose - on a card in Slack, in the admin queue, and
 * under "Co napisali inni". */
export const qaStatusLabels: Record<QaCheckStatus, string> = {
  ok: "Działa",
  issue: "Coś nie działa",
};
