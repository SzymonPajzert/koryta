import type { TraversePolicy, Edge, Node, NodeStats } from "./model";
import { SPLIT } from "./model";
import type {
  Person,
  Company,
  Edge as DBEdge,
  EdgeType,
  Region,
} from "../model";
import { isFormerOwner, isSmallStake, ownedUntil } from "../ownership";
import { personNode, companyNode, regionNode } from "./nodes";

export interface GraphLayout {
  edges: Edge[];
  nodeGroups: ReturnType<typeof getNodeGroups>;
  nodes: Record<string, Node & { stats: NodeStats }>;
  /** How many nodes at the outer ring the budget left out, so the canvas can
   * say so. A graph that silently stops at twenty eight names reads as the
   * whole truth about somebody. */
  omitted?: number;
}

export function getNodeGroups(
  nodesNoStats: Record<string, Node>,
  edges: ReturnType<typeof getEdges>,
  people: Record<string, Person>,
  companies: Record<string, Company>,
  regions: Record<string, Region>,
) {
  // Two states per node, as TraverseState, each with the states it leads to.
  // Maps and sets, where digraph-js copied every vertex id to add one and
  // checked each visit against an array: quadratic in the nodes, and 46 s of
  // /api/stats/computeNodes on the 2026-11-18 export.
  const adjacent = new Map<string, string[]>();
  const linked = new Map<string, Set<string>>();
  for (const key of Object.keys(nodesNoStats)) {
    adjacent.set(key + SPLIT + "active", []);
    adjacent.set(key + SPLIT + "dead_end", []);
  }
  // As DiGraph.addEdge: no loop, no second copy, and both ends known.
  const addEdge = (from: string, to: string) => {
    const next = adjacent.get(from);
    if (from === to || !next || !adjacent.has(to)) return;
    let seen = linked.get(from);
    if (!seen) linked.set(from, (seen = new Set()));
    if (seen.has(to)) return;
    seen.add(to);
    next.push(to);
  };

  edges.forEach((edge: Edge) => {
    if (!edge.traverse) {
      return;
    }
    // If the edge should spread the node group, either map it to active node or dead_end
    // Only active states have out-edges.
    if (edge.traverse.forward) {
      addEdge(
        edge.source + SPLIT + "active",
        edge.target + SPLIT + edge.traverse.forward,
      );
    }
    if (edge.traverse.backward) {
      addEdge(
        edge.target + SPLIT + "active",
        edge.source + SPLIT + edge.traverse.backward,
      );
    }
  });

  /** Every state reachable from `root`, each once, depth first in the order
   * the edges were added - and `root` itself only where a cycle leads back to
   * it - in the order DiGraph.getDeepChildren gave them. */
  const deepChildren = (root: string): string[] => {
    const reached: string[] = [];
    const visited = new Set<string>();
    const stack = [...(adjacent.get(root) ?? [])].reverse();
    while (stack.length > 0) {
      const state = stack.pop()!;
      if (visited.has(state)) continue;
      visited.add(state);
      reached.push(state);
      if (state === root) continue;
      const next = adjacent.get(state)!;
      for (let i = next.length - 1; i >= 0; i--) {
        if (!visited.has(next[i]!)) stack.push(next[i]!);
      }
    }
    return reached;
  };

  const entries = Object.entries({ ...companies, ...regions, ...people }).map(
    ([placeID, place]) => {
      const children = deepChildren(placeID + SPLIT + "active")
        // Remove node state from the ID.
        .map((extendedID) => extendedID.split(SPLIT)[0])
        .filter((id) => {
          if (!id) return false;
          return !nodesNoStats[id]?.hide;
        }) as string[];

      return {
        id: placeID,
        name: place.name,
        connected: [placeID, ...children],
        stats: {
          people: children.filter(
            (node) => nodesNoStats[node]?.type === "circle",
          ).length,
        },
      };
    },
  );
  entries.push({
    id: "",
    name: "Wszystkie",
    connected: Object.keys(nodesNoStats),
    stats: {
      people: Object.keys(people).length,
    },
  });
  return entries.sort((a, b) => b.stats.people - a.stats.people);
}

