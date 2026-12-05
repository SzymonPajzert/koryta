import type { H3Event } from "h3";
import { getApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import {
  BLOG_SLUG,
  localizeFootnotes,
  type BlogPost,
  type MinimarkBody,
} from "~~/shared/blog";
import { pageIsPublic } from "~~/shared/model";
import { blogShowsDrafts, blogSummary, servedFile } from "~~/server/utils/blog";
import { parseBlogMarkdown } from "~~/server/utils/blogMarkdown";
import {
  blogPostNodeBySlug,
  blogPostNodeSummary,
} from "~~/server/utils/blogNodes";

/** One post, body included, for /blog/[slug]: the file this build serves at
 * the address, or else the published post node with it. */
export default defineCachedEventHandler(
  async (event): Promise<BlogPost> => {
    const slug = getRouterParam(event, "slug") ?? "";
    // A draft answers exactly what a missing post does, so that a production
    // reader cannot tell one from the other.
    const notFound = () =>
      createError({ statusCode: 404, message: "Nie ma takiego wpisu." });

    // Checked before the query rather than left to it: the slug goes into the
    // path the query matches on, and nothing that is not a file name can be
    // one.
    if (!BLOG_SLUG.test(slug)) throw notFound();
    const file = await servedFile(event, slug);
    if (file) {
      return {
        ...blogSummary(file),
        body: localizeFootnotes(file.body as MinimarkBody),
      };
    }

    const node = await blogPostNodeBySlug(
      getFirestore(getApp(), "koryta-pl"),
      slug,
    );
    // A post node in draft is previewed in the editor, never served here.
    if (!node || !pageIsPublic(node.data)) throw notFound();
    return {
      ...blogPostNodeSummary(node),
      body: await parseBlogMarkdown(String(node.data.content ?? "")),
    };
  },
  {
    name: "blog",
    maxAge: 300,
    // swr would keep answering the old post while each refresh 404s, so an
    // unpublished post would stay up wherever it was cached.
    swr: false,
    shouldBypassCache: (event) => blogShowsDrafts(event),
    getKey: postCacheKey,
  },
);

/** `post_<slug>`, with `-` as `_`: Nitro's key escaping strips every non-word
 * character, so `post_a-b` would meet `post_ab`, and a slug holds no `_`.
 * Empty, so Nitro keys by the url, for what is no slug at all - answered 404
 * before any read. */
function postCacheKey(event: H3Event): string {
  const slug = getRouterParam(event, "slug") ?? "";
  return BLOG_SLUG.test(slug) ? `post_${slug.replace(/-/g, "_")}` : "";
}
