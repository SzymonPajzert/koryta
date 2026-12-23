/* eslint-disable @typescript-eslint/no-explicit-any */
// TODO remove this and fix the typing

import { z } from "zod";
import { FieldPath, getFirestore } from "firebase-admin/firestore";
import {
  dropDraftStats,
  dropSearchIndex,
  fetchNodes,
  fetchOptionsValidator,
  paginate,
} from "~~/server/utils/fetch";
import {
  buildStructuralFilterOps,
  categoryParam,
  matchedTargets,
  placeNames,
  type NodeFilterOp,
} from "~~/server/utils/nodeFilters";
import {
  isIndexError,
  ListMemo,
  readMatching,
  warnMissingIndex,
} from "~~/server/utils/nodeScan";
import {
  editorFreshCachedEventHandler,
  wantsLatest,
} from "~~/server/utils/handlers";
import { getUser } from "~~/server/utils/auth";
import { documentId } from "~~/server/utils/documentId";
import { isBlogPostNode, nodeTypes, pageIsPublic } from "~~/shared/model";
import { tableSortOptions } from "~~/shared/queryUrl";
import { defineEventHandler } from "h3";
import { logger } from "firebase-functions/logger";

const queryValidator = z.object({
  // We use generic fetch options for pagination
  ...fetchOptionsValidator.shape,

  type: z.enum(nodeTypes).optional(),
  // TODO: remove party in the future
  party: z.string().optional(),
  parties: z.union([z.string(), z.array(z.string())]).optional(),
  teryt: z.string().optional(),
  companyTeryt: z.string().optional(),
  krs: z.union([z.string(), z.array(z.string())]).optional(),
  place: z.union([z.string(), z.array(z.string())]).optional(),
  category: categoryParam,
  visibility: z.enum(["public", "private"]).optional(),
  hideVoted: z.enum(["all", "no_votes", "has_votes"]).optional(),
  currentlyEmployed: z.enum(["all", "any", "selected"]).optional(),
  minEmploymentDate: z.string().optional(),
  minVotes: z.coerce.number().optional(),
  queueTier: z.coerce.number().optional(),
  election: z.union([z.string(), z.array(z.string())]).optional(),
  electionResult: z.enum(["won", "lost"]).optional(),
  /** One page by its id, as a row like any other: what /eksploruj/nowe asks
   * for when its url names somebody the queue has moved past. */
  id: documentId.optional(),

  // Sorting parameters
  sortBy: z.string().optional(),
  sortDesc: z.enum(["true", "false"]).optional(),
});

export type Query = z.infer<typeof queryValidator>;

// We wrap the original logic in a cached handler to preserve the caching
// for endpoints that rely on the old behavior (e.g. useEntities).
//
// `editorFresh`, and both layers of cache have to give way for it to mean
// anything: the response cache here, and `fetchNodes`'s own hour-long one
// underneath. An editor who has just created a topic asks this endpoint for the
// list to pick it from, and was handed a list from before they made it.
const cachedHandler = editorFreshCachedEventHandler(async (event) => {
  const query = await getValidatedQuery(event, (query) =>
    queryValidator.parse(query),
  );
  const latest = await wantsLatest(event);

  const opts = {
    personParties: query.parties || query.party,
    bypassCache: latest,
  };

  // The typeless caller is rejected before we get here, so there is always a
  // type to fetch.
  const nodes = withoutPosts(await fetchNodes(query.type!, opts));
  return { nodes: latest ? nodes : publicNodes(nodes) };
});

/** `nodes` less the blog posts written on the site. The pickers of a source
 * list the articles from here, and what the site says cannot rest on its own
 * writing. The blog has its own list. */
function withoutPosts<N extends { type?: unknown; blog?: unknown }>(
  nodes: Record<string, N>,
): Record<string, N> {
  return Object.fromEntries(
    Object.entries(nodes).filter(([, node]) => !isBlogPostNode(node)),
  );
}

/** The pages anybody may read, as anybody may read them.
 *
 * This answered every caller with the whole collection and left it to the
 * client to hide the drafts: on 2026-10-14 `?type=person` handed a logged out
 * curl 11.4 MB, 10,904 people of whom 9,653 were unpublished and 2,657 carried
 * a party. `useEntitiesFiltering` drops the same pages in the browser, so the
 * public page draws what it always drew. Filtered here, after `fetchNodes`,
 * rather than in its query, so that its one cache entry per type goes on
 * serving both kinds of reader.
 */
