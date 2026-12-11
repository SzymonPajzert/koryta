/**
 * The deadline on a request from a person the site describes (/rodo).
 *
 * Art. 12 ust. 3 RODO gives one month from receipt. A month in EU law ends on
 * the same date in the next month, or on that month's last day when it has no
 * such date (art. 3 ust. 2 lit. c of Regulation 1182/71): 31 January gives
 * 28 or 29 February, never 3 March. That can be fewer than 30 days, so the
 * deadline is counted by the calendar rather than as a number of days.
 */
import { isoDay, warsawDate } from "./dates";
import type { GdprRequestType } from "./model";

export const GDPR_REQUEST_TYPES: readonly GdprRequestType[] = [
  "correction",
  "objection",
  "erasure",
  "access",
];

/** Days left at which an open request is drawn as pressing. */
export const GDPR_DUE_SOON_DAYS = 7;

/** The last day to answer a request received at `receivedAt`, `YYYY-MM-DD`.
 * The day is Warsaw's: a request sent at 00:30 on the 1st is the 1st's. */
export function gdprDueDate(receivedAt: Date): string {
  const day = isoDay(warsawDate(receivedAt))!;
  const nextMonth = day.m === 12 ? 1 : day.m + 1;
  const year = day.m === 12 ? day.y + 1 : day.y;
  // Day 0 of the month after is the last day of `nextMonth`.
  const lastDay = new Date(Date.UTC(year, nextMonth, 0)).getUTCDate();
  const d = Math.min(day.d, lastDay);
  return `${year}-${String(nextMonth).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

/** Whole days from today in Warsaw to `dueAt`: 0 on the last day, negative
 * once it has passed. */
export function gdprDaysLeft(dueAt: string, now: Date = new Date()): number {
  const due = isoDay(dueAt);
  const today = isoDay(warsawDate(now));
  if (!due || !today) return 0;
  const ms =
    Date.UTC(due.y, due.m - 1, due.d) - Date.UTC(today.y, today.m - 1, today.d);
  return Math.round(ms / 86_400_000);
}
