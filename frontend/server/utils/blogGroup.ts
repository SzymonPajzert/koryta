import type {
  DocumentReference,
  Firestore,
  QueryDocumentSnapshot,
  WriteBatch,
} from "firebase-admin/firestore";
import { createError } from "h3";
import {
  GROUP_MERGE_HOPS,
  buildBlogGroup,
  groupShows,
  survivorOf,
  type BlogGroup,
  type GroupEdgeRow,
  type GroupNodeRow,
} from "~~/shared/blogGroup";
import { BLOG_GROUP_MAX, memberRefId } from "~~/shared/blogMembers";
import { CONTENT_CHANGED_AT } from "~~/shared/lastmod";
import { approvedRevisionId, pageIsPublic } from "~~/shared/model";
import { articleEdgesByFarEnd, MENTIONS } from "./articleEdges";
import { recordAudit } from "./audit";
import { dropCachedResponses } from "./cachedResponses";
import {
  EDGE_PUBLISH_CHUNK,
  edgeRevisionsForMany,
  publishEdgeInBatch,
} from "./edgePublication";
import { resolveMergedNode } from "./merge";
import { chunksOf, inParallel } from "./parallel";
import { createRevisionTransaction, withoutInternalFields } from "./revisions";

/** What the group reads of each document: never a whole one, whose `stats`
 * and search line describe drafts. */
const EDGE_FIELDS = [
  "source",
  "target",
  "type",
  "name",
  "published",
  "deleted",
];
const JOB_FIELDS = [...EDGE_FIELDS, "start_date", "end_date"];
const PERSON_FIELDS = [
  "type",
  "name",
  "parties",
  "mainParty",
  "connectedParties",
  "published",
  "deleted",
  "merged_into",
];
const COMPANY_FIELDS = [
  "type",
  "name",
  "published",
  "deleted",
  "merged_into",
  "isPublic",
  "supervisoryBody",
  "supervisoryOrgan",
];
/** A page is read once, so the ends of a connection are read for both: a
 * legacy one can end at a company that is also a job's. */
const CONNECTION_END_FIELDS = [
  ...new Set([...PERSON_FIELDS, ...COMPANY_FIELDS]),
];

/** Firestore's ceiling on the values of an `in`. */
const IN_CHUNK = 30;
/** Ids one `getAll` reads. */
const GET_ALL_CHUNK = 100;
/** Requests in flight at once. */
const IN_PARALLEL = 8;
/** Members one batch changes: each is at most three writes (the edge, its
 * revision, an audit row), against Firestore's 500 a batch. */
const CHANGE_CHUNK = 150;

/** The audit reason of a member taken out of a group. */
const REMOVED = "Usunięte z grupy wpisu.";

const isId = (id: unknown): id is string => typeof id === "string" && id !== "";

const compareIds = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** `type` edges with one of `ids` at one of `ends`, 30 ids a query on the
 * (source, type) and (target, type) indexes. */
async function typedEdges(
  db: Firestore,
  ids: readonly string[],
  type: string,
  ends: readonly ("source" | "target")[],
  fields: readonly string[],
): Promise<GroupEdgeRow[]> {
  const found = new Map<string, GroupEdgeRow>();
  const queries = chunksOf(ids, IN_CHUNK).flatMap((chunk) =>
    ends.map((end) => ({ chunk, end })),
  );
  await inParallel(queries, IN_PARALLEL, async ({ chunk, end }) => {
    const snapshot = await db
      .collection("edges")
      .where(end, "in", chunk)
      .where("type", "==", type)
      .select(...fields)
      .get();
    for (const doc of snapshot.docs) {
      found.set(doc.id, { ...(doc.data() as GroupEdgeRow), id: doc.id });
    }
  });
  return [...found.values()].sort((a, b) => compareIds(a.id, b.id));
}

/** The pages at `ids` and the pages they were merged into, into `nodes`. */
async function readNodes(
  db: Firestore,
  ids: Iterable<string>,
  fields: readonly string[],
  nodes: Map<string, GroupNodeRow>,
): Promise<void> {
  let wanted = [...new Set(ids)].filter((id) => !nodes.has(id));
  for (let hop = 0; wanted.length > 0 && hop <= GROUP_MERGE_HOPS; hop++) {
    const next = new Set<string>();
    await inParallel(
      chunksOf(wanted, GET_ALL_CHUNK),
      IN_PARALLEL,
      async (chunk) => {
        const snapshots = await db.getAll(
          ...chunk.map((id) => db.collection("nodes").doc(id)),
          { fieldMask: [...fields] },
        );
        for (const snapshot of snapshots) {
          if (!snapshot.exists) continue;
          const data = (snapshot.data() ?? {}) as GroupNodeRow;
          nodes.set(snapshot.id, data);
          if (isId(data.merged_into)) next.add(data.merged_into);
        }
      },
    );
    wanted = [...next].filter((id) => !nodes.has(id));
  }
}

