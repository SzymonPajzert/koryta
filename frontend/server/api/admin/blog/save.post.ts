import { getApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { createError, defineEventHandler, readBody } from "h3";
import { z } from "zod";
import {
  BLOG_CONTENT_MAX,
  blogPostInputSchema,
  blogPostSourceUrl,
  issueLines,
} from "~~/shared/blog";
import { CONTENT_CHANGED_AT } from "~~/shared/lastmod";
import {
  approvedRevisionId,
  pageIsPublic,
  type Article,
} from "~~/shared/model";
import { blogPostPath } from "~~/shared/slugs";
import { requireAdmin } from "~~/server/utils/auth";
import { refuseOnTrial } from "~~/server/utils/trialAdmins";
import { blogPosts } from "~~/server/utils/blog";
import { blogContentProblems } from "~~/server/utils/blogMarkdown";
import {
  blogPostNodeBySlug,
  blogProblemsError,
  requireBlogPost,
} from "~~/server/utils/blogNodes";
import { dropCachedResponses } from "~~/server/utils/cachedResponses";
import {
  createRevisionTransaction,
  revisionChangesNothing,
} from "~~/server/utils/revisions";

const bodySchema = z
  .object({
    /** Absent for a new post. */
    id: z.string().min(1).max(128).optional(),
    /** The revision the editor opened the post at. */
    baseRevisionId: z.string().nullable().optional(),
    meta: blogPostInputSchema,
    content: z
      .string()
      .max(BLOG_CONTENT_MAX, `najwyżej ${BLOG_CONTENT_MAX} znaków`),
  })
  .strict();

export type BlogSaved = {
  id: string;
  slug: string;
  revisionId: string | null;
  published: boolean;
  /** Nothing was written: the post already says this. */
  unchanged: boolean;
};

/** A 409, and the field of the editor it belongs to. */
const conflict = (field: "slug" | "base", message: string) =>
  createError({ statusCode: 409, message, data: { field } });

/** Saves a post written on the site, new or not, as an approved revision: an
 * admin's save is the review, as on /api/edges/update, so it files no audit
 * row. A live post shows the change at once, so on trial it is somebody
 * else's to change. */
export default defineEventHandler(async (event): Promise<BlogSaved> => {
  const user = await requireAdmin(event);
  const parsed = bodySchema.safeParse(await readBody(event));
  if (!parsed.success) throw blogProblemsError(issueLines(parsed.error.issues));
  const { id, baseRevisionId, meta } = parsed.data;
  const content = parsed.data.content.replace(/\r\n?/g, "\n");
  const { problems, readingMinutes } = await blogContentProblems(content);
  if (problems.length > 0) throw blogProblemsError(problems);

  const db = getFirestore(getApp(), "koryta-pl");
  const existing = id === undefined ? null : await requireBlogPost(db, id);
  const stored = existing?.data;
  const live = stored !== undefined && pageIsPublic(stored);
  if (live) {
    await refuseOnTrial(
      user,
      "W okresie próbnym opublikowany wpis zmienia inny administrator.",
    );
  }
  if (stored) {
    if (
      (approvedRevisionId(stored.revision_id) ?? null) !==
      (baseRevisionId ?? null)
    ) {
      throw conflict(
        "base",
        "Wpis zmienił się od otwarcia edytora. Odśwież i zapisz jeszcze raz.",
      );
    }
    if (live && meta.slug !== stored.blog.slug) {
      throw conflict(
        "slug",
        "Opublikowany wpis nie zmienia adresu. Najpierw wycofaj publikację.",
      );
    }
  }
  if (meta.slug !== stored?.blog.slug) {
    const path = blogPostPath(meta.slug);
    // A draft file too: it would take the address the day it goes live.
    if (await blogPosts(event).path(path).first()) {
      throw conflict("slug", `Adres ${path} ma już wpis w repozytorium.`);
    }
    // Checked, then written: enough while one admin writes at a time.
    const holder = await blogPostNodeBySlug(db, meta.slug);
    if (holder && holder.id !== id) {
      throw conflict("slug", `Adres ${path} ma już inny wpis.`);
    }
  }

  const ref = existing?.ref ?? db.collection("nodes").doc();
  // From scratch, so that no field an earlier save wrote outlives this one.
  const data = {
    type: "article",
    name: meta.title,
    sourceURL: blogPostSourceUrl(meta.slug),
    content,
    blog: {
      slug: meta.slug,
      description: meta.description,
      date: meta.date,
      authors: meta.authors,
      ...(meta.tags ? { tags: meta.tags } : {}),
      ...(meta.image ? { image: meta.image } : {}),
      ...(readingMinutes !== null ? { readingMinutes } : {}),
    },
  } satisfies Article;
  const published = stored?.published === true;
  if (
    stored &&
    revisionChangesNothing(ref, data, { stored, approve: true, published })
  ) {
    return {
      id: ref.id,
      slug: meta.slug,
      revisionId: approvedRevisionId(stored.revision_id) ?? null,
      published: live,
      unchanged: true,
    };
  }

  const batch = db.batch();
  const { revisionRef } = createRevisionTransaction(
    db,
    batch,
    user,
    ref,
    data,
    {
      approve: true,
      published,
      // The node's own field, so stamped through what is stored, never `data`.
      stored: live
        ? { ...stored, [CONTENT_CHANGED_AT]: new Date().toISOString() }
        : stored,
    },
  );
  await batch.commit();
  await dropCachedResponses("nitro:handlers:blog", "nitro:routes");
  return {
    id: ref.id,
    slug: meta.slug,
    revisionId: revisionRef.id,
    published: live,
    unchanged: false,
  };
});
