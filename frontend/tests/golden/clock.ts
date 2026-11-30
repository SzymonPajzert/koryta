/** The instant the golden fixtures were recorded at (the evening of
 * 2026-11-26: the tenures in them were counted after 18:00 UTC), and the one every
 * replay runs at: the server, Postgres and the seed all run under a clock
 * that starts here (libfaketime, scripts/golden/frozen-clock.sh), so the
 * answers that depend on today's date - activity windows, tenure, service
 * milestones, which ids fall inside "the last 40 days" - are the recorded
 * ones on any day the test runs. Changing it means recording every fixture
 * again. */
export const GOLDEN_NOW = "2026-11-26T20:00:00.000Z";

/** How far the server's clock may be past GOLDEN_NOW when a run starts: the
 * seed and the run itself. Short of midnight in Warsaw (23:00 UTC): a day
 * boundary is what moves the windows. */
export const GOLDEN_CLOCK_SLACK_MS = 2 * 3_600_000;

/** Whether `serverNow` (the server's `Date` header) is GOLDEN_NOW's clock. */
export function clockIsFrozen(serverNow: number): boolean {
  const at = Date.parse(GOLDEN_NOW);
  return serverNow >= at - 60_000 && serverNow <= at + GOLDEN_CLOCK_SLACK_MS;
}