/** The group of post `postId`, as a reader is shown it.
 *
 * Six typed, masked reads, each narrowed by the one before it: the post's
 * memberships, the members' pages, their connections, the people at the far
 * end, those people's jobs, the companies of the jobs. For the public answer
 * what a logged out reader is not shown is dropped before the next hop is
 * read, so a draft costs nothing past it. Never `fetchEdgesClose` or the local
 * graph: they read every edge of every member, about 1,100 for the MPs alone,
 * most of them candidacies. */
export async function computeBlogGroup(
  db: Firestore,
  postId: string,
  { includeDrafts }: { includeDrafts: boolean },
): Promise<BlogGroup> {
  const shows = groupShows(includeDrafts);
  const nodes = new Map<string, GroupNodeRow>();
  const survivor = (id: unknown) => (isId(id) ? survivorOf(nodes, id) : "");
  const shownPerson = (id: string) => {
    const node = nodes.get(id);
    return node?.type === "person" && shows(node);
  };

  const memberships = (
    await typedEdges(
      db,
      [postId],
      "mentions",
      ["source", "target"],
      EDGE_FIELDS,
    )
  ).filter(shows);
  const far = memberships
    .map((edge) => (edge.source === postId ? edge.target : edge.source))
    .filter((id): id is string => isId(id) && id !== postId);
  await readNodes(db, far, PERSON_FIELDS, nodes);
  const members = new Set(far.map(survivor).filter(shownPerson));
  // An edge may still name a page merged into a member's.
  const memberKeys = [
    ...new Set([...members, ...far.filter((id) => members.has(survivor(id)))]),
  ];

  const connections = (
    await typedEdges(
      db,
      memberKeys,
      "connection",
      ["source", "target"],
      EDGE_FIELDS,
    )
  ).filter(shows);
  await readNodes(
    db,
    connections.flatMap((edge) => [edge.source, edge.target]).filter(isId),
    CONNECTION_END_FIELDS,
    nodes,
  );
  const connectedKeys = new Set<string>();
  for (const edge of connections) {
    const ends = [edge.source, edge.target].filter(isId);
    const [a, b] = ends.map(survivor);
    if (ends.length !== 2 || !a || !b || a === b) continue;
    if (!shownPerson(a) || !shownPerson(b)) continue;
    ends.forEach((id, at) => {
      const other = [b, a][at]!;
      if (members.has(other)) connectedKeys.add(id).add(survivor(id));
    });
  }

  const jobs = (
    await typedEdges(db, [...connectedKeys], "employed", ["source"], JOB_FIELDS)
  ).filter(shows);
  await readNodes(
    db,
    jobs.map((edge) => edge.target).filter(isId),
    COMPANY_FIELDS,
    nodes,
  );

  return buildBlogGroup(
    { postId, memberships, connections, jobs, nodes },
    { includeDrafts },
  );
}

/** The group as the editor sees it: everybody, drafts flagged, and how many a
 * logged out reader sees. */
export type BlogGroupAdmin = {
  view: BlogGroup;
  counts: {
    total: number;
    /** Shown to a logged out reader. */
    public: number;
    /** A draft membership of a public page, on a live post: what „Opublikuj
     * gotowych” puts live. */
    ready: number;
    /** Waiting for their own page to be published. */
    waiting: number;
  };
};

export async function blogGroupAdmin(
  db: Firestore,
  postId: string,
  postLive: boolean,
): Promise<BlogGroupAdmin> {
  const view = await computeBlogGroup(db, postId, { includeDrafts: true });
  const { members } = view;
  return {
    view,
    counts: {
      total: members.length,
      public: members.filter((m) => !m.draft && !m.person.draft).length,
      ready: postLive
        ? members.filter((m) => m.draft && !m.person.draft).length
        : 0,
      waiting: members.filter((m) => m.person.draft).length,
    },
  };
}

/** Who to add, by an id or a page's address, and with which label: absent
 * keeps a member's label, null or "" clears it. Who to take out, by id. */
export type BlogGroupChange = {
  add?: { ref: string; label?: string | null }[];
  remove?: string[];
};

/** What a change did, person by person. */
export type BlogGroupChanged = {
  added: string[];
  relabeled: string[];
  unchanged: string[];
  removed: string[];
  /** Added and put live at once: the post and their page are both live. */
  published: string[];
  unresolved: { ref: string; reason: string }[];
};

type Member = QueryDocumentSnapshot;

