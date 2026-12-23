import type { MaybeRefOrGetter, Ref } from "vue";
import { toValue } from "vue";
import { getCurrentUser } from "vuefire";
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
};

/** More nodes than this next to a company with no people are not drawn: Skarb
 * Państwa holds 226 companies, which a canvas shows as a blot and the page
 * already lists. */
const BESIDE_LIMIT = 100;

export function useGraph(opts: GraphOptions) {
  const url = computed(() => {
    if (opts.source) return opts.source;
    let u = `/api/graph/local/${opts.focusNodeId}?distance=${toValue(opts.maxDepth) ?? 1}`;
    if (opts.expandedNodes?.value && opts.expandedNodes.value.size > 0) {
      const expand = Array.from(opts.expandedNodes.value)
        .filter((id) => id !== opts.focusNodeId)
        .join(",");
      if (expand) {
        u += `&expand=${expand}`;
      }
    }
    return u;
  });

  const {
    data: graph,
    status,
    refresh,
  } = authFetch<GraphLayout>(url, {
    lazy: true,
  });

  // A full load of /graf arrives with the answer to the server's anonymous
  // request, and hydration keeps it, so a signed in reader asks again for
  // their drafts. Not before the page has hydrated, which it does against that
  // answer. A `source` says `latest` in its own url.
  if (!opts.source && useNuxtApp().isHydrating && graph.value) {
    onNuxtReady(async () => {
      if (await getCurrentUser()) await refresh();
    });
  }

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
    () => status.value === "success" || status.value === "error",
  );
  const edgesRaw = computed(() => graph.value?.edges);
  const edges = useEntitiesFiltering(edgesRaw);
  const nodesFiltered1 = useEntitiesFiltering(nodes);

  /** The page's own company where nobody is known to work there, and what
   * stands next to it: its owners, its subsidiaries, its seat. They are all
   * its graph has to show, so they are drawn with no people of their own. */
  const besideCompany = computed<string[]>(() => {
    const all = nodesFiltered1.value ?? {};
    const company = opts.focusNodeId;
    if (all[company]?.type !== "rect") return [];
    // Asked of the relations: a person „Rozwiń” was clicked on is a step away
    // by `depth`, whoever they work for.
    const staffed = graph.value?.edges.some(
      ({ source, target }) =>
        (source === company && all[target]?.type === "circle") ||
        (target === company && all[source]?.type === "circle"),
    );
    if (staffed) return [];
    return Object.entries(all)
      .filter(([, node]) => node.depth !== undefined && node.depth <= 1)
      .map(([id]) => id);
  });

  const interestingNodes = computed<
    Record<string, GraphNode & { stats: NodeStats }>
  >(() => {
    const beside = besideCompany.value;
    const kept = new Set(
      beside.length > BESIDE_LIMIT ? [opts.focusNodeId] : beside,
    );
    return Object.fromEntries(
      Object.entries(nodesFiltered1.value ?? {}).filter(([id, node]) => {
        if (!node) return false;
        // Only show circles (people), documents (articles/regions) or rects (places) with people
        if (node.type === "rect") {
          return node.stats?.people > 0 || kept.has(id);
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

  /** How many nodes at the outer ring the server left out, see
   * `pruneOuterRing`, and how many around a company with no people are left
   * out here - the canvas says so rather than pretending what it drew is all
   * there is. */
  const omitted = computed(() => {
    const pruned = graph.value?.omitted ?? 0;
    if (besideCompany.value.length === 0) return pruned;
    const all = Object.keys(nodesFiltered1.value ?? {});
    return pruned + all.filter((id) => !nodesFiltered.value[id]).length;
  });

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
