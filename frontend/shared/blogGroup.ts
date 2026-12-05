/**
 * A blog post's group, as its `::group` embed draws it: the people the post's
 * `mentions` edges name, the people a `connection` edge ties to each of them,
 * and for each of those one job to show.
 *
 * Every rule about what a reader may see lives here and only here.
 * server/utils/blogGroup.ts prunes its reads by the same rules to save them,
 * but the answer is always what `buildBlogGroup` makes of what was read, so a
 * read that pruned too little still cannot hand the public a draft.
 */
import { displayRole } from "./companyBodies";
import { partyFieldsOf } from "./mainParty";
import { pageIsPublic } from "./model";
import { withoutRedundantRoleless } from "./rolelessSpells";
import { generateEntityUrl } from "./slugs";
import { isCurrentPost } from "./stats";

/** The most connections one member carries, best first. `connectionCount`
 * says how many there are in all. */
export const GROUP_CONNECTIONS_SHOWN = 50;

/** How many `merged_into` links are followed to a surviving page. Merges are
 * resolved as they happen, so a chain is rare and a cycle is a bug. */
export const GROUP_MERGE_HOPS = 3;

/** `draft` flags appear only on an answer that includes drafts. */
export type GroupPerson = {
  id: string;
  name: string;
  url: string;
  /** With `mainParty` and `connectedParties`, for `listedChips`: a list draws
   * a person's main party alone (decision on 2026-11-28). */
  parties: string[];
  mainParty?: string;
  connectedParties?: string[];
  /** The page is not public. */
  draft?: true;
};

export type GroupCompany = {
  id: string;
  name: string;
  url: string;
  /** Owned by the public sector (`Company.isPublic`), not whether the page
   * is published. */
  isPublic: boolean;
  draft?: true;
};

export type GroupJob = {
  edgeId: string;
  /** As the company's own organs name it (`displayRole`). */
  role: string | null;
  company: GroupCompany;
  /** RRRR-MM-DD, or as much of it as was recorded. */
  start: string | null;
  end: string | null;
  /** Held at `computedAt`, by `isCurrentPost`. */
  current: boolean;
  /** The edge is not published. */
  draft?: true;
};

export type GroupConnection = {
  person: GroupPerson;
  /** The connection edges' words, as written: which way one reads is not
   * settled, so it is never made into a sentence. */
  relation: string | null;
  job: GroupJob | null;
  /** No edge of the pair is published, or `relation` holds a word only an
   * unpublished edge says. */
  draft?: true;
};

export type GroupMember = {
  person: GroupPerson;
  label: string | null;
  connectionCount: number;
  /** Best first, at most `GROUP_CONNECTIONS_SHOWN`. */
  connections: GroupConnection[];
  /** No membership edge is published. */
  draft?: true;
};

export type BlogGroupTotals = {
  members: number;
  withConnections: number;
  /** Distinct people: one tied to two members counts once. */
  connectedPeople: number;
};

export type BlogGroup = {
  /** Most connections first, then by name. Ranked here because the server's
   * and the browser's Polish collation need not agree, and a list sorted
   * twice would then fail to hydrate: the client only filters. Members with
   * no connection come last. */
  members: GroupMember[];
  totals: BlogGroupTotals;
  computedAt: string;
  includesDrafts: boolean;
};

/** An edge as far as the group reads it. */
export type GroupEdgeRow = {
  id: string;
  source?: unknown;
  target?: unknown;
  type?: unknown;
  name?: unknown;
  published?: unknown;
  deleted?: unknown;
  start_date?: unknown;
  end_date?: unknown;
};

/** A page as far as the group reads it: a person or a company. */
export type GroupNodeRow = {
  type?: unknown;
  name?: unknown;
  parties?: unknown;
  mainParty?: unknown;
  connectedParties?: unknown;
  published?: unknown;
  deleted?: unknown;
  merged_into?: unknown;
  isPublic?: unknown;
  supervisoryBody?: unknown;
  supervisoryOrgan?: unknown;
};

export type BlogGroupInputs = {
  postId: string;
  /** The post's `mentions` edges, either way round. */
  memberships: readonly GroupEdgeRow[];
  /** `connection` edges with a member at an end. */
  connections: readonly GroupEdgeRow[];
  /** `employed` edges of the people tied to members. */
  jobs: readonly GroupEdgeRow[];
  /** Every page read, by id, the merged-away ones included. */
  nodes: ReadonlyMap<string, GroupNodeRow>;
};

/** Whether a reader is shown a page or an edge: a signed-in reader anything
 * not removed, anybody else only what is published (decision on
 * 2026-12-05). */
export function groupShows(includeDrafts: boolean) {
  return (row: { published?: unknown; deleted?: unknown }): boolean =>
    includeDrafts ? row.deleted !== true : pageIsPublic(row);
}

/** The page `id` was merged into, at the end of its `merged_into` chain. */
export function survivorOf(
  nodes: ReadonlyMap<string, { merged_into?: unknown }>,
  id: string,
): string {
  let current = id;
  const seen = new Set([id]);
  for (let hop = 0; hop < GROUP_MERGE_HOPS; hop++) {
    const next = nodes.get(current)?.merged_into;
    if (typeof next !== "string" || !next || seen.has(next)) break;
    seen.add(next);
    current = next;
  }
  return current;
}