/** The copy of a membership that speaks for it: the published one, then the
 * post's own (post -> person), then the lowest id. */
function preferredCopy(docs: readonly Member[], postId: string): Member {
  return [...docs].sort(
    (a, b) =>
      Number(pageIsPublic(b.data())) - Number(pageIsPublic(a.data())) ||
      Number(b.data().source === postId) - Number(a.data().source === postId) ||
      compareIds(a.id, b.id),
  )[0]!;
}

/** The post's live memberships by the surviving page at their far end, as
 * the group shows them: an edge may still name a page merged into a
 * member's. With the pages read, the merged-away ones included. */
async function membershipsBySurvivor(db: Firestore, postId: string) {
  const byFar = await articleEdgesByFarEnd(db, postId, MENTIONS);
  const nodes = new Map<string, GroupNodeRow>();
  await readNodes(db, byFar.keys(), PERSON_FIELDS, nodes);
  const existing = new Map<string, Member[]>();
  for (const [far, docs] of byFar) {
    const at = survivorOf(nodes, far);
    existing.set(at, [...(existing.get(at) ?? []), ...docs]);
  }
  return { existing, nodes };
}

/** The people `refs` name, by their surviving pages, with what could not be
 * read and why. */
async function resolveMembers(
  db: Firestore,
  refs: readonly { ref: string; label?: string | null }[],
  changed: BlogGroupChanged,
): Promise<Map<string, { label?: string | null; live: boolean }>> {
  const named = refs.flatMap(({ ref, label }) => {
    const id = memberRefId(ref);
    if (id) return [{ ref, label, id }];
    changed.unresolved.push({ ref, reason: "nie rozpoznano adresu" });
    return [];
  });
  const pages = new Map<string, Record<string, unknown> | undefined>();
  for (const chunk of chunksOf([...new Set(named.map((n) => n.id))], 100)) {
    const snapshots = await db.getAll(
      ...chunk.map((id) => db.collection("nodes").doc(id)),
      { fieldMask: PERSON_FIELDS },
    );
    for (const snapshot of snapshots) pages.set(snapshot.id, snapshot.data());
  }

  const people = new Map<string, { label?: string | null; live: boolean }>();
  for (const { ref, label, id } of named) {
    let at = id;
    let page = pages.get(id);
    if (page && isId(page.merged_into)) {
      const resolved = await resolveMergedNode(db, id);
      at = resolved.id;
      page = resolved.snapshot?.data();
    }
    const reason = !page
      ? "nie ma takiej strony"
      : page.type !== "person"
        ? "to nie osoba"
        : page.deleted === true
          ? "strona usunięta"
          : null;
    if (reason) changed.unresolved.push({ ref, reason });
    else if (!people.has(at)) {
      people.set(at, { label, live: pageIsPublic(page ?? {}) });
    }
  }
  return people;
}

/** Adds people to a post's group and takes them out of it.
 *
 * A membership is a `mentions` edge from the post to the person, at a random
 * id, never a second live copy for a pair however it was first written. The
 * admin's change is the review, so it is written approved, and published at
 * once where the post and the page are both live. A removal is a soft delete,
 * as on /api/edges/delete. Committed 150 members a batch: not atomic across
 * batches, but sending the same change again finishes it. */
