import { getApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { createError, defineEventHandler, readBody } from "h3";
import { z } from "zod";
import { issueLines } from "~~/shared/blog";
import { BLOG_GROUP_BATCH, blogMemberLabelSchema } from "~~/shared/blogMembers";
import { pageIsPublic } from "~~/shared/model";
import { requireAdmin } from "~~/server/utils/auth";
import { refuseOnTrial } from "~~/server/utils/trialAdmins";
import {
  blogGroupAdmin,
  changeBlogGroup,
  type BlogGroupAdmin,
  type BlogGroupChanged,
} from "~~/server/utils/blogGroup";
import { requireBlogPost } from "~~/server/utils/blogNodes";

export type { BlogGroupChanged } from "~~/server/utils/blogGroup";

const bodySchema = z
  .object({
    id: z.string().min(1).max(128),
    add: z
      .array(
        z
          .object({
            /** A person's id or the address of their page. */
            ref: z.string().trim().min(1).max(500),
            /** Absent keeps the label, null or "" clears it. */
            label: blogMemberLabelSchema.nullable().optional(),
          })
          .strict(),
      )
      .max(BLOG_GROUP_BATCH, `najwyżej ${BLOG_GROUP_BATCH} osób naraz`)
      .optional(),
    remove: z
      .array(z.string().min(1).max(128))
      .max(BLOG_GROUP_BATCH, `najwyżej ${BLOG_GROUP_BATCH} osób naraz`)
      .optional(),
  })
  .strict();

export type BlogGroupChangeAnswer = {
  changed: BlogGroupChanged;
  /** The group after the change, for the panel and the preview to redraw. */
  group: BlogGroupAdmin;
};

/** Adds people to a post's group, relabels them or takes them out. */
export default defineEventHandler(
  async (event): Promise<BlogGroupChangeAnswer> => {
    const user = await requireAdmin(event);
    const parsed = bodySchema.safeParse(await readBody(event));
    if (!parsed.success) {
      throw createError({
        statusCode: 400,
        message: "Lista ma błędy.",
        data: { problems: issueLines(parsed.error.issues) },
      });
    }
    const { id, add, remove } = parsed.data;
    const db = getFirestore(getApp(), "koryta-pl");
    const { data } = await requireBlogPost(db, id);
    const live = pageIsPublic(data);
    if (live) {
      await refuseOnTrial(
        user,
        "W okresie próbnym opublikowany wpis zmienia inny administrator.",
      );
    }
    const changed = await changeBlogGroup(
      db,
      user,
      { id, live },
      { add, remove },
    );
    return { changed, group: await blogGroupAdmin(db, id, live) };
  },
);
