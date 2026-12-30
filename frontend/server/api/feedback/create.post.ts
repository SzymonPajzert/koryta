import { z } from "zod";
import { getFirestore } from "firebase-admin/firestore";
import { defineEventHandler, readValidatedBody } from "h3";
import { getOptionalUser } from "~~/server/utils/auth";
import { GDPR_REQUEST_TYPES, gdprDueDate } from "~~/shared/gdprRequest";
import type { Feedback, GdprRequestType } from "~~/shared/model";

const bodyValidator = z
  .object({
    kind: z.enum(["person", "bug", "idea", "data", "other", "gdpr"]),
    // Empty only on a request for a copy of one's data, which says it all.
    message: z.string().trim().max(4000),
    // Only ever shown to us, and only if the reporter chose to leave it.
    contact: z.string().trim().max(200).optional(),
    // A request from /rodo: what the person asks for, and about whom when it
    // was not sent from their page.
    request: z
      .object({
        type: z.enum(
          GDPR_REQUEST_TYPES as [GdprRequestType, ...GdprRequestType[]],
        ),
        subject: z.string().trim().max(300).optional(),
      })
      .optional(),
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
  })
  .superRefine((body, ctx) => {
    if (!body.message && body.request?.type !== "access") {
      ctx.addIssue({
        code: "custom",
        path: ["message"],
        message: "Napisz, o co chodzi.",
      });
    }
    if (body.kind !== "gdpr") {
      if (body.request) {
        ctx.addIssue({
          code: "custom",
          path: ["request"],
          message: "Tylko wniosek RODO ma rodzaj żądania.",
        });
      }
      return;
    }
    if (!body.request) {
      ctx.addIssue({
        code: "custom",
        path: ["request"],
        message: "Wybierz, czego dotyczy wniosek.",
      });
    }
    // The answer is owed to this address, so it has to be one.
    if (!z.string().email().safeParse(body.contact).success) {
      ctx.addIssue({
        code: "custom",
        path: ["contact"],
        message: "Podaj adres e-mail, na który odpowiemy.",
      });
    }
    if (!body.context.nodeId && !body.request?.subject) {
      ctx.addIssue({
        code: "custom",
        path: ["request", "subject"],
        message: "Napisz, kogo dotyczy wniosek.",
      });
    }
  });

/** Ceiling on reports accepted in a day, far above any plausible real volume.
 * Breaching it does not reject the report - it saves it and suppresses the
 * Slack forward, so an abuser can flood the admin queue but cannot flood the
 * team's channel, and a real reporter is never turned away. */
const DAILY_SLACK_CAP = 500;

async function slackForwardAllowed(
  db: ReturnType<typeof getFirestore>,
): Promise<boolean> {
  const day = new Date().toISOString().slice(0, 10);
  const ref = db.collection("feedbackLimits").doc(day);

  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const count = (snap.get("count") as number | undefined) ?? 0;
    tx.set(ref, { count: count + 1, day }, { merge: true });
    return count < DAILY_SLACK_CAP;
  });
}

/** Accept a piece of user feedback.
 *
 * Deliberately open to signed-out visitors: the whole point is to lower the
 * bar for telling us something is wrong. Writes go through the admin SDK so
 * `feedback` stays closed to the client SDK entirely.
 */
export default defineEventHandler(async (event) => {
  const body = await readValidatedBody(event, (b) => bodyValidator.parse(b));
  const user = await getOptionalUser(event);

  // A filled honeypot means a bot walked the form. Answer as if it worked -
  // telling a spammer which of their submissions were dropped is how they
  // learn to get past this.
  if (body.website) return { id: null };

  const db = getFirestore("koryta-pl");
  const forwardToSlack = await slackForwardAllowed(db);
  const now = new Date();
  const request = body.request && {
    type: body.request.type,
    ...(body.request.subject ? { subject: body.request.subject } : {}),
  };
  const dueAt = request ? gdprDueDate(now) : undefined;

  const doc: Feedback = {
    kind: body.kind,
    message: body.message,
    context: {
      ...body.context,
      // Read from the request rather than the body: the client has no reason
      // to be trusted about this, and it is the same string either way.
      userAgent: getRequestHeader(event, "user-agent")?.slice(0, 500),
    },
    createdAt: now.toISOString(),
    // The deadline is the server's to set, from the moment the request
    // arrived, not from a clock in the sender's browser.
    ...(request ? { request, dueAt } : {}),
    adminStatus: "new",
    ...(user ? { userUid: user.uid } : {}),
    ...(body.contact ? { contact: body.contact } : {}),
    // Marking it already-handled is what stops the trigger forwarding it.
    ...(forwardToSlack
      ? {}
      : { slack: { state: "failed" as const, error: "daily_cap" } }),
  };

  const ref = await db.collection("feedback").add(doc);

  // The deadline goes back too: the form tells the person the date it ends.
  return { id: ref.id, ...(dueAt ? { dueAt } : {}) };
});
