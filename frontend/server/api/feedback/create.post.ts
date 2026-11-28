import { z } from "zod";
import { defineEventHandler, readValidatedBody } from "h3";
import { getOptionalUser } from "~~/server/utils/auth";
import type { Feedback } from "~~/shared/model";
import { addFeedbackPg, slackForwardAllowedPg } from "~~/server/db/feedback";
import { forwardFeedbackToSlack } from "~~/server/utils/feedbackSlack";

const bodyValidator = z.object({
  kind: z.enum(["bug", "idea", "data", "other"]),
  message: z.string().trim().min(1).max(4000),
  // Only ever shown to us, and only if the reporter chose to leave it.
  contact: z.string().trim().max(200).optional(),
  // Hidden in the form, so only a bot filling every input reaches this.
  website: z.string().max(200).optional(),
  context: z.object({
    // Must be a site-relative path. The admin panel turns this into a link,
    // so anything else is a way for an anonymous reporter to hand an admin a
    // `javascript:` URL or a convincing phishing destination. A single leading
    // slash, never two, which would make it protocol-relative.
    route: z
      .string()
      .max(500)
      .regex(/^\/(?!\/)/, "Ścieżka musi być względna."),
    nodeId: z.string().max(200).optional(),
    pageTitle: z.string().max(300).optional(),
    viewport: z
      .object({
        width: z.number().int().positive().max(20000),
        height: z.number().int().positive().max(20000),
      })
      .optional(),
    // Present when the report was written on /qa. The title is taken as the
    // client sends it rather than looked up in the changelog: it is what the
    // reporter actually had in front of them, and an entry edited or dropped
    // since should not turn their report into a dangling id.
    qa: z
      .object({
        itemId: z.string().trim().min(1).max(200),
        title: z.string().trim().min(1).max(300),
        status: z.enum(["ok", "issue"]),
      })
      .optional(),
  }),
});

/** Accept a piece of user feedback.
 *
 * Deliberately open to signed-out visitors: the whole point is to lower the
 * bar for telling us something is wrong. */
export default defineEventHandler(async (event) => {
  const body = await readValidatedBody(event, (b) => bodyValidator.parse(b));
  const user = await getOptionalUser(event);

  // A filled honeypot means a bot walked the form. Answer as if it worked -
  // telling a spammer which of their submissions were dropped is how they
  // learn to get past this.
  if (body.website) return { id: null };

  const day = new Date().toISOString().slice(0, 10);
  // Past the day's ceiling (server/db/feedback.ts) a report is saved but not
  // forwarded: an abuser can flood the admin queue, not the team's channel.
  const forwardToSlack = await slackForwardAllowedPg(day);

  const doc: Feedback = {
    kind: body.kind,
    message: body.message,
    context: {
      ...body.context,
      // Read from the request rather than the body: the client has no reason
      // to be trusted about this, and it is the same string either way.
      userAgent: getRequestHeader(event, "user-agent")?.slice(0, 500),
    },
    createdAt: new Date().toISOString(),
    adminStatus: "new",
    ...(user ? { userUid: user.uid } : {}),
    ...(body.contact ? { contact: body.contact } : {}),
    // Marking it already-handled is what stops the forward below.
    ...(forwardToSlack
      ? {}
      : { slack: { state: "failed" as const, error: "daily_cap" } }),
  };

  const id = await addFeedbackPg(doc);
  // After the commit, past the response: the reporter waits on neither Slack
  // nor its failures.
  if (forwardToSlack) {
    const forward = forwardFeedbackToSlack(id);
    if (typeof event.waitUntil === "function") event.waitUntil(forward);
  }
  return { id };
});
