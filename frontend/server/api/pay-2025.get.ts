import {
  publicPayPeople,
  summarisePay,
  type PaySummary,
} from "~~/shared/coalitionPay";
import { PAY_COMPANIES, PAY_PEOPLE } from "~~/shared/coalitionPay2025";

/**
 * The home page's 2025 pay tab, summed on the server: the rows stay out of
 * the page's JavaScript, and only the published people reach the browser
 * (`publicPayPeople`). The same for every reader, so cached like the page
 * around it.
 */
const SUMMARY: PaySummary = summarisePay(
  publicPayPeople(PAY_PEOPLE),
  PAY_COMPANIES,
);

export default defineEventHandler((event): PaySummary => {
  setResponseHeader(
    event,
    "Cache-Control",
    "public, max-age=600, s-maxage=3600",
  );
  return SUMMARY;
});