function publicNodes<N extends { visibility?: boolean }>(
  nodes: Record<string, N>,
): Record<string, N> {
  return Object.fromEntries(
    Object.entries(nodes)
      .filter(([, node]) => node.visibility === true)
      .map(([id, node]) => [id, dropDraftStats(node)]),
  );
}

type NodeRow = { id: string; type?: string; [field: string]: any };

function approvedOp(approved: boolean): NodeFilterOp {
  return {
    applyFs: (q) => q.where("stats.isApproved", "==", approved),
    applyMem: (nodes) => nodes.filter((n) => n.stats?.isApproved === approved),
    fields: ["stats.isApproved"],
    name: "visibility",
    base: true,
  };
}

function humanVotedOp(voted: boolean): NodeFilterOp {
  return {
    applyFs: (q) => q.where("stats.votes.humanVoted", "==", voted),
    applyMem: (nodes) =>
      nodes.filter((n) => n.stats?.votes?.humanVoted === voted),
    fields: ["stats.votes.humanVoted"],
    name: "hideVoted",
  };
}

/** The document field a `sortBy` orders on. */
function sortFieldOf(sortBy: string, signedIn: boolean): string {
  if (sortBy === "experience") {
    return signedIn
      ? "stats.edges.all.experienceMonths"
      : "stats.edges.approved.experienceMonths";
  } else if (sortBy === "latestEmploymentStart") {
    return signedIn
      ? "stats.edges.all.latestEmploymentStart"
      : "stats.edges.approved.latestEmploymentStart";
  } else if (sortBy === "notesCount") {
    return "stats.notesCount";
  } else if (sortBy === "factsCount") {
    return "stats.factsCount";
  } else if (sortBy === "visibility") {
    return "stats.isApproved";
  } else if (sortBy.startsWith("votes.")) {
    return `stats.votes.${sortBy.split(".")[1]}`;
  }
  return sortBy;
}

function buildSortOp(
  sortBy: string,
  desc: boolean,
  signedIn: boolean,
): NodeFilterOp {
  const sortField = sortFieldOf(sortBy, signedIn);
  const direction = desc ? "desc" : "asc";
  return {
    applyFs: (q) => q.orderBy(sortField, direction),
    applyMem: (nodes) => {
      return [...nodes].sort((a, b) => {
        const getVal = (obj: any, path: string) =>
          path.split(".").reduce((o, i) => o?.[i], obj);
        const valA = getVal(a, sortField);
        const valB = getVal(b, sortField);

        if (valA === valB) return 0;
        if (valA === undefined || valA === null)
          return direction === "desc" ? 1 : -1;
        if (valB === undefined || valB === null)
          return direction === "desc" ? -1 : 1;

        const res = valA > valB ? 1 : -1;
        return direction === "desc" ? -res : res;
      });
    },
    fields: [sortField],
    name: "sort",
  };
}

function toNodeRow(doc: FirebaseFirestore.QueryDocumentSnapshot): NodeRow {
  const data = dropSearchIndex(doc.data());
  if (data.revision_id) {
    if (typeof data.revision_id.path === "string") {
      data.revision_id = data.revision_id.path;
    } else if (
      data.revision_id._path &&
      Array.isArray(data.revision_id._path.segments)
    ) {
      data.revision_id = data.revision_id._path.segments.join("/");
    }
  }
  return { id: doc.id, ...data, visibility: pageIsPublic(data) };
}

/** A page merged away keeps its document - `deleted: true`, `merged_into`,
 * see server/utils/merge.ts - so its url still resolves and the votes and
 * revisions filed against it still hang off something. `pageIsPublic` takes
 * it off the public site, and it carries no `stats.isApproved` (see
 * /api/stats/computeNodes), which keeps it out of every query on visibility.
 *
 * This catches the rest: a listing with no visibility filter, and a tombstone
 * no recount has reached yet. In memory rather than in the query because
 * Firestore cannot express it: `deleted` is absent on every other node, so
 * neither `== false` nor `!= true` matches them, and a mem-only op here would
 * push the sort and every structural filter out of their indexes - reading
 * every unpublished person to serve a page of ten. The price is that an
 * indexed page can come back a row short and `total` still counts it.
 *
 * A blog post is no row either (`withoutPosts`), at the same price. */
