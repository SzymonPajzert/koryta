import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { defineComponent, h, nextTick, ref, watchEffect } from "vue";
import { mountSuspended, registerEndpoint } from "@nuxt/test-utils/runtime";
import { useGraph } from "~/composables/graph";
import { clearNuxtData } from "#imports";

const mockEdges = ref([
  { source: "A", target: "C" }, // A-C
  { source: "C", target: "D" }, // C-D
  { source: "D", target: "E" }, // D-E
]);

const mockNodes = ref({
  A: { type: "circle", stats: { people: 1 } },
  B: { type: "circle", stats: { people: 1 } },
  C: { type: "circle", stats: { people: 1 } },
  D: { type: "circle", stats: { people: 1 } },
  E: { type: "circle", stats: { people: 1 } },
});

// We must override $fetch locally
global.$fetch = vi.fn(() => ({
  nodes: mockNodes.value,
  edges: mockEdges.value,
  nodeGroups: [],
})) as any;

describe("useGraph node expansion", () => {
  beforeEach(() => {
    // try specifically clearing $fetch
    (global.$fetch as any).mockClear();
    vi.clearAllMocks();
    clearNuxtData();
  });

  it("should evaluate local endpoint correctly based on single expanded node", async () => {
    // 1. Single node focus
    const expandedNodes = ref(new Set(["A"]));
    const { url } = useGraph({
      focusNodeId: "A",
      expandedNodes,
    } as any);

    expect(url.value).toBe("/api/graph/local/A?distance=1");
  });

  it("should evaluate local endpoint correctly based on multiple expanded nodes", async () => {
    // 2. Multiple expanded nodes focus
    const expandedNodes2 = ref(new Set(["A", "C", "D"]));
    const { url } = useGraph({
      focusNodeId: "A",
      expandedNodes: expandedNodes2,
    } as any);

    expect(url.value).toBe("/api/graph/local/A?distance=1&expand=C,D");
  });
});

describe("useGraph with an explicit source", () => {
  // `useFetch` goes through the nitro handler rather than the `$fetch` stub the
  // url tests above use, so the layout has to be served rather than mocked.
  const layout = {
    nodes: mockNodes.value,
    edges: mockEdges.value,
    nodeGroups: [],
  };
  registerEndpoint("/api/graph/topic/t1", () => layout);
  registerEndpoint("/api/graph/local/", () => layout);

  beforeEach(() => {
    (global.$fetch as any).mockClear();
    vi.clearAllMocks();
    clearNuxtData();
  });

  it("asks the source it was given, ignoring the focus machinery", async () => {
    const { url } = useGraph({ source: "/api/graph/topic/t1" } as any);

    expect(url.value).toBe("/api/graph/topic/t1");
  });

  /** `useGraph` calls `useFetch`, which only resolves inside a component's
   * setup - which is why the tests above assert on `url` alone. Anything that
   * reads the layout has to be mounted. */
  async function layoutFrom(opts: Record<string, unknown>) {
    const seen: { nodes: string[]; edges: number; ready: boolean } = {
      nodes: [],
      edges: 0,
      ready: false,
    };
    await mountSuspended(
      defineComponent({
        setup() {
          const { nodesFiltered, edgesFiltered, ready } = useGraph(opts as any);
          watchEffect(() => {
            seen.ready = ready.value;
            seen.nodes = Object.keys(nodesFiltered.value ?? {}).sort();
            seen.edges = (edgesFiltered.value ?? []).length;
          });
          return () => h("div");
        },
      }),
    );
    // `useGraph` fetches lazily, so suspense resolves before the layout does.
    await vi.waitFor(() => expect(seen.ready).toBe(true));
    return seen;
  }

  it("draws the whole layout, not an empty `filtered` list", async () => {
    // The trap this guards. `nodesFiltered` and `edgesFiltered` both used to
    // branch on `focusNodeId` alone, and a topic graph has no focus node - the
    // relations returned are already the whole answer. Without `source`
    // counting as "whole layout" the page rendered an empty canvas rather than
    // failing, which is the kind of bug nobody reports as a bug.
    const seen = await layoutFrom({ source: "/api/graph/topic/t1" });

    expect(seen.nodes).toEqual(["A", "B", "C", "D", "E"]);
    expect(seen.edges).toBe(3);
  });

  it("still narrows to `filtered` when there is neither source nor focus", async () => {
    const seen = await layoutFrom({ focusNodeId: "", filtered: ["A", "C"] });

    expect(seen.nodes).toEqual(["A", "C"]);
  });

  it("drops an edge whose other end was filtered out", async () => {
    // A company nobody in the layout works at is dropped by `interestingNodes`,
    // and two hops out that happens for real - a colleague's other employer
    // arrives with only that colleague on it. The edge to it has nothing left
    // to join, and the canvas looks a node's position up by id: a dangling one
    // is a line drawn to the origin.
    const withOrphan = {
      ...mockNodes.value,
      F: { type: "rect", stats: { people: 0 } },
    };
    registerEndpoint("/api/graph/topic/orphan", () => ({
      nodes: withOrphan,
      edges: [...mockEdges.value, { source: "E", target: "F" }],
      nodeGroups: [],
    }));

    const seen = await layoutFrom({ source: "/api/graph/topic/orphan" });

    expect(seen.nodes).not.toContain("F");
    expect(seen.edges).toBe(3);
  });
});

