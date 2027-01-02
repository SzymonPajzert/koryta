import type { MaybeRefOrGetter, Ref } from "vue";
import { toValue } from "vue";
import type { GraphLayout } from "~~/shared/graph/util";
import type { Node as GraphNode, NodeStats, Edge } from "~~/shared/graph/model";
import { authFetch } from "@/composables/auth";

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
  /** The one-step graph around the focus node, where the page already has it
   * (`useEdges`). Nothing is asked for until the reader wants more than that. */
  layout?: MaybeRefOrGetter<GraphLayout | undefined>;
};

export function useGraph(opts: GraphOptions) {
  const depth = computed(() => toValue(opts.maxDepth) ?? 1);
  /** The nodes the reader asked to see more of. */
  const expand = computed(() =>
    Array.from(opts.expandedNodes?.value ?? [])
      .filter((id) => id !== opts.focusNodeId)
      .join(","),
  );
  const url = computed(() => {
    if (opts.source) return opts.source;
    const u = `/api/graph/local/${opts.focusNodeId}?distance=${depth.value}`;
    return expand.value ? `${u}&expand=${expand.value}` : u;
  });

  /** The page's own answer stands for the request while it is the same one.
   * Not one without the page's own node: that is what the server had for a
   * draft, and a signed in reader's copy is still on its way. */
  const atHand = computed(() => {
    if (opts.source || depth.value !== 1 || expand.value) return undefined;
    const held = toValue(opts.layout);
    return held?.nodes[opts.focusNodeId] ? held : undefined;
  });
  const { data: answer, status } = authFetch<GraphLayout>(url, {
    lazy: true,
    enabled: () => !atHand.value,
    // Not under the url while nothing is asked for: /graf, opened from here
    // with the same one, would share this request and never get an answer.
    key: () => (atHand.value ? `graph-at-hand-${opts.focusNodeId}` : ""),
  });
  // Nuxt starts a request with the answer before it. Back at the page's own
  // graph, that is a larger one the reader has closed.
  watch(atHand, (now) => {
    if (now) answer.value = undefined;
  });
  // Last, the page's answer again: the first larger graph the reader asks for
  // takes a moment, and the one they are looking at stays until it is here.
  const graph = computed(
    () => atHand.value ?? answer.value ?? toValue(opts.layout),
  );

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
  /** The request has answered, either way: a panel held back until its data
   * is in must not wait for ever on a graph that failed. */
  const settled = computed(
    () =>
      !!atHand.value || status.value === "success" || status.value === "error",
  );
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
    settled,
    omitted,
    url,
  };
}
