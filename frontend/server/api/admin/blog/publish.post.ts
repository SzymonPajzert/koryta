import { getApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { defineEventHandler, readValidatedBody } from "h3";
import { z } from "zod";
import { CONTENT_CHANGED_AT } from "~~/shared/lastmod";
import { pageIsPublic } from "~~/shared/model";
import { recordAudit } from "~~/server/utils/audit";
import { requireAdmin } from "~~/server/utils/auth";
import { refuseOnTrial } from "~~/server/utils/trialAdmins";
import { publishReadyBlogMembers } from "~~/server/utils/blogGroup";
import { blogContentProblems } from "~~/server/utils/blogMarkdown";
import { blogProblemsError, requireBlogPost } from "~~/server/utils/blogNodes";
import { dropCachedResponses } from "~~/server/utils/cachedResponses";
import { cascadeUnpublishEdges } from "~~/server/utils/edgePublication";

export type BlogPublished = {
  id: string;
  published: boolean;
  /** Members put live with the post: their pages are public. */
  membersPublished: number;
};

const bodySchema = z
  .object({ id: z.string().min(1).max(128), published: z.boolean() })
  .strict();

/** Puts a post written on the site live, or takes it off.
 *
 * Not /api/nodes/publish: its approval of the newest revision, its
 * declaration hold and its notification are for pages others propose, and a
 * post always has an approved revision.
 *
 * Putting it live puts live its members whose pages are public. Asked again of
 * a live post, it does that alone: „Opublikuj gotowych”, for pages published
 * since. */
export default defineEventHandler(async (event): Promise<BlogPublished> => {
  const user = await requireAdmin(event);
  const { id, published } = await readValidatedBody(event, (body) =>
    bodySchema.parse(body),
  );
  await refuseOnTrial(
    user,
    "W okresie próbnym wpis publikuje i wycofuje inny administrator.",
  );
  const db = getFirestore(getApp(), "koryta-pl");
  const { ref, data } = await requireBlogPost(db, id);
  if (published) {
    // The embeds' schemas may have grown stricter since the save.
    const { problems } = await blogContentProblems(
      typeof data.content === "string" ? data.content : "",
    );
    if (problems.length > 0) throw blogProblemsError(problems);
  }

  if (pageIsPublic(data) !== published) {
    // Edges first, so that no edge is ever live with an end that is not.
    if (!published) await cascadeUnpublishEdges(db, id, user);
    const batch = db.batch();
    batch.update(ref, {
      published,
      [CONTENT_CHANGED_AT]: new Date().toISOString(),
    });
    recordAudit(
      db,
      {
        action: published ? "publish" : "unpublish",
        collection: "nodes",
        target_id: id,
        user: user.uid,
      },
      batch,
    );
    await batch.commit();
  }
  // After the post: an edge goes live only once both its pages are.
  const members = published ? await publishReadyBlogMembers(db, user, id) : [];
  await dropCachedResponses("nitro:handlers:blog", "nitro:routes");
  return { id, published, membersPublished: members.length };
});
