import { getFirestore } from "firebase-admin/firestore";
import { getApp } from "firebase-admin/app";
import { z } from "zod";
import { getUser } from "~~/server/utils/auth";
import {
  createRevisionTransaction,
  proposeRevisionTransaction,
  withoutInternalFields,
} from "~~/server/utils/revisions";
import { mayApproveOwnChange } from "~~/server/utils/trialAdmins";
import { BLOG_URL_NOT_A_SOURCE } from "~~/shared/blog";
import { isBlogPostNode, pageIsPublic } from "~~/shared/model";

const bodyValidator = z.object({
  /** Article node ids to cite. Checked to exist and to be articles. */
  add: z.array(z.string().min(1)).optional(),
  remove: z.array(z.string().min(1)).optional(),
});

export type EdgeSourcesChanged = {
  id: string;
  /** The sources the relation rests on now. */
  references: string[];
  /** The sources whose removal was filed for an administrator rather than done;
   * they are still among `references`. */
  awaitingRemoval: string[];
};

/** Attaches or detaches the articles a relation rests on.
 *
 * Takes the ids to add and to remove rather than the whole list, and merges
 * them against what is stored. A caller sending the array it rendered would
 * overwrite whatever was added since it loaded the page, so two people citing
 * the same relation would keep losing each other's source. The merge is a set
 * union, so it is also safe to replay.
 *
 * The write goes through `createRevisionTransaction`, which means the new list
 * lands on the edge document immediately and the revision recording who changed
 * it waits for review. For a citation that is the behaviour we want: a source is
 * an annotation on a claim that has already been reviewed, and hiding it until a
 * second person looks would leave the claim on screen with nothing behind it.
 * `stored` is passed so the `set` underneath keeps the edge's `published` flag
 * and its counters.
 *
 * Taking a source off a relation readers see is the other way round: it leaves
 * the claim with less behind it, so it is done at once for an administrator past
 * their trial alone, and from anybody else it is a proposal one approves
 * (decision on 2026-12-30).
 */
export default defineEventHandler(async (event) => {
  const id = getRouterParam(event, "id");
  if (!id) {
    throw createError({ statusCode: 400, message: "Brak identyfikatora." });
  }

  const body = bodyValidator.parse(await readBody(event));
  const add = body.add ?? [];
  const remove = body.remove ?? [];
  if (add.length === 0 && remove.length === 0) {
    throw createError({
      statusCode: 400,
      message: "Nie podano żadnych źródeł do dodania ani usunięcia.",
    });
  }

  const user = await getUser(event);
  const db = getFirestore(getApp(), "koryta-pl");
  const edgeRef = db.collection("edges").doc(id);

  const [edgeSnap, ...addedSnaps] = await Promise.all([
    edgeRef.get(),
    ...add.map((articleId) => db.collection("nodes").doc(articleId).get()),
  ]);

  if (!edgeSnap.exists) {
    throw createError({ statusCode: 404, message: "Nie ma takiej relacji." });
  }

  // An id that is not an article would sit in `references` forever, resolving
  // to nothing on every page that tries to render it.
  for (const snap of addedSnaps) {
    if (!snap.exists || snap.data()?.type !== "article") {
      throw createError({
        statusCode: 422,
        message: `Źródło ${snap.id} nie jest artykułem w bazie.`,
      });
    }
    if (isBlogPostNode(snap.data())) {
      throw createError({ statusCode: 422, message: BLOG_URL_NOT_A_SOURCE });
    }
  }

  const stored = edgeSnap.data() ?? {};
  const current: string[] = Array.isArray(stored.references)
    ? stored.references
    : [];

  const removing = new Set(remove.filter((ref) => !add.includes(ref)));
  const detached = current.filter((ref) => removing.has(ref));
  const proposed =
    detached.length > 0 &&
    pageIsPublic(stored) &&
    !(await mayApproveOwnChange(user));
  const all = Array.from(new Set([...current, ...add]));
  const without = all.filter((ref) => !removing.has(ref));
  const references = proposed ? all : without;

  const batch = db.batch();
  if (!proposed || add.length > 0) {
    createRevisionTransaction(
      db,
      batch,
      user,
      edgeRef,
      { ...withoutInternalFields(stored), references },
      { stored },
    );
  }
  if (proposed) {
    await proposeRevisionTransaction(
      db,
      batch,
      user,
      edgeRef,
      { ...withoutInternalFields(stored), references: without },
      {
        key: `sources off: ${[...detached].sort().join(" ")}`,
        sourcesOff: detached,
      },
    );
  }
  await batch.commit();

  return {
    id,
    references,
    awaitingRemoval: proposed ? detached : [],
  } satisfies EdgeSourcesChanged;
});
