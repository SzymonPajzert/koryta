import type { DecodedIdToken } from "firebase-admin/auth";
import type { Firestore } from "firebase-admin/firestore";
import { resolveMergedNode } from "~~/server/utils/merge";
import { isBlogPostNode } from "~~/shared/model";

/** Answers 404 to everybody but an admin who asks for the revisions of a
 * removed page, each a copy of the page, name and all, or of a blog post, which
 * hold every draft of it. A page merged into another is judged by the one it
 * went into. */
export async function refuseHiddenPage(
  db: Firestore,
  nodeId: string,
  user: DecodedIdToken,
): Promise<void> {
  if (user.admin === true) return;
  const { snapshot } = await resolveMergedNode(db, nodeId);
  const page = snapshot?.data();
  if (page?.deleted === true || isBlogPostNode(page)) {
    throw createError({ statusCode: 404, message: "Nie ma takiej strony." });
  }
}

/** Which of these pages were removed, or merged into one that was. One read a
 * page, and one more for each merge followed. */
export async function removedPageIds(
  db: Firestore,
  ids: readonly unknown[],
): Promise<Set<string>> {
  const refs = [...new Set(ids)]
    .filter((id): id is string => typeof id === "string" && id !== "")
    .map((id) => db.collection("nodes").doc(id));
  if (refs.length === 0) return new Set();

  const pages = await db.getAll(...refs, {
    fieldMask: ["deleted", "merged_into"],
  });
  const removed = await Promise.all(
    pages.map(async (page) => {
      const into = page.data()?.merged_into;
      const last = into ? (await resolveMergedNode(db, into)).snapshot : page;
      return last?.data()?.deleted === true ? [page.id] : [];
    }),
  );
  return new Set(removed.flat());
}
