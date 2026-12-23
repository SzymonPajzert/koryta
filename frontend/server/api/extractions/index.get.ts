import { z } from "zod";
import { Filter, getFirestore } from "firebase-admin/firestore";
import { getApp } from "firebase-admin/app";
import { readerAwareCachedEventHandler } from "~~/server/utils/handlers";
import { toExtractionFact } from "~~/server/utils/extractions";
import { removedPageIds } from "~~/server/utils/removedPages";
import type { ExtractionFact } from "~~/shared/model";
import { addressSpellings, normalizeUrl } from "~~/shared/url";

// The collection grows with every ingest, so a page is always served — no
// caller needs the whole backlog, and `total` tells them how much they missed.
const DEFAULT_LIMIT = 100;
const MAX_LIMIT = 500;

const queryValidator = z.object({
  limit: z.coerce
    .number()
    .int()
    .positive()
    .max(MAX_LIMIT)
    .default(DEFAULT_LIMIT),
  page: z.coerce.number().default(0),
  tag: z.string().optional(),
  /** Everything extracted from one article, however its facts spell the
   * address: those of a capture carry a scheme, the pipeline's do not. */
  articleUrl: z.string().optional(),
  /** The same by the article's page here, which a fact names where the page was
   * there first. Given with `articleUrl`, either will do: many facts name no
   * page, and a page's address can be corrected after its facts came. */
  articleNodeId: z.string().optional(),
  /** Everything the pipeline matched to one person, by their node id.
   *
   * The id rather than the name: `personNodeId` is settled once at ingest,
   * against the graph, and two people share a name often enough that matching
   * the string here would hand a reader somebody else's facts - which is the
   * very mistake the card's "To nie ta osoba" flag exists to report.
   */
  personNodeId: z.string().optional(),
  // Mirrors `hideVoted` on /api/nodes: filters on the vote aggregate that the
  // onVoteWritten trigger keeps on the document, so it costs no extra read.
  reviewed: z.enum(["all", "yes", "no"]).default("all"),
  groupBy: z.enum(["article"]).optional(),
  /** How many match, without any of them.
   *
   * For the teaser a person's page shows a logged out reader: it says how much
   * is behind the login and nothing about what. Blurring the cards in CSS would
   * not do - the sentences would still sit in the html for anyone reading the
   * source, and for a crawler indexing unverified machine claims against a
   * named person's canonical url. So the facts must not be sent at all, and
   * this skips the read that would fetch them.
   *
   * The page sets it for a logged out reader, but a query flag is the caller's
   * to leave off - so the handler forces it below when there is no user rather
   * than trusting this. Kept settable so a signed-in caller can ask for the
   * count alone and skip the page read.
   */
  countOnly: z.coerce.boolean().default(false),
});

type Query = z.infer<typeof queryValidator>;

/** Which facts were read in the article asked for, if one was. */
function readInArticle({
  articleNodeId,
  articleUrl,
}: Query): Filter | undefined {
  const either: Filter[] = [];
  if (articleNodeId) {
    either.push(Filter.where("articleNodeId", "==", articleNodeId));
  }
  if (articleUrl) {
    either.push(Filter.where("articleUrl", "in", addressSpellings(articleUrl)));
  }
  return either.length > 0 ? Filter.or(...either) : undefined;
}

/** One page of the facts, and how many there are. */
async function onePage(facts: FirebaseFirestore.Query, query: Query) {
  // The count is of the filtered query, not the page - it is what tells a
  // reviewer how much backlog is left behind the slice they were served.
  const [snapshot, count] = await Promise.all([
    facts
      .offset(query.page * query.limit)
      .limit(query.limit)
      .get(),
    facts.count().get(),
  ]);
  return [snapshot, count.data().count] as const;
}

/** The same of one article's facts. All of them are read, and sorted here: the
 * query would need another index to sort them, and an article has one or two
 * as a rule, 213 at the most (export of 1 January 2027). */
async function onePageOfArticle(facts: FirebaseFirestore.Query, query: Query) {
  const { docs } = await facts.get();
  const cameAt = (doc: FirebaseFirestore.QueryDocumentSnapshot): number =>
    doc.get("createdAt")?.toMillis?.() ?? 0;
  const newestFirst = docs.toSorted((a, b) => cameAt(b) - cameAt(a));
  const start = query.page * query.limit;
  const shown = newestFirst.slice(start, start + query.limit);
  return [{ docs: shown }, docs.length] as const;
}

export default readerAwareCachedEventHandler(
  async (event) => {
    const query = await getValidatedQuery(event, (q) =>
      queryValidator.parse(q),
    );

    // What the `countOnly` comment above promises, enforced. These are
    // unreviewed machine claims about named people, so a caller with no user
    // is told how many there are and never what they say - whatever they
    // asked for. `readerAwareCachedEventHandler` resolves the reader before
    // the cache, so the entry this fills can only ever be served to another
    // logged out caller.
    const countOnly = query.countOnly || event.context.hasUser !== true;

    const db = getFirestore(getApp(), "koryta-pl");

    let firestoreQuery: FirebaseFirestore.Query = db.collection("extractions");

    if (query.tag) {
      firestoreQuery = firestoreQuery.where("tag", "==", query.tag);
    }

    const article = readInArticle(query);
    if (article) firestoreQuery = firestoreQuery.where(article);

    if (query.personNodeId) {
      firestoreQuery = firestoreQuery.where(
        "personNodeId",
        "==",
        query.personNodeId,
      );
    }

    if (query.reviewed !== "all") {
      firestoreQuery = firestoreQuery.where(
        "stats.votes.humanVoted",
        "==",
        query.reviewed === "yes",
      );
    }

    // Newest first, so a freshly ingested batch is what reviewers see.
    if (!article) firestoreQuery = firestoreQuery.orderBy("createdAt", "desc");

    // Count and nothing else. Returned before the page read rather than
    // alongside it, so a caller that only says how many there are never causes
    // the documents to be fetched at all.
    if (countOnly) {
      const only = await firestoreQuery.count().get();
      return { facts: [], total: only.data().count };
    }

    const [snapshot, total] = article
      ? await onePageOfArticle(firestoreQuery, query)
      : await onePage(firestoreQuery, query);

    // A fact about a removed person goes with their page, so the answer can
    // hold fewer than `limit` and `total` say. One read a person in it.
    const read = snapshot.docs.map(toExtractionFact);
    const removed = await removedPageIds(
      db,
      read.map((fact) => fact.personNodeId),
    );
    const facts = read.filter((fact) => !removed.has(fact.personNodeId ?? ""));

    if (query.groupBy === "article") {
      const articles: Record<
        string,
        { domain: string; facts: ExtractionFact[] }
      > = {};
      for (const fact of facts) {
        // One article however its facts spell the address.
        const url = normalizeUrl(fact.articleUrl);
        if (!articles[url]) {
          articles[url] = {
            domain: fact.articleDomain || "",
            facts: [],
          };
        }
        articles[url].facts.push(fact);
      }
      return { articles, total };
    }

    return { facts, total };
  },
  { maxAge: 60 },
);