export function getNodes(
  nodeGroups: ReturnType<typeof getNodeGroups>,
  nodesNoStats: ReturnType<typeof getNodesNoStats>,
): Record<string, Node & { stats: NodeStats }> {
  const nodeGroupsMap = Object.fromEntries(nodeGroups.map((v) => [v.id, v]));

  return Object.fromEntries(
    Object.entries(nodesNoStats).map(([key, node]) => [
      key,
      {
        ...node,
        stats: nodeGroupsMap[key]?.stats ?? { people: 0 },
      },
    ]),
  );
}

export function getNodesNoStats(
  people: Record<string, Person>,
  companies: Record<string, Company>,
  regions: Record<string, Region>,
  partyColors: Record<string, string>,
): Record<string, Node> {
  const result: Record<string, Node> = {};
  Object.entries(people).forEach(([key, person]) => {
    result[key] = personNode(person, partyColors);
  });
  Object.entries(companies).forEach(([key, company]) => {
    result[key] = companyNode(company);
  });
  Object.entries(regions).forEach(([key, region]) => {
    result[key] = regionNode(region);
  });

  return result;
}

const edgeLabel: Record<EdgeType, string> = {
  employed: "pracuje",
  connection: "zna",
  mentions: "wspomina",
  owns: "właściciel",
  seat: "siedziba",
  comment: "komentarz",
  election: "kandydował",
  tagged: "temat",
};

const edgeTraverse: Record<EdgeType, TraversePolicy> = {
  employed: {
    forward: "active",
    backward: "dead_end",
  },
  connection: {
    forward: "active",
    backward: "active",
  },
  mentions: {
    forward: "dead_end",
    backward: "active",
  },
  owns: {
    forward: "active",
    backward: "dead_end",
  },
  // Dead in both directions, for the reason `tagged` is. `owns.forward` being
  // active is what makes a region a hub: from a powiat you reach every company
  // in it, and from each of those every employee, so its `nodeGroupSize` is
  // "everyone employed anywhere in the powiat". That reading is arguable for
  // ownership - a subsidiary's staff are arguably the parent's reach - and
  // indefensible for a seat, because sitting in the same town is not a
  // relationship between two people.
  seat: {
    forward: "dead_end",
    backward: "dead_end",
  },
  comment: {
    forward: "dead_end",
    backward: "dead_end",
  },
  election: {
    forward: "dead_end",
    backward: "dead_end",
  },
  // Dead in both directions, and it has to stay that way. A topic is joined to
  // every article in its story, so a traversable `tagged` edge turns the topic
  // node into a hub two hops wide: everyone mentioned anywhere in an affair
  // would read as connected to everyone else, on `/graf` and on every entity
  // page. The topic view builds its own graph from the articles' `references`
  // instead, which is a claim somebody actually made.
  // Guarded by a test in `tests/shared/graph/util.test.ts`.
  tagged: {
    forward: "dead_end",
    backward: "dead_end",
  },
};

/** What a line says of a relation nobody named. */
function unnamedLabel(edge: DBEdge): string {
  // A founder's `owns` edge says who set the body up, not who holds it.
  if (edge.founder) return "fundator";
  const label = isSmallStake(edge) ? "udział" : edgeLabel[edge.type];
  return [label, ownedUntil(edge)].filter(Boolean).join(", ");
}

export function getEdges(edgesFromDB: DBEdge[]) {
  return edgesFromDB.map((edge: DBEdge) => {
    const result: Edge = {
      id: edge.id,
      source: edge.source,
      target: edge.target,
      label: edge.name ?? unnamedLabel(edge),
      type: edge.type,
      // A company that was sold is out of its old owner's reach, so its people
      // are not counted there.
      traverse: isFormerOwner(edge)
        ? { forward: "dead_end", backward: "dead_end" }
        : edgeTraverse[edge.type],
      content: edge.content,
      name: edge.name,
      references: edge.references,
      visibility: edge.visibility,
      party: edge.party,
      committee: edge.committee,
      position: edge.position,
      elected: edge.elected,
      term: edge.term,
      by_election: edge.by_election,
      start_date: edge.start_date,
      end_date: edge.end_date,
      // Copied only where set, like nothing above: every other edge would
      // otherwise carry `founder: undefined` into each graph response.
      ...(edge.founder ? { founder: true } : {}),
      ...(edge.share === undefined ? {} : { share: edge.share }),
      // A mandate that ended early, or a seat taken over from the list.
      ...(edge.mandate_end ? { mandate_end: edge.mandate_end } : {}),
      ...(edge.end_reason ? { end_reason: edge.end_reason } : {}),
      ...(edge.seat_from ? { seat_from: edge.seat_from } : {}),
      // PKW's statements, on the few candidacies that have them, the same way.
      ...(edge.party_member ? { party_member: edge.party_member } : {}),
      ...(edge.member_parties?.length
        ? { member_parties: edge.member_parties }
        : {}),
      ...(edge.supported_by ? { supported_by: edge.supported_by } : {}),
      ...(edge.backing_parties?.length
        ? { backing_parties: edge.backing_parties }
        : {}),
    };
    return result;
  });
}