function isListed(node: NodeRow): boolean {
  return (
    (node as { deleted?: boolean }).deleted !== true && !isBlogPostNode(node)
  );
}

/** The page and the count straight from Firestore, a page past `DEEP_OFFSET`
 * from the ids kept in `deepIds`, or null when there is no index for the
 * query and the list has to be put together in memory. */
async function readIndexedPage(
  db: FirebaseFirestore.Firestore,
  ops: NodeFilterOp[],
  sortOp: NodeFilterOp | undefined,
  query: Query,
  deepIds: { memo: ListMemo<string>; key: string },
): Promise<{ rows: NodeRow[]; total: number } | null> {
  let fsQuery: FirebaseFirestore.Query = db.collection("nodes");
  for (const op of ops) {
    fsQuery = op.applyFs(fsQuery);
  }
  if (sortOp) {
    fsQuery = sortOp.applyFs(fsQuery);
  }
  try {
    if (query.limit && ((query.page || 1) - 1) * query.limit >= DEEP_OFFSET) {
      return await readDeepPage(db, fsQuery, ops, query, deepIds);
    }
    const [snap, countSnap] = await Promise.all([
      paginate(fsQuery, query).get(),
      fsQuery.count().get(),
    ]);
    return {
      rows: snap.docs.map(toNodeRow).filter(isListed),
      total: countSnap.data().count,
    };
  } catch (error) {
    if (!isIndexError(error)) throw error;
    warnMissingIndex("api/nodes", sortOp ? [...ops, sortOp] : ops, error);
    return null;
  }
}

/** An offset at least this deep is not asked of Firestore, which bills every
 * document an offset passes over: page 143 of the place list, 100 to a page,
 * read 14,300 documents to return 100. Readers stay far short of it. */
const DEEP_OFFSET = 1000;

/** The ids of a list, in the order its query returns them, for the pages past
 * `DEEP_OFFSET`: ten minutes for a logged-out reader, as `publicLists`, and a
 * minute for a signed-in one (decision on 2026-12-09). Ids alone, so that the
 * longest lists fit, 31,000 people and 14,000 places in December 2026. */
const deepPublicIds = new ListMemo<string>(10 * 60 * 1000, 100_000, 50);
const deepSignedInIds = new ListMemo<string>(60 * 1000, 100_000, 50);

/** A page past `DEEP_OFFSET` without the offset: the query's ids read once and
 * kept, then the page's rows read by id. The same query gives the same rows,
 * order and total as the offset read. Who is in the list can lag the memo, a
 * row cannot: one that no longer matches, a page unpublished since for one, is
 * left off, and the page comes back short. */
async function readDeepPage(
  db: FirebaseFirestore.Firestore,
  fsQuery: FirebaseFirestore.Query,
  ops: NodeFilterOp[],
  query: Query,
  { memo, key }: { memo: ListMemo<string>; key: string },
): Promise<{ rows: NodeRow[]; total: number }> {
  let ids = memo.get(key);
  if (!ids) {
    const { docs } = await fsQuery.select().get();
    ids = docs.map((doc) => doc.id);
    memo.set(key, ids);
  }
  let rows = await readRows(db, pageOf(ids, query));
  for (const op of ops) {
    rows = op.applyMem(rows);
  }
  return { rows, total: ids.length };
}

/** Public lists put together in memory, for ten minutes: the home map's
 * województwo lists are read a page at a time, and each page was a fresh read
 * of every person, 3.79M of prod's 9.7M large reads on the morning of
 * 2026-11-23. A newly published person can take that long to join a list. */
const publicLists = new ListMemo<NodeRow>(10 * 60 * 1000, 15_000);

/** Signed-in lists put together in memory, for a minute: who is in each, and
 * the fields every order the table offers sorts on, but no rows. A page is
 * read by id each time, so its rows carry the latest votes and publications;
 * who is in a list, and its order, can lag a minute (decision on 2026-12-09).
 * Read whole, szpitale was 7,783 people for each page, sort and queue step
 * on the 2026-11-28 export. */
const signedInLists = new ListMemo<NodeRow>(60 * 1000, 30_000, 100);

