import { getApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { BLOG_SLUG } from "~~/shared/blog";
import type { BlogGroup } from "~~/shared/blogGroup";
import { pageIsPublic } from "~~/shared/model";
import { servedFile } from "~~/server/utils/blog";
import { computeBlogGroup } from "~~/server/utils/blogGroup";
import { blogPostNodeBySlug } from "~~/server/utils/blogNodes";
import {
  editorFreshCachedEventHandler,
  wantsLatest,
} from "~~/server/utils/handlers";
import {
  storedAggregate,
  warsawHourWindow,
} from "~~/server/utils/storedAggregate";

export type { BlogGroup } from "~~/shared/blogGroup";

/** The group of a published post written on the site, for its `::group`
 * embed: what a logged out reader may see, or, to a signed-in reader asking
 * for the latest, the drafts too (decision on 2026-12-05).
 *
 * The public answer is computed once an hour per backend and kept in `stats`
 * for every instance. Publishing the post, or a change to its public
 * members, dates the post, and the date is part of the period, so that
 * shows within the caches' five minutes rather than the hour. */
export default editorFreshCachedEventHandler(
  async (event): Promise<BlogGroup> => {
    const slug = getRouterParam(event, "slug") ?? "";
    const notFound = () =>
      createError({ statusCode: 404, message: "Nie ma takiego wpisu." });
    // A file post has no node, so no group.
    if (!BLOG_SLUG.test(slug) || (await servedFile(event, slug))) {
      throw notFound();
    }
    const db = getFirestore(getApp(), "koryta-pl");
    const post = await blogPostNodeBySlug(db, slug);
    // A draft post is previewed in the editor, which has a route of its own.
    if (!post || !pageIsPublic(post.data)) throw notFound();

    if (await wantsLatest(event)) {
      return computeBlogGroup(db, post.id, { includeDrafts: true });
    }
    return storedAggregate({
      db,
      name: `blogGroup_${post.id}`,
      period: `${warsawHourWindow()}|${post.data.content_changed_at ?? ""}`,
      compute: () => computeBlogGroup(db, post.id, { includeDrafts: false }),
    });
  },
  // No getKey: Nitro keys on the url, and the flag in it is what keeps a
  // signed-in reader's answer apart from the public one. No swr: it would keep
  // answering the old group while each refresh 404s, so the group of an
  // unpublished post would stay up wherever it was cached.
  { name: "blog", maxAge: 300, swr: false, editorMaxAge: 300 },
);