/** The nodes within `maxDepth` relations of the subjects, each stamped with how
 * far away it is.
 *
 * The stamp is the point as much as the filter. A two hop graph drawn flat
 * reads as one crowd - the reader cannot tell which of forty names is this
 * person's employer and which is a colleague's - so every node carries the hop
 * count that put it there, and the canvas draws the rings differently.
 *
 * `subjectIds` are the nodes the layout is *about*, all of them at depth
 * nought. A person's page has exactly one; the table asks about a page of ten
 * people at once, and none of the ten is a footnote to the first.
 *
 * `expandedIds` are nodes the reader asked to see more of. They walk as far as
 * a subject does - a "Rozwiń" that fetched a node's relations and then drew
 * none of them is the whole of the button - but they are *stamped* one ring
 * out: a neighbour drawn at depth nought gets the subject's size, ring and
 * label, which is a claim about whose page this is. That also puts whatever
 * they reveal in the outer ring, where `pruneOuterRing` can budget it rather
 * than letting an expansion smuggle an unbounded number of nodes past it.
 *
 * Which is why the walk and the stamp are two passes over the same edges
 * rather than one. Folding them together is what broke this: expansions seeded
 * at depth one against `maxDepth` of one were finished before they started, so
 * every node but the first subject came back with no relations at all. */
export function getGraphBFS(
  subjectIds: string[],
  expandedIds: string[],
  maxDepth: number,
  edges: Edge[],
  interestingNodes: Record<string, Node & { stats: NodeStats }>,
): Record<string, Node & { stats: NodeStats; depth: number }> {
  const subjects = subjectIds.filter((id) => !!id);
  const expansions = expandedIds.filter((id) => !!id && !subjects.includes(id));

  // Built once. Both passes ask "who is next to this node" for every node they
  // reach, and the scan that answered it by filtering the whole edge list did
  // that work again per node.
  const neighbours = new Map<string, string[]>();
  for (const edge of edges) {
    for (const [from, to] of [
      [edge.source, edge.target],
      [edge.target, edge.source],
    ]) {
      const known = neighbours.get(from!);
      if (known) known.push(to!);
      else neighbours.set(from!, [to!]);
    }
  }

  /** Breadth first from `roots`, `limit` hops, through `within` only. Seeds
   * may start at different depths; they differ by at most one, so the queue
   * stays in nondecreasing order and the first depth reached is the shortest. */
  const walk = (
    roots: [string, number][],
    limit: number,
    within: (id: string) => boolean,
  ) => {
    const depths = new Map<string, number>();
    const queue: { id: string; d: number }[] = [];
    for (const [id, d] of roots) {
      if (depths.has(id)) continue;
      depths.set(id, d);
      queue.push({ id, d });
    }
    for (let head = 0; head < queue.length; head++) {
      const current = queue[head]!;
      if (current.d >= limit) continue;
      for (const neighbour of neighbours.get(current.id) ?? []) {
        if (depths.has(neighbour) || !within(neighbour)) continue;
        depths.set(neighbour, current.d + 1);
        queue.push({ id: neighbour, d: current.d + 1 });
      }
    }
    return depths;
  };

  // Who is in: every root walks its own `maxDepth` hops, expansions included.
  const reached = walk(
    [...subjects, ...expansions].map((id): [string, number] => [id, 0]),
    maxDepth,
    (id) => !!interestingNodes[id],
  );

  // How far out each of them is drawn. The same roots over the same nodes, so
  // nothing is added or lost - only expansions move, to the ring past the
  // subjects'. No hop limit, because whatever an expansion revealed sits one
  // past `maxDepth` by construction, and that ring is the whole point: it is
  // what `pruneOuterRing` gets to budget.
  const rings = walk(
    [
      ...subjects.map((id): [string, number] => [id, 0]),
      ...expansions.map((id): [string, number] => [id, 1]),
    ].filter(([id]) => reached.has(id)),
    Infinity,
    (id) => reached.has(id),
  );

  return Object.fromEntries(
    Object.entries(interestingNodes)
      .filter(([key]) => reached.has(key))
      .map(([key, node]) => [key, { ...node, depth: rings.get(key)! }]),
  );
}