describe("useGraph on a page that has the one-step graph already", () => {
  const person = { type: "circle", stats: { people: 1 } };
  const layout = {
    nodes: { firma: { type: "rect", stats: { people: 1 } }, osoba: person },
    edges: [{ source: "osoba", target: "firma", type: "employed" }],
    nodeGroups: [],
  };
  const larger = {
    nodes: { ...layout.nodes, dalsza: person },
    edges: [
      ...layout.edges,
      { source: "dalsza", target: "firma", type: "employed" },
    ],
    nodeGroups: [],
  };
  /** The graphs asked for, in order, and the answer the next one waits for. */
  const asked: string[] = [];
  let answered = Promise.resolve();
  registerEndpoint("/api/graph/local/firma", async (event) => {
    asked.push(event.node.req.url!.split("?")[1]!);
    await answered;
    return larger;
  });

  /** Left mounted, one would share its requests with the next test's. */
  const mounted: { unmount: () => void }[] = [];

  beforeEach(() => {
    asked.length = 0;
    clearNuxtData();
  });
  afterEach(() => {
    for (const graph of mounted.splice(0)) graph.unmount();
  });

  async function drawn(atHand: unknown) {
    const maxDepth = ref(1);
    const expandedNodes = ref(new Set(["firma"]));
    const held = ref(atHand);
    let graph!: ReturnType<typeof useGraph>;
    mounted.push(
      await mountSuspended(
        defineComponent({
          setup() {
            graph = useGraph({
              focusNodeId: "firma",
              maxDepth,
              expandedNodes,
              layout: () => held.value as never,
            });
            return () => h("div");
          },
        }),
      ),
    );
    const names = () => Object.keys(graph.nodesFiltered.value).sort();
    return { graph, names, maxDepth, expandedNodes, held };
  }

  it("draws that one and asks for nothing", async () => {
    const { graph, names, held } = await drawn(layout);
    expect(graph.settled.value).toBe(true);
    expect(names()).toEqual(["firma", "osoba"]);

    // A relation added on the page, or a signed in reader's own copy of it.
    held.value = larger;
    expect(names()).toEqual(["dalsza", "firma", "osoba"]);
    expect(asked).toEqual([]);
  });

  it("asks once the reader wants more, and keeps the graph until it comes", async () => {
    const { names, maxDepth, expandedNodes } = await drawn(layout);
    let arrive!: () => void;
    answered = new Promise((resolve) => (arrive = resolve));

    maxDepth.value = 2;
    await vi.waitFor(() => expect(asked).toEqual(["distance=2"]));
    expect(names()).toEqual(["firma", "osoba"]);
    arrive();
    await vi.waitFor(() =>
      expect(names()).toEqual(["dalsza", "firma", "osoba"]),
    );

    maxDepth.value = 1;
    await nextTick();
    expect(names()).toEqual(["firma", "osoba"]);

    // Not the larger one again, which they have closed.
    answered = new Promise((resolve) => (arrive = resolve));
    expandedNodes.value = new Set(["firma", "osoba"]);
    await vi.waitFor(() =>
      expect(asked).toEqual(["distance=2", "distance=1&expand=osoba"]),
    );
    expect(names()).toEqual(["firma", "osoba"]);
    arrive();
    await vi.waitFor(() =>
      expect(names()).toEqual(["dalsza", "firma", "osoba"]),
    );
  });

  it("does not take a draft's empty answer for its graph", async () => {
    // The server asked as nobody; the reader turns out to be signed in.
    const { graph, held } = await drawn({
      nodes: {},
      edges: [],
      nodeGroups: [],
    });
    expect(graph.settled.value).toBe(false);

    held.value = layout;
    expect(graph.settled.value).toBe(true);
  });

  it("leaves /graf, opened from that page, its own request", async () => {
    // The page it was opened from is still on screen while it loads.
    await drawn(layout);
    const { names } = await drawn(undefined);
    await vi.waitFor(() => expect(asked).toEqual(["distance=1"]));
    await vi.waitFor(() => expect(names()).toHaveLength(3));
  });
});
