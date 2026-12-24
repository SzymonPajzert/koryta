import { getFirestore } from "firebase-admin/firestore";
import { getApp } from "firebase-admin/app";
import { isDraftBlogPost, nodeTypes, pageIsPublic } from "~~/shared/model";
import {
  editorFreshCachedEventHandler,
  wantsLatest,
  WITHOUT_SWR,
} from "~~/server/utils/handlers";
import { getOptionalUser } from "~~/server/utils/auth";
import { resolveMergedNode } from "~~/server/utils/merge";
import { dropSearchIndex, publicCopy } from "~~/server/utils/fetch";
import { z } from "zod";
import type { Node } from "~~/shared/model";

const responseValidator = z.object({
  name: z.string(),
  type: z.enum(nodeTypes),
  // TODO revision elements are either string or complex object
  //
  // `null` as well as absent: null is how a page still waiting for its first
  // review is marked. Under `.optional()` every such page threw a ZodError here
  // - a 500 where a 404 belonged, and most of production's 5xx in September
  // 2026.
  revision_id: z.union([z.string(), z.object({ path: z.string() })]).nullish(),
  published: z.boolean().optional(),
});

/** One page, as this reader may see it: the newest revision for a signed in
 * reader who asks with `latest`, the stored and published page for anybody
 * else.
 *
 * `editorFresh` rather than the plain six hour cache this had, which held the
 * `latest` answer under its url for anyone who typed it - with the 404 below
 * skipped for any `latest` at all, `latest=false` included. The newest
 * revision of a page nobody has published, parties and all, went to whoever
 * asked; `wantsLatest` now wants a token for it, and the reader it lets
 * through is not served from a cache.
 *
 * Without swr: a page unpublished or removed since it was cached answers 404
 * once its entry expires, not the old page for as long as the instance lives.
 */
export default editorFreshCachedEventHandler(async (event) => {
  const id = getRouterParam(event, "id");
  if (!id) {
    throw createError({ statusCode: 400, message: "Missing type or id" });
  }
  const latest = await wantsLatest(event);

  const db = getFirestore(getApp(), "koryta-pl");
  const node = await (latest ? getLatestRevision(db, id) : getEntity(db, id));

  if (!node) {
    throw createError({
      statusCode: 404,
      message: `Node not found for id=${id} and latest=${latest}`,
    });
  }
  // Ahead of the shape check rather than after it. Whether a page may be read
  // is `published` and `deleted`, which are there whatever else the document
  // holds, so a page nobody may read is a 404 however it is shaped - not a
  // 500 that tells a crawler to come back and try again.
  //
  // A removed page is gone for a signed in reader too. Only an admin still
  // opens it, to see what was taken down or to put it back. A draft post is
  // gone for everybody: its text is the blog editor's to show.
  const mayRead =
    !isDraftBlogPost(node) &&
    (node.deleted === true
      ? latest && (await getOptionalUser(event))?.admin === true
      : latest || pageIsPublic(node));
  if (!mayRead) {
    throw createError({
      statusCode: 404,
      message: `Page ${id} is not approved`,
    });
  }
  // A page stored without a name - an article with no `name` field, or a
  // revision saying `null` - is answered with an empty one, which the pages
  // show as „Artykuł bez tytułu”, and not with the shape check's 500.
  const named = {
    ...node,
    name: typeof node.name === "string" ? node.name : "",
  };
  // TODO how to check the response has a correct shape
  responseValidator.parse(named);

  return { node: latest ? named : publicCopy(named) };
}, WITHOUT_SWR);

async function getLatestRevision(db: FirebaseFirestore.Firestore, id: string) {
  // The page first: a merged one is answered with the revisions of the page it
  // went into, not with its own last copy.
  const stored = await getEntity(db, id);
  const pageId = stored?.id ?? id;
  const revisionSnapshot = await db
    .collection("revisions")
    .where("node_id", "==", pageId)
    .orderBy("update_time", "desc")
    .limit(1)
    .get();
  const revisionDoc = revisionSnapshot.docs[0];
  // TODO get rid of this, each node should have a revision
  if (!revisionDoc) {
    return stored;
  }
  // `published` off the document, not the revision. A revision is what the page
  // should say; whether anybody may read it is the document's business, so
  // `INTERNAL_FIELDS` strips the flag on the way in and it is simply absent
  // here. Without this line every signed in reader - which is every reader who
  // reaches this branch, `authFetch` asking for `latest` on their behalf - was
  // handed `published: undefined` for a live page, and anything drawing a
  // "szkic" badge off it marked the whole site a draft. `deleted` likewise, and
  // the mark an administrator reads above a page that is two people.
  return {
    id: pageId,
    ...revisionDoc.data().data,
    published: stored?.published === true,
    deleted: stored?.deleted,
    needs_split: stored?.needs_split,
  };
}

/** The page, or the page it was merged into.
 *
 * A duplicate keeps its document so its url still resolves, but it is
 * `deleted`, so answering with it would 404 every link anybody ever made to it
 * - which is the opposite of why it was kept. Answering with the survivor
 * instead costs nothing here and does the redirect for free: `[seoType]/[slug]`
 * already compares the url it was asked for against `generateNodeUrl` of what
 * this returns, and sends the reader to the difference.
 */
async function getEntity(db: FirebaseFirestore.Firestore, id: string) {
  const { snapshot: nodeDoc } = await resolveMergedNode(db, id);
  if (!nodeDoc?.exists) {
    return undefined;
  }
  const result = {
    id: nodeDoc.id,
    ...dropSearchIndex(nodeDoc.data() ?? {}),
  } as Node;
  if (result.revision_id) {
    if (typeof result.revision_id === "object") {
      result.revision_id = (result.revision_id as { path: string }).path;
    }
  }
  return result;
}
