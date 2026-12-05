import { defineEventHandler, readValidatedBody } from "h3";
import { z } from "zod";
import { BLOG_CONTENT_MAX, type MinimarkBody } from "~~/shared/blog";
import { requireAdmin } from "~~/server/utils/auth";
import { blogContentProblems } from "~~/server/utils/blogMarkdown";

export type BlogPreview = {
  body: MinimarkBody;
  problems: string[];
  /** None for a post holding a group. */
  readingMinutes: number | null;
};

const bodySchema = z
  .object({ content: z.string().max(BLOG_CONTENT_MAX) })
  .strict();

/** The editor's markdown as the post page would render it, with what a save
 * would refuse. Reads nothing from Firestore; admins only, since a parse
 * costs CPU. */
export default defineEventHandler(async (event): Promise<BlogPreview> => {
  await requireAdmin(event);
  const { content } = await readValidatedBody(event, (body) =>
    bodySchema.parse(body),
  );
  return await blogContentProblems(content);
});
