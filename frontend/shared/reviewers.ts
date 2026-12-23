/** Accounts whose reports the owner wants worked before the rest. They are
 * admins in data/pipelines/src/set_auth_claims.py. /admin marks them on
 * „Czekają na odpowiedź”, and the agents' feedback tools
 * (scripts/mcp/feedback.ts) label their reports `trusted`. */
export const TRUSTED_REVIEWERS: ReadonlySet<string> = new Set([
  "REdyYP4uvMSgCEjdSoiEHqy360G3",
]);