const compareIds = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

const text = (value: unknown) =>
  typeof value === "string" ? value.trim().replace(/\s+/g, " ") : "";

/** As much of a stored date as was recorded: „2024-01-15”, „2024”. */
function dayOf(value: unknown): string | null {
  return typeof value === "string"
    ? (/^\d{4}(?:-\d{2}){0,2}/.exec(value.trim())?.[0] ?? null)
    : null;
}

/** 0 for a post held now at a company the public sector owns, 1 for any
 * other (decision on 2026-12-05). */
const jobTier = (job: GroupJob) =>
  job.current && job.company.isPublic ? 0 : 1;

/** Newest start first, undated last; then a post still held before one that
 * ended. */
function byRecency(a: GroupJob, b: GroupJob): number {
  if (a.start !== b.start) {
    if (a.start === null) return 1;
    if (b.start === null) return -1;
    return a.start < b.start ? 1 : -1;
  }
  return Number(b.current) - Number(a.current);
}

/** The order of one person's jobs, the one to show first. */
export function compareJobs(a: GroupJob, b: GroupJob): number {
  return (
    jobTier(a) - jobTier(b) || byRecency(a, b) || compareIds(a.edgeId, b.edgeId)
  );
}

/** The job to show beside a person: a post held now at a public company,
 * newest first; failing that, the newest post they had at all. */
export function bestJob(jobs: readonly GroupJob[]): GroupJob | null {
  return [...jobs].sort(compareJobs)[0] ?? null;
}

const connectionTier = (connection: GroupConnection) =>
  connection.job ? jobTier(connection.job) : 2;

/** A member's connections, best first: by their best job, as `compareJobs`
 * ranks jobs, then the people with none; then by name. */
export function compareConnections(
  a: GroupConnection,
  b: GroupConnection,
): number {
  return (
    connectionTier(a) - connectionTier(b) ||
    (a.job && b.job ? byRecency(a.job, b.job) : 0) ||
    a.person.name.localeCompare(b.person.name, "pl") ||
    compareIds(a.person.id, b.person.id)
  );
}

/** Most connections first, then by name. */
export function compareMembers(a: GroupMember, b: GroupMember): number {
  return (
    b.connectionCount - a.connectionCount ||
    a.person.name.localeCompare(b.person.name, "pl") ||
    compareIds(a.person.id, b.person.id)
  );
}

/** Published edges first, then by id: the copy that speaks for a pair. */
const publishedFirst = (a: GroupEdgeRow, b: GroupEdgeRow) =>
  Number(pageIsPublic(b)) - Number(pageIsPublic(a)) || compareIds(a.id, b.id);

/** The totals of part of a group, from its members as served:
 * `connectedPeople` counts the connections each lists, all of them below
 * `GROUP_CONNECTIONS_SHOWN`. */
export function groupTotals(members: readonly GroupMember[]): BlogGroupTotals {
  const people = new Set<string>();
  for (const member of members) {
    for (const connection of member.connections) {
      people.add(connection.person.id);
    }
  }
  return {
    members: members.length,
    withConnections: members.filter((member) => member.connectionCount > 0)
      .length,
    connectedPeople: people.size,
  };
}

/** The group a reader is shown, built field by field from what was read:
 * never a whole document, its stats or its search line. */
