import { getApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { defineEventHandler, getValidatedQuery, setResponseHeader } from "h3";
import { z } from "zod";
import type { BlogPostInput } from "~~/shared/blog";
import { approvedRevisionId, asArray, pageIsPublic } from "~~/shared/model";
import { requireAdmin } from "~~/server/utils/auth";
import { servedFile } from "~~/server/utils/blog";
import { requireBlogPost } from "~~/server/utils/blogNodes";

/** A post written on the site, as the editor opens it. */
export type BlogEditable = {
  id: string;
  /** The approved revision the editor started from, sent back with a save so
   * that it does not overwrite a newer one. */
  revisionId: string | null;
  published: boolean;
  meta: BlogPostInput;
  content: string;
  /** A file in content/blog this build serves at the same address. */
  shadowedByRepoPost: boolean;
};

const querySchema = z.object({ id: z.string().min(1).max(128) });

export default defineEventHandler(async (event): Promise<BlogEditable> => {
  await requireAdmin(event);
  const { id } = await getValidatedQuery(event, (query) =>
    querySchema.parse(query),
  );
  setResponseHeader(event, "Cache-Control", "private, no-store");
  const { data } = await requireBlogPost(
    getFirestore(getApp(), "koryta-pl"),
    id,
  );
  const { blog } = data;
  return {
    id,
    revisionId: approvedRevisionId(data.revision_id) ?? null,
    published: pageIsPublic(data),
    meta: {
      title: typeof data.name === "string" ? data.name : "",
      slug: blog.slug,
      description: blog.description,
      date: blog.date,
      // Older writes stored arrays as maps; see asArray.
      authors: asArray(blog.authors),
      ...(blog.tags ? { tags: asArray(blog.tags) } : {}),
      ...(blog.image ? { image: blog.image } : {}),
    },
    content: typeof data.content === "string" ? data.content : "",
    shadowedByRepoPost: (await servedFile(event, blog.slug)) !== undefined,
  };
});
