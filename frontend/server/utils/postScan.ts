import { logger } from "firebase-functions/logger";

/** The most published posts one computation reads. They are read newest start
 * first, so past this the oldest would be missing from the home chart and the
 * anniversaries: 19,959 were published on 2026-12-23. */
export const MAX_POSTS_SCANNED = 60_000;

/** Whether a scan has to stop here, said in the log when it does. */
export function postScanIsCut(name: string, scanned: number): boolean {
  if (scanned < MAX_POSTS_SCANNED) return false;
  logger.warn(`[postScan] ${name} stopped before the oldest posts`, {
    scanned,
  });
  return true;
}
