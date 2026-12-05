import { getApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { defineEventHandler, getValidatedQuery, setResponseHeader } from "h3";
import { z } from "zod";
import { pageIsPublic } from "~~/shared/model";
import { requireAdmin } from "~~/server/utils/auth";
import { blogGroupAdmin, type BlogGroupAdmin } from "~~/server/utils/blogGroup";
import { requireBlogPost } from "~~/server/utils/blogNodes";

export type { BlogGroupAdmin } from "~~/server/utils/blogGroup";

const querySchema = z.object({ id: z.string().min(1).max(128) });

/** A post's group as the editor shows it: every member, drafts flagged, with
 * how many a logged out reader sees. A draft post's too, which the public
 * route does not serve. */
export default defineEventHandler(async (event): Promise<BlogGroupAdmin> => {
  await requireAdmin(event);
  const { id } = await getValidatedQuery(event, (query) =>
    querySchema.parse(query),
  );
  setResponseHeader(event, "Cache-Control", "private, no-store");
  const db = getFirestore(getApp(), "koryta-pl");
  const { data } = await requireBlogPost(db, id);
  return blogGroupAdmin(db, id, pageIsPublic(data));
});
