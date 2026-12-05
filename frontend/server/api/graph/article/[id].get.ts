import { getFirestore } from "firebase-admin/firestore";
import { getApp } from "firebase-admin/app";
import type { GraphLayout } from "~~/shared/graph/util";
import {
  editorFreshCachedEventHandler,
  wantsLatest,
} from "~~/server/utils/handlers";
import { graphForArticles } from "~~/server/utils/articleGraph";
import { isBlogPostNode } from "~~/shared/model";
import type { H3Event } from "h3";

/** The people one article puts on the record.
 *
 * A topic graph with a single article in it. The page used to draw the local
 * neighbourhood of whichever person happened to come first instead, which
 * answered a different question - it showed that person's employers rather than
 * the article's people, and everybody else the article named was drawn only if
 * they happened to fall within a hop of them. Somebody recorded as mentioned
 * had no reliable way of appearing at all.
 *
 * The neighbourhood is back, but around everybody the article names rather than
 * around one of them: `expand: "mentions"` draws each named person's own relations
 * as context, and who the article names still decides what is drawn at all.
 */
async function articleGraph(event: H3Event): Promise<GraphLayout> {
  const articleId = getRouterParam(event, "id");
  if (!articleId) {
    throw createError({ statusCode: 400, message: "Brak identyfikatora." });
  }
  const includeDrafts = await wantsLatest(event);

  const db = getFirestore(getApp(), "koryta-pl");
  // A post's mentions are its group, and one hop out from every member is
  // the graph of everyone they know. Its page never asks for this.
  const [article] = await db.getAll(db.collection("nodes").doc(articleId), {
    fieldMask: ["type", "blog.slug"],
  });
  if (isBlogPostNode(article?.data())) {
    throw createError({ statusCode: 404, message: "Nie ma takiego artykułu." });
  }
  // One hop out from everybody the article names, so that somebody recorded as
  // mentioned arrives with the network they sit in rather than as a lone dot.
  return graphForArticles(db, [articleId], includeDrafts, {
    expand: "mentions",
  });
}

// Whoever is signed in is the one who may have just recorded the mention they
// are looking for, so they read through the six hour cache. See the helper.
export default editorFreshCachedEventHandler(articleGraph);