export function buildBlogGroup(
  inputs: BlogGroupInputs,
  { includeDrafts, now = new Date() }: { includeDrafts: boolean; now?: Date },
): BlogGroup {
  const { postId, nodes } = inputs;
  const shows = groupShows(includeDrafts);
  const draft = (row: { published?: unknown; deleted?: unknown }) =>
    includeDrafts && !pageIsPublic(row) ? { draft: true as const } : {};

  const people = new Map<string, GroupPerson | null>();
  /** The person at `id`'s surviving page, if the reader is shown them. */
  const personAt = (id: unknown): GroupPerson | null => {
    if (typeof id !== "string" || !id) return null;
    const at = survivorOf(nodes, id);
    if (!people.has(at)) {
      const node = nodes.get(at);
      const name = text(node?.name);
      people.set(
        at,
        node && node.type === "person" && name && shows(node)
          ? {
              id: at,
              name,
              url: generateEntityUrl("person", at, name),
              ...partyFieldsOf(node),
              ...draft(node),
            }
          : null,
      );
    }
    return people.get(at) ?? null;
  };

  const companies = new Map<
    string,
    { company: GroupCompany; node: GroupNodeRow } | null
  >();
  const companyAt = (id: unknown) => {
    if (typeof id !== "string" || !id) return null;
    const at = survivorOf(nodes, id);
    if (!companies.has(at)) {
      const node = nodes.get(at);
      const name = text(node?.name);
      companies.set(
        at,
        node && node.type === "place" && name && shows(node)
          ? {
              node,
              company: {
                id: at,
                name,
                url: generateEntityUrl("place", at, name),
                isPublic: node.isPublic === true,
                ...draft(node),
              },
            }
          : null,
      );
    }
    return companies.get(at) ?? null;
  };

  // Members: one per surviving page, however many edges name them.
  const memberships = new Map<
    string,
    { person: GroupPerson; edges: GroupEdgeRow[] }
  >();
  for (const edge of inputs.memberships) {
    if (edge.type !== "mentions" || !shows(edge)) continue;
    const far =
      edge.source === postId
        ? edge.target
        : edge.target === postId
          ? edge.source
          : undefined;
    const person = far === postId ? null : personAt(far);
    if (!person) continue;
    const held = memberships.get(person.id);
    if (held) held.edges.push(edge);
    else memberships.set(person.id, { person, edges: [edge] });
  }

  // Connections: per member, per person tied to them, every edge saying so.
  const pairs = new Map<
    string,
    Map<string, { person: GroupPerson; edges: GroupEdgeRow[] }>
  >();
  for (const edge of inputs.connections) {
    if (edge.type !== "connection" || !shows(edge)) continue;
    const a = personAt(edge.source);
    const b = personAt(edge.target);
    if (!a || !b || a.id === b.id) continue;
    for (const [member, other] of [
      [a, b],
      [b, a],
    ] as const) {
      if (!memberships.has(member.id)) continue;
      let tied = pairs.get(member.id);
      if (!tied) pairs.set(member.id, (tied = new Map()));
      const pair = tied.get(other.id);
      if (pair) pair.edges.push(edge);
      else tied.set(other.id, { person: other, edges: [edge] });
    }
  }

  // Jobs, by the surviving page of the person who holds them.
  const held = new Map<
    string,
    { edge: GroupEdgeRow; company: GroupCompany; node: GroupNodeRow }[]
  >();
  for (const edge of inputs.jobs) {
    if (edge.type !== "employed" || !shows(edge)) continue;
    if (typeof edge.source !== "string" || !edge.source) continue;
    const at = companyAt(edge.target);
    if (!at) continue;
    const personId = survivorOf(nodes, edge.source);
    const list = held.get(personId);
    const item = { edge, ...at };
    if (list) list.push(item);
    else held.set(personId, [item]);
  }
  const best = new Map<string, GroupJob | null>();
  const bestJobOf = (personId: string): GroupJob | null => {
    if (!best.has(personId)) {
      const items = withoutRedundantRoleless(
        held.get(personId) ?? [],
        (item) => ({
          personId,
          companyId: item.company.id,
          role: text(item.edge.name) || null,
          start: dayOf(item.edge.start_date),
          end: dayOf(item.edge.end_date),
        }),
      );
      best.set(
        personId,
        bestJob(
          items.map(({ edge, company, node }) => {
            const end =
              typeof edge.end_date === "string" ? edge.end_date : null;
            return {
              edgeId: edge.id,
              role:
                displayRole(text(edge.name), {
                  supervisoryBody:
                    typeof node.supervisoryBody === "string"
                      ? node.supervisoryBody
                      : undefined,
                  supervisoryOrgan:
                    typeof node.supervisoryOrgan === "string"
                      ? node.supervisoryOrgan
                      : undefined,
                }) ?? null,
              company,
              start: dayOf(edge.start_date),
              end: dayOf(end),
              current: isCurrentPost({ type: "employed", end_date: end }),
              ...draft(edge),
            };
          }),
        ),
      );
    }
    return best.get(personId) ?? null;
  };

  const connectedPeople = new Set<string>();
  const members: GroupMember[] = [...memberships.values()].map(
    ({ person, edges }) => {
      const connections = [...(pairs.get(person.id)?.values() ?? [])]
        .map((pair): GroupConnection => {
          connectedPeople.add(pair.person.id);
          const words = [
            ...new Set(
              pair.edges.sort(publishedFirst).map((e) => text(e.name)),
            ),
          ].filter(Boolean);
          // A word no published edge says is a draft's, and marked as one
          // (decision on 2026-12-05).
          const said = new Set(
            pair.edges.filter(pageIsPublic).map((e) => text(e.name)),
          );
          const unpublished =
            said.size === 0 || words.some((word) => !said.has(word));
          return {
            person: pair.person,
            relation: words.length ? words.join(", ") : null,
            job: bestJobOf(pair.person.id),
            ...(includeDrafts && unpublished ? { draft: true as const } : {}),
          };
        })
        .sort(compareConnections);
      const label =
        [...edges]
          .sort(publishedFirst)
          .map((edge) => text(edge.name))
          .find(Boolean) ?? null;
      return {
        person,
        label,
        connectionCount: connections.length,
        connections: connections.slice(0, GROUP_CONNECTIONS_SHOWN),
        ...(includeDrafts && !edges.some(pageIsPublic)
          ? { draft: true as const }
          : {}),
      };
    },
  );
  members.sort(compareMembers);

  return {
    members,
    totals: {
      members: members.length,
      withConnections: members.filter((member) => member.connectionCount > 0)
        .length,
      connectedPeople: connectedPeople.size,
    },
    computedAt: now.toISOString(),
    includesDrafts: includeDrafts,
  };
}