/** Cut the outermost ring down to `budget`, keeping the part of it that says
 * something about the subject.
 *
 * The ring is cut rather than the fetch narrowed because which second hop nodes
 * matter is only knowable once they are all in hand: the ones worth drawing are
 * those reached through more than one direct relation - a colleague who follows
 * this person from one board to the next - and those whose relation has not
 * ended. Neither is a query Firestore can answer.
 *
 * Shared out round by round rather than by score alone, so every direct
 * relation contributes something before any of them contributes a second: a
 * person with one colleague at a small foundation and forty at a ministry
 * should still see the foundation on the canvas. That is the whole of the
 * fairness rule - no per relation cap on top of it, because a ministry may
 * only reach its seventh once every other relation has had six or run dry, and
 * a person who sits on exactly one board should see that board rather than six
 * of it.
 *
 * The inner rings are never touched. They are the page's own relations, and the
 * list above the graph already names every one of them.
 */
export function pruneOuterRing<T extends Node & { depth: number }>(
  nodes: Record<string, T>,
  edges: Edge[],
  budget: number,
): { nodes: Record<string, T>; omitted: number } {
  const entries = Object.entries(nodes);
  const outerDepth = entries.reduce((max, [, n]) => Math.max(max, n.depth), 0);
  // Nothing to thin: a one hop graph is the page's own relations, and every one
  // of them is drawn whatever it costs.
  if (outerDepth < 2) return { nodes, omitted: 0 };

  const outer = new Set(
    entries.filter(([, n]) => n.depth === outerDepth).map(([id]) => id),
  );
  if (outer.size <= budget) return { nodes, omitted: 0 };

  /** For each inner node, the outer ones hanging off it. */
  const sponsors = new Map<string, Set<string>>();
  /** Which inner nodes each outer one hangs off, and whether any of those
   * relations is still open. Built once and read by the sort below: scoring
   * inside the comparator would re-walk it O(n log n) times for a ranking that
   * is settled before any of the sorting starts. */
  const reach = new Map<string, { paths: Set<string>; current: boolean }>();

  for (const edge of edges) {
    const ends: [string, string][] = [
      [edge.source, edge.target],
      [edge.target, edge.source],
    ];
    for (const [inner, out] of ends) {
      if (!outer.has(out) || outer.has(inner) || !nodes[inner]) continue;
      const seen = reach.get(out) ?? {
        paths: new Set<string>(),
        current: false,
      };
      seen.paths.add(inner);
      seen.current ||= !edge.end_date;
      reach.set(out, seen);

      const hanging = sponsors.get(inner) ?? new Set<string>();
      hanging.add(out);
      sponsors.set(inner, hanging);
    }
  }

  /** Best first: reached by the most of the page's own relations, then still
   * held rather than ended, then by name so the order is total. */
  const better = (a: string, b: string) => {
    const [x, y] = [reach.get(a), reach.get(b)];
    return (
      (y?.paths.size ?? 0) - (x?.paths.size ?? 0) ||
      Number(y?.current ?? false) - Number(x?.current ?? false) ||
      (nodes[a]?.name ?? a).localeCompare(nodes[b]?.name ?? b)
    );
  };

  const ranked = new Map<string, string[]>(
    [...sponsors].map(([inner, hanging]) => [inner, [...hanging].sort(better)]),
  );
  // Deterministic order for the round robin, so the same graph is drawn twice
  // the same way and a cached response matches a fresh one.
  const innerOrder = [...ranked.keys()].sort((a, b) =>
    (nodes[a]?.name ?? a).localeCompare(nodes[b]?.name ?? b),
  );

  const kept = new Set<string>();
  while (kept.size < budget) {
    const before = kept.size;
    for (const inner of innerOrder) {
      if (kept.size >= budget) break;
      const next = ranked.get(inner)?.find((id) => !kept.has(id));
      if (next) kept.add(next);
    }
    // Every sponsor had a turn and none of them had anything left.
    if (kept.size === before) break;
  }

  return {
    nodes: Object.fromEntries(
      entries.filter(([id, n]) => n.depth !== outerDepth || kept.has(id)),
    ),
    omitted: outer.size - kept.size,
  };
}
