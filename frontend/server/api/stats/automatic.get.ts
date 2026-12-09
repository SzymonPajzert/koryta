import { getFirestore } from "firebase-admin/firestore";
import {
  ensureDailyRollups,
  latestSettledDays,
} from "~~/server/utils/activityRollup";

export type AutomaticStats = {
  /** People the declarations' automation published on its own from `since`
   * to `until`. */
  automatic: number;
  /** The days summed, `YYYY-MM-DD` in UTC, both included. */
  since: string;
  until: string;
};

/** How many days the figure sums. */
const DAYS = 30;

/** The people the declarations' automation published on its own in the last
 * 30 settled days: the figure the ask on a person's page leads with.
 *
 * The same answer for every caller, so each instance and the CDN keep it for
 * an hour, which /api/stats/activity cannot do: its answer to a signed-in
 * caller names their own rank. Summed from the stored daily rollups alone, 30
 * document reads, never the live scan of the day still running.
 */
export default defineCachedEventHandler(
  async (): Promise<AutomaticStats> => {
    const days = latestSettledDays(DAYS, new Date());
    const rollups = await ensureDailyRollups(getFirestore("koryta-pl"), days);
    return {
      automatic: rollups.reduce((sum, day) => sum + day.automatic, 0),
      since: days[0]!,
      until: days[days.length - 1]!,
    };
  },
  {
    name: "stats-automatic",
    maxAge: 60 * 60,
    swr: true,
    // One entry whatever the url carries: a query string is not a new count.
    getKey: () => "automatic",
  },
);