/** What `signedInLists` keeps of a row besides its id. */
const SIGNED_IN_SORT_FIELDS = tableSortOptions.map(({ key }) =>
  sortFieldOf(key, true),
);

const PAGING = new Set(["page", "limit", "sortBy", "sortDesc"]);

/** What a list holds, whatever page of it or order is asked. */
function listKey(query: Query): string {
  return JSON.stringify(
    Object.entries(query)
      .filter(([key]) => !PAGING.has(key))
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
  );
}

/** Every row `ops` match, read and filtered in memory. */
async function readList(
  db: FirebaseFirestore.Firestore,
  ops: NodeFilterOp[],
): Promise<NodeRow[]> {
  const { docs } = await readMatching(db, ops, { label: "api/nodes" });
  let rows = docs.map(toNodeRow);
  for (const op of ops) {
    rows = op.applyMem(rows);
  }
  return rows.filter(isListed);
}

/** The page `query` asks for, or all of `rows` without a limit. */
function pageOf<T>(rows: T[], query: Query): T[] {
  const page = query.page || 1;
  const limit = query.limit || rows.length;
  const offset = (page - 1) * limit;
  return rows.slice(offset, offset + limit);
}

/** `row` with nothing but its id and `fields`, nested as in the document, so
 * a sort op orders it as it orders the whole row. */
function keepFields(row: NodeRow, fields: string[]): NodeRow {
  const kept: NodeRow = { id: row.id };
  for (const field of fields) {
    const path = field.split(".");
    const value = path.reduce((o, key) => o?.[key], row as any);
    if (value === undefined) continue;
    let into: any = kept;
    for (const key of path.slice(0, -1)) {
      into = into[key] ??= {};
    }
    into[path[path.length - 1]!] = value;
  }
  return kept;
}

/** The documents `ids` name, in that order, as they are now, 100 to a
 * `getAll` as in `fetchNodesByIds`. One deleted or merged away since its id
 * was listed is left out. */
async function readRows(
  db: FirebaseFirestore.Firestore,
  ids: string[],
): Promise<NodeRow[]> {
  const rows: NodeRow[] = [];
  for (let i = 0; i < ids.length; i += 100) {
    const snapshots = await db.getAll(
      ...ids.slice(i, i + 100).map((id) => db.collection("nodes").doc(id)),
    );
    for (const doc of snapshots) {
      if (doc.exists) {
        rows.push(toNodeRow(doc as FirebaseFirestore.QueryDocumentSnapshot));
      }
    }
  }
  return rows.filter(isListed);
}

/** A signed-in reader's page of a list put together in memory: the list from
 * `signedInLists` while it is kept, the page's rows read afresh. Not kept: a
 * page by its id, which is one read anyway, a list asked whole, and an order
 * the memo holds no field for. */
async function readSignedInPage(
  db: FirebaseFirestore.Firestore,
  ops: NodeFilterOp[],
  sortOp: NodeFilterOp | undefined,
  query: Query,
  edgeScope: "all" | "approved",
): Promise<{ rows: NodeRow[]; total: number }> {
  const sortField = sortOp?.fields?.[0];
  const keep =
    !query.id &&
    !!query.limit &&
    (!sortField || SIGNED_IN_SORT_FIELDS.includes(sortField));
  const key = `${edgeScope}:${listKey(query)}`;

  const kept = keep ? signedInLists.get(key) : undefined;
  if (kept) {
    const ordered = sortOp ? sortOp.applyMem(kept) : kept;
    const ids = pageOf(ordered, query).map((row) => row.id);
    return { rows: await readRows(db, ids), total: kept.length };
  }

  const rows = await readList(db, ops);
  if (keep) {
    signedInLists.set(
      key,
      rows.map((row) => keepFields(row, SIGNED_IN_SORT_FIELDS)),
    );
  }
  const ordered = sortOp ? sortOp.applyMem(rows) : rows;
  return { rows: pageOf(ordered, query), total: rows.length };
}

