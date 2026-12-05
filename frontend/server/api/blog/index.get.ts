import { getApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { logger } from "firebase-functions/logger";
import {
  listedPosts,
  mergeBlogSources,
  type BlogPostSummary,
} from "~~/shared/blog";
import { pageIsPublic } from "~~/shared/model";
import { blogPosts, blogShowsDrafts, blogSummary } from "~~/server/utils/blog";
import { blogPostNodeSummary, blogPostNodes } from "~~/server/utils/blogNodes";

/** Every post /blog lists, newest first, without their bodies: the files of
 * content/blog and the published post nodes.
 *
 * One answer for every reader, so one key, which a query string cannot bust.
 * A failed read throws: Nitro stores no error, and swr keeps the last good
 * list. */
export default defineCachedEventHandler(
  async (event): Promise<BlogPostSummary[]> => {
    const [files, nodes] = await Promise.all([
      blogPosts(event).all(),
      blogPostNodes(getFirestore(getApp(), "koryta-pl")),
    ]);
    const served = listedPosts(files.map(blogSummary), {
      includeDrafts: blogShowsDrafts(event),
    });
    // A post node in draft is previewed in the editor, never listed.
    const database = nodes
      .filter((node) => pageIsPublic(node.data))
      .map(blogPostNodeSummary);
    const { posts, shadowed } = mergeBlogSources(served, database);
    if (shadowed.length) {
      logger.warn("[blog] slug held by a file and a post node", { shadowed });
    }
    return listedPosts(posts, { includeDrafts: true });
  },
  {
    name: "blog",
    getKey: () => "list",
    maxAge: 300,
    swr: true,
    shouldBypassCache: (event) => blogShowsDrafts(event),
  },
);
