import { getApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { defineEventHandler, setResponseHeader } from "h3";
import { slugFromPath } from "~~/shared/blog";
import { pageIsPublic } from "~~/shared/model";
import { requireAdmin } from "~~/server/utils/auth";
import { blogPosts, blogShowsDrafts } from "~~/server/utils/blog";
import { blogPostNodes } from "~~/server/utils/blogNodes";

/** A post written on the site, as the editor's picker lists it. */
export type BlogPostListed = {
  id: string;
  slug: string;
  title: string;
  date: string;
  published: boolean;
  /** A file in content/blog this build serves at the same address, which
   * /blog shows in its place. */
  shadowedByRepoPost: boolean;
};

/** Every post written on the site, drafts too, newest first. */
export default defineEventHandler(
  async (event): Promise<{ posts: BlogPostListed[] }> => {
    await requireAdmin(event);
    setResponseHeader(event, "Cache-Control", "private, no-store");
    const [nodes, files] = await Promise.all([
      blogPostNodes(getFirestore(getApp(), "koryta-pl")),
      blogPosts(event).all(),
    ]);
    const served = new Set(
      files
        .filter((file) => !file.draft || blogShowsDrafts(event))
        .map((file) => slugFromPath(file.path)),
    );
    return {
      posts: nodes.map(({ id, data }) => ({
        id,
        slug: data.blog.slug,
        title: typeof data.name === "string" ? data.name : "",
        date: data.blog.date,
        published: pageIsPublic(data),
        shadowedByRepoPost: served.has(data.blog.slug),
      })),
    };
  },
);