export default defineEventHandler(async (event) => {
  const query = await getValidatedQuery(event, (q) => queryValidator.parse(q));

  // Without a type this merges all four collections into one ~16 MB response.
  // Cloud CDN will not store anything over 10 MiB, so it can never be cached
  // and every caller pays full origin egress for the entire database.
  //
  // Nothing in the app asks for it that way - every caller sets a type
  // (app/composables/entity.ts, app/components/form/EntityPicker.vue) or goes
  // through the paginated path below (app/composables/entity/listWithStats.ts).
  // Logged rather than silently rejected so that a caller we have not accounted
  // for shows up somewhere we will see it.
  if (!query.type) {
    logger.warn("[api/nodes] rejected typeless request", {
      referer: getRequestHeader(event, "referer"),
      userAgent: getRequestHeader(event, "user-agent"),
    });
    throw createError({ statusCode: 400, message: "Missing type" });
  }

  // If pagination/sorting is requested, query Firestore directly for uncached results
  if (query.limit || query.sortBy) {
    const user = await getUser(event).catch(() => null);
    const db = getFirestore("koryta-pl");

    const edgeScope = user ? "all" : "approved";
    const { ops, empty, targetIds, categoryByPlace } =
      await buildStructuralFilterOps(db, query, edgeScope);
    if (empty) {
      return { nodes: {}, total: 0 };
    }

    // First, so the missing-index fallback, which moves ops into memory from
    // the end, never trades a one-document read for the whole type.
    const id = query.id;
    if (id) {
      ops.unshift({
        applyFs: (q) => q.where(FieldPath.documentId(), "==", id),
        applyMem: (nodes) => nodes.filter((n) => n.id === id),
        name: "id",
      });
    }

    if (!user) {
      if (query.visibility === "private") {
        return { nodes: {}, total: 0 };
      }
      ops.push(approvedOp(true));
    } else if (query.visibility === "public") {
      ops.push(approvedOp(true));
    } else if (query.visibility === "private") {
      ops.push(approvedOp(false));
    }

    if (query.hideVoted === "no_votes") {
      ops.push(humanVotedOp(false));
    } else if (query.hideVoted === "has_votes") {
      ops.push(humanVotedOp(true));
    }

    const sortOp = query.sortBy
      ? buildSortOp(query.sortBy, query.sortDesc === "true", !!user)
      : undefined;

    let nodesArray: NodeRow[];
    let total: number;
    const indexed = ops.some((op) => op.memoryOnly)
      ? null
      : await readIndexedPage(db, ops, sortOp, query, {
          memo: user ? deepSignedInIds : deepPublicIds,
          key: `${query.sortBy ?? ""}|${query.sortDesc ?? ""}|${listKey(query)}`,
        });
    if (indexed) {
      ({ rows: nodesArray, total } = indexed);
    } else if (user) {
      ({ rows: nodesArray, total } = await readSignedInPage(
        db,
        ops,
        sortOp,
        query,
        edgeScope,
      ));
    } else {
      let rows = publicLists.get(listKey(query));
      if (!rows) {
        rows = await readList(db, ops);
        publicLists.set(listKey(query), rows);
      }
      total = rows.length;
      nodesArray = pageOf(sortOp ? sortOp.applyMem(rows) : rows, query);
    }

    const nodesRecord: Record<string, unknown> = {};
    for (const node of nodesArray) {
      // Published pages only, by the filter above, and still not their
      // unpublished relations - see `dropDraftStats`.
      nodesRecord[node.id] = user ? node : dropDraftStats(node);
    }

    // Only beside a company or region filter, and only for the page being
    // returned: which employers and regions put each row here, so the table
    // can mark them, and the names of the companies among them, for a row
    // that reached one only through the company it works for. Present but
    // empty means the filters are set and nothing the rows hold matched them.
    // With a category, also the one each of those companies is here for,
    // which is the icon it gets in the row.
    if (targetIds) {
      const matched = matchedTargets(
        nodesArray,
        targetIds,
        edgeScope,
        query.currentlyEmployed,
      );
      const matchedIds = [...new Set(Object.values(matched).flat())];
      return {
        nodes: nodesRecord,
        total,
        matched,
        matchedPlaces: await placeNames(db, matchedIds, !!user),
        matchedCategories:
          categoryByPlace &&
          Object.fromEntries(
            matchedIds
              .filter((id) => id in categoryByPlace)
              .map((id) => [id, categoryByPlace[id]]),
          ),
      };
    }

    return { nodes: nodesRecord, total };
  }

  // Fallback to the original cached behavior if no limit/sortBy is provided
  return cachedHandler(event);
});
