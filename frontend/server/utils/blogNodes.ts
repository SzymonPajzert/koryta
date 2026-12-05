import type { Firestore } from "firebase-admin/firestore";
import { logger } from "firebase-functions/logger";
import type { BlogPostSummary } from "~~/shared/blog";
import {
  asArray,
  isBlogPostNode,
  pageIsPublic,
  type BlogPostFields,
  type NodeRevisions,
} from "~~/shared/model";
import { blogPostPath } from "~~/shared/slugs";

/** What a list of posts reads of each: never `content`, the markdown. */
const LIST_FIELDS = [
  "type",
  "name",
  "published",
  "deleted",
  "blog",
  "content_changed_at",
  "revisions",
];

/** A blog post written on the site: an article node with a `blog` map. */
export type BlogPostNode = {
  id: string;
  data: Record<string, unknown> & {
    type: "article";
    blog: BlogPostFields;
    published?: boolean;
    deleted?: boolean;
    content_changed_at?: string;
    revisions?: NodeRevisions | null;
  };
};

const live = (id: string, data: Record<string, unknown> | undefined) =>
  isBlogPostNode(data) && data.deleted !== true
    ? ({ id, data } as BlogPostNode)
    : undefined;

/** Every live post node, drafts too, newest first, without `content`: one
 * read a post. The orderBy is the filter (a document without blog.date is not
 * in that index), so no type clause and no composite index. */
export async function blogPostNodes(db: Firestore): Promise<BlogPostNode[]> {
  const snapshot = await db
    .collection("nodes")
    .orderBy("blog.date", "desc")
    .select(...LIST_FIELDS)
    .get();
  return snapshot.docs.flatMap((doc) => live(doc.id, doc.data()) ?? []);
}

/** The live post node at /blog/<slug>, whole. Should two hold the slug, the
 * published one wins, then the lowest id. */
export async function blogPostNodeBySlug(
  db: Firestore,
  slug: string,
): Promise<BlogPostNode | null> {
  const snapshot = await db
    .collection("nodes")
    .where("blog.slug", "==", slug)
    .limit(5)
    .get();
  const found = snapshot.docs
    .flatMap((doc) => live(doc.id, doc.data()) ?? [])
    .sort(
      (a, b) =>
        Number(pageIsPublic(b.data)) - Number(pageIsPublic(a.data)) ||
        (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
    );
  if (found.length > 1) {
    logger.warn("[blog] post nodes share a slug", {
      slug,
      ids: found.map((node) => node.id),
    });
  }
  return found[0] ?? null;
}

/** A post node as /blog lists it. */
export function blogPostNodeSummary({ data }: BlogPostNode): BlogPostSummary {
  const { blog } = data;
  return {
    slug: blog.slug,
    path: blogPostPath(blog.slug),
    title: typeof data.name === "string" ? data.name : "",
    description: blog.description,
    date: blog.date,
    // Older writes stored arrays as maps; see asArray.
    authors: asArray(blog.authors),
    tags: blog.tags ? asArray(blog.tags) : undefined,
    image: blog.image,
    draft: !pageIsPublic(data),
    readingMinutes:
      typeof blog.readingMinutes === "number" ? blog.readingMinutes : null,
  };
}