export async function changeBlogGroup(
  db: Firestore,
  user: { uid: string },
  post: { id: string; live: boolean },
  change: BlogGroupChange,
): Promise<BlogGroupChanged> {
  const changed: BlogGroupChanged = {
    added: [],
    relabeled: [],
    unchanged: [],
    removed: [],
    published: [],
    unresolved: [],
  };
  const [people, { existing, nodes }] = await Promise.all([
    resolveMembers(db, change.add ?? [], changed),
    membershipsBySurvivor(db, post.id),
  ]);
  const remove = new Set(
    (change.remove ?? []).map((id) => survivorOf(nodes, id)),
  );

  const writes: ((batch: WriteBatch) => void)[] = [];
  let publicChange = false;
  for (const [id, { label, live }] of people) {
    if (remove.has(id)) continue;
    const wanted = label === undefined ? undefined : label || null;
    const docs = existing.get(id);
    if (docs?.length) {
      const copy = preferredCopy(docs, post.id);
      const stored = copy.data();
      const current =
        typeof stored.name === "string" && stored.name.trim()
          ? stored.name.trim()
          : null;
      if (wanted === undefined || wanted === current) {
        changed.unchanged.push(id);
        continue;
      }
      const { name: _name, ...fields } = withoutInternalFields(stored);
      writes.push((batch) =>
        createRevisionTransaction(
          db,
          batch,
          user,
          copy.ref,
          { ...fields, ...(wanted ? { name: wanted } : {}) },
          { approve: true, stored, published: stored.published === true },
        ),
      );
      publicChange ||= pageIsPublic(stored);
      changed.relabeled.push(id);
      continue;
    }
    const published = post.live && live;
    const ref = db.collection("edges").doc();
    writes.push((batch) => {
      const { revisionRef } = createRevisionTransaction(
        db,
        batch,
        user,
        ref,
        {
          source: post.id,
          target: id,
          type: "mentions",
          ...(wanted ? { name: wanted } : {}),
        },
        { approve: true, published },
      );
      if (published) {
        recordAudit(
          db,
          {
            action: "publish",
            collection: "edges",
            target_id: ref.id,
            revision_id: revisionRef.id,
            user: user.uid,
          },
          batch,
        );
      }
    });
    changed.added.push(id);
    if (published) changed.published.push(id);
    publicChange ||= published;
  }

  for (const id of remove) {
    const docs = existing.get(id) ?? [];
    for (const doc of docs) {
      // Owned by the document, so withheld from `stored` for the revision to
      // state; see /api/edges/delete.
      const {
        deleted: _wasDeleted,
        delete_reason: _oldReason,
        ...stored
      } = doc.data();
      writes.push((batch) => {
        const { revisionRef } = createRevisionTransaction(
          db,
          batch,
          user,
          doc.ref,
          {
            ...withoutInternalFields(doc.data()),
            deleted: true,
            delete_reason: REMOVED,
          },
          { stored, approve: true, published: false },
        );
        recordAudit(
          db,
          {
            action: "delete",
            collection: "edges",
            target_id: doc.id,
            revision_id: revisionRef.id,
            user: user.uid,
            reason: REMOVED,
          },
          batch,
        );
      });
      publicChange ||= pageIsPublic(doc.data());
    }
    if (docs.length) changed.removed.push(id);
  }

  const after = existing.size + changed.added.length - changed.removed.length;
  if (after > BLOG_GROUP_MAX) {
    throw createError({
      statusCode: 400,
      message: `Grupa może mieć najwyżej ${BLOG_GROUP_MAX} osób.`,
    });
  }
  await commitInChunks(db, writes, CHANGE_CHUNK, () =>
    publicChange ? db.collection("nodes").doc(post.id) : null,
  );
  return changed;
}

/** Runs `writes` in batches of `size`. The post `stampOf` names is dated in
 * the last one: a public change moves its `content_changed_at`, which every
 * instance's stored answer is keyed on. */
async function commitInChunks(
  db: Firestore,
  writes: readonly ((batch: WriteBatch) => void)[],
  size: number,
  stampOf: () => DocumentReference | null,
): Promise<void> {
  if (writes.length === 0) return;
  const chunks = chunksOf(writes, size);
  for (const [at, chunk] of chunks.entries()) {
    const batch = db.batch();
    for (const write of chunk) write(batch);
    const post = at === chunks.length - 1 ? stampOf() : null;
    if (post) {
      batch.update(post, { [CONTENT_CHANGED_AT]: new Date().toISOString() });
    }
    await batch.commit();
  }
  await dropCachedResponses("nitro:handlers:blog", "nitro:routes");
}

/** Puts live the draft memberships of public pages, on a live post: what
 * publishing the post does, and „Opublikuj gotowych” later, for pages
 * published since. One copy a member, and none where one is live already.
 * Returns who went live. */
export async function publishReadyBlogMembers(
  db: Firestore,
  user: { uid: string },
  postId: string,
): Promise<string[]> {
  const { existing, nodes } = await membershipsBySurvivor(db, postId);
  const ready = [...existing]
    .filter(([id, docs]) => {
      const page = nodes.get(id);
      return (
        page?.type === "person" &&
        pageIsPublic(page) &&
        !docs.some((doc) => pageIsPublic(doc.data()))
      );
    })
    .map(([id, docs]) => ({ id, doc: preferredCopy(docs, postId) }));
  if (ready.length === 0) return [];

  // Blog-written edges always point at their revision; older ones may not.
  const revisions = await edgeRevisionsForMany(
    db,
    ready
      .filter(({ doc }) => !approvedRevisionId(doc.data().revision_id))
      .map(({ doc }) => doc.id),
  );
  await commitInChunks(
    db,
    ready.map(
      ({ doc }) =>
        (batch: WriteBatch) =>
          publishEdgeInBatch(
            db,
            batch,
            doc.ref,
            doc.data(),
            revisions.get(doc.id) ?? [],
            user,
          ),
    ),
    EDGE_PUBLISH_CHUNK,
    () => db.collection("nodes").doc(postId),
  );
  return ready.map(({ id }) => id);
}
