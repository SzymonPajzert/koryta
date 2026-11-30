import type { MaybeRefOrGetter, Ref } from "vue";
import { toValue } from "vue";
import type { GraphLayout } from "~~/shared/graph/util";
import type { Node as GraphNode, NodeStats, Edge } from "~~/shared/graph/model";
import { useCurrentUser } from "vuefire";
import { authFetch } from "@/composables/auth";
import { localGraphUrl } from "@/composables/edges";

export type GraphOptions = {
  focusNodeId: string;
  /** How many relations out to draw. A ref or getter, because the graph offers
   * the reader the choice and the url has to follow it. */
  maxDepth?: MaybeRefOrGetter<number>;
  filtered?: string[];
  expandedNodes?: Ref<Set<string>>;
  /** Where to get the layout, for a graph that is not one node's neighbourhood.
   * The topic view passes `/api/graph/topic/<id>`, whose response is the same
   * `GraphLayout` and needs no focus node: the relations it returns are already
   * the whole answer, so there is nothing to centre on or expand from. */
  source?: string;
};

export function useGraph(opts: GraphOptions) {
  const user = useCurrentUser();
  // The same address `useEdges` asks for at one hop with nothing expanded,
  // and the same key: the lists on the page and the canvas share one request.
  const url = computed(() => {
    if (opts.source) return opts.source;
    return localGraphUrl(opts.focusNodeId, {
      latest: !!user.value,
      distance: toValue(opts.maxDepth) ?? 1,
      expand: Array.from(opts.expandedNodes?.value ?? []).filter(
        (id) => id !== opts.focusNodeId,
      ),
    });
  });

  // Not `lazy`: a lazy fetch asks again on mount even when the key already
  // has its answer, and the canvas mounts after the lists have it. Nothing
  // awaits this, so it holds up no navigation either way.
  const { data: graph } = authFetch<GraphLayout>(url, { key: url });

  const nodeGroupsMap = computed(() => {
    const groups = graph.value?.nodeGroups;
    if (!Array.isArray(groups)) return {};
    return groups.reduce(
      (acc, curr) => {
        acc[curr.id] = curr;
        return acc;
      },
      {} as Record<string, GraphLayout["nodeGroups"][number]>,
    );
  });

  const nodes = computed(() => graph.value?.nodes);
  const ready = computed(() => !!nodes.value);
  const edgesRaw = computed(() => graph.value?.edges);
  const edges = useEntitiesFiltering(edgesRaw);
  const nodesFiltered1 = useEntitiesFiltering(nodes);

  const interestingNodes = computed<
    Record<string, GraphNode & { stats: NodeStats }>
  >(() => {
    return Object.fromEntries(
      Object.entries(nodesFiltered1.value ?? {}).filter(([_, node]) => {
        if (!node) return false;
        // Only show circles (people), documents (articles/regions) or rects (places) with people
        if (node.type === "rect") {
          return node.stats?.people > 0;
        }
        return true;
      }),
    );
  });

  /** Whether the response is already the whole graph to draw.
   *
   * True for a focused neighbourhood, and for anything fetched from an explicit
   * `source` - the topic layout is the relations a story rests on, and there is
   * no shorter list to narrow it to. Only the caller that passes neither is
   * asking to be cut down to `filtered`. */
  const wholeLayout = computed(() => !!opts.source || !!opts.focusNodeId);

  const nodesFiltered = computed(() => {
    if (wholeLayout.value) {
      return interestingNodes.value;
    }

    return Object.fromEntries(
      Object.entries(interestingNodes.value).filter(([key, _]) =>
        (opts.filtered ?? []).includes(key),
      ),
    );
  });

  const edgesFilteredDuplicates = computed(() => {
    if (wholeLayout.value && graph.value) {
      return graph.value.edges;
    }
    return edges.value;
  });

  const edgesFiltered = computed(() => {
    if (!edgesFilteredDuplicates.value) return undefined;

    const drawn = nodesFiltered.value;
    const unique = new Map<string, Edge>();
    for (const edge of edgesFilteredDuplicates.value) {
      if (!edge) continue;
      // An edge whose other end was filtered out has nothing to join. The
      // canvas looks a node's position up by id, so a dangling one is a line
      // drawn to the origin - and `interestingNodes` above drops any company
      // the layout has no people at, which two hops out is a real possibility:
      // a colleague's other employer arrives with only that colleague on it.
      if (!drawn[edge.source] || !drawn[edge.target]) continue;
      unique.set(edge.source + edge.target + edge.type, edge);
    }
    return Array.from(unique.values());
  });

  /** How many nodes at the outer ring the server left out. See
   * `pruneOuterRing` - the canvas says so rather than pretending the ring it
   * drew is all there is. */
  const omitted = computed(() => graph.value?.omitted ?? 0);

  return {
    nodesFiltered,
    nodeGroupsMap,
    edgesFiltered,
    ready,
    omitted,
    url,
  };
}
