/** The Slack forward of a stored report, run after `/api/feedback/create`
 * has committed it: what the `onFeedbackCreated` Cloud Function did on
 * Firestore. The reporter never waits on Slack and never sees it fail; a
 * failure is logged and left on the report (`slack.state = "failed"`) for
 * `/admin/opinie`. */
import { logger } from "firebase-functions/logger";
import { buildFeedbackBlocks, buildFeedbackFallback } from "~~/shared/slack";
import type { Feedback } from "~~/shared/model";
import {
  claimFeedbackForSlackPg,
  settleFeedbackSlackPg,
} from "~~/server/db/feedback";

const BASE_URL = "https://koryta.pl";

/** Tries per report, for answers worth another go (429, 5xx, no answer). */
const ATTEMPTS = 3;

/** The account whose own reports stay out of the channel, as in the Cloud
 * Function. */
const SKIPPED_UID_PREFIX = "of0BKlwq";

export type SlackConfig = { token: string; channel: string };

/** SLACK_BOT_TOKEN and SLACK_FEEDBACK_CHANNEL, the Cloud Function's
 * settings; null where either is unset, which keeps local and preview
 * deployments quiet. */
export function slackConfig(): SlackConfig | null {
  const token = process.env.SLACK_BOT_TOKEN ?? "";
  const channel = process.env.SLACK_FEEDBACK_CHANNEL ?? "";
  return token && channel ? { token, channel } : null;
}

type PostResult =
  | { ok: true; ts: string; channel?: string }
  | { ok: false; error: string; retry: boolean };

async function post(
  config: SlackConfig,
  feedback: Feedback,
  fetcher: typeof fetch,
): Promise<PostResult> {
  let res: Response;
  try {
    res = await fetcher("https://slack.com/api/chat.postMessage", {
      method: "POST",
      headers: {
        authorization: `Bearer ${config.token}`,
        "content-type": "application/json; charset=utf-8",
      },
      body: JSON.stringify({
        channel: config.channel,
        text: buildFeedbackFallback(feedback),
        blocks: buildFeedbackBlocks(feedback, { baseUrl: BASE_URL }),
        unfurl_links: false,
        unfurl_media: false,
      }),
      signal: AbortSignal.timeout(10_000),
    });
  } catch (error) {
    return { ok: false, error: `network: ${String(error)}`, retry: true };
  }
  if (res.status === 429 || res.status >= 500) {
    return { ok: false, error: `http_${res.status}`, retry: true };
  }
  const body = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    ts?: string;
    channel?: string;
    error?: string;
  };
  if (body.ok && body.ts)
    return { ok: true, ts: body.ts, channel: body.channel };
  // An error Slack names is an answer, not a blip: retried only when it
  // came without one.
  return body.error
    ? { ok: false, error: body.error, retry: false }
    : { ok: false, error: `http_${res.status}`, retry: true };
}

/** Claims report `id` and posts it to the channel. Never throws. */
export async function forwardFeedbackToSlack(
  id: string,
  options: {
    config?: SlackConfig | null;
    fetcher?: typeof fetch;
    backoffMs?: number;
  } = {},
): Promise<void> {
  const config = options.config === undefined ? slackConfig() : options.config;
  if (!config) return;
  const fetcher = options.fetcher ?? fetch;
  const backoffMs = options.backoffMs ?? 2_000;
  try {
    const feedback = await claimFeedbackForSlackPg(id);
    if (!feedback) return;
    if (feedback.userUid?.startsWith(SKIPPED_UID_PREFIX)) {
      await settleFeedbackSlackPg(id, {
        state: "failed",
        attempts: 0,
        error: "skipped_account",
      });
      return;
    }
    let result: PostResult = { ok: false, error: "unsent", retry: true };
    let attempts = 0;
    while (attempts < ATTEMPTS) {
      attempts += 1;
      result = await post(config, feedback, fetcher);
      if (result.ok || !result.retry) break;
      if (attempts < ATTEMPTS) {
        await new Promise((r) => setTimeout(r, backoffMs * attempts));
      }
    }
    if (result.ok) {
      await settleFeedbackSlackPg(id, {
        state: "sent",
        attempts,
        ts: result.ts,
        channel: result.channel ?? config.channel,
      });
      return;
    }
    logger.error(`Slack forward of feedback ${id} failed (${result.error})`);
    await settleFeedbackSlackPg(id, {
      state: "failed",
      attempts,
      error: result.error.slice(0, 200),
    });
  } catch (error) {
    logger.error(`Slack forward of feedback ${id} failed`, error);
  }
}
