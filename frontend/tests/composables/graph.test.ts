import { describe, it, expect, vi, beforeEach } from "vitest";
import { defineComponent, h, nextTick, ref, watchEffect } from "vue";
import {
  mockNuxtImport,
  mountSuspended,
  registerEndpoint,
} from "@nuxt/test-utils/runtime";
import { useGraph } from "~/composables/graph";
import { clearNuxtData, useNuxtApp } from "#imports";

const { reader, readyCallbacks } = vi.hoisted(() => ({
  reader: { user: null as { uid: string } | null },
  readyCallbacks: [] as (() => unknown)[],
}));
vi.mock("vuefire", async (importOriginal) => ({
  ...(await importOriginal<typeof import("vuefire")>()),
  useFirebaseAuth: vi.fn(() => ({ currentUser: null })),
  useCurrentUser: vi.fn(() => ref(null)),
  useIsCurrentUserLoaded: vi.fn(() => ref(true)),
  getCurrentUser: async () => reader.user,
}));
// Held rather than run, so a test decides when the page has hydrated.
mockNuxtImport("onNuxtReady", () => (callback: () => unknown) => {
  readyCallbacks.push(callback);
});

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

describe("useGraph on a full load", () => {
  let asked = 0;
  const answer = () => {
    asked += 1;
    return { nodes: mockNodes.value, edges: [], nodeGroups: [] };
  };
  registerEndpoint("/api/graph/local/full", answer);
  registerEndpoint("/api/graph/article/full", answer);

  /** Mounts the graph as a browser does over a page the server drew: with the
   * server's answer in the payload. Returns how often it was asked for after
   * the page had hydrated. */
  async function askedAgain(opts: Parameters<typeof useGraph>[0]) {
    const nuxtApp = useNuxtApp();
    const mount = () =>
      mountSuspended(
        defineComponent({
          setup() {
            useGraph(opts);
            return () => h("div");
          },
        }),
      );
    clearNuxtData();
    const server = await mount();
    await vi.waitFor(() =>
      expect(Object.values(nuxtApp.payload.data).some(Boolean)).toBe(true),
    );
    const served = { ...nuxtApp.payload.data };
    server.unmount();
    await nextTick();
    Object.assign(nuxtApp.payload.data, served);

    readyCallbacks.length = 0;
    asked = 0;
    nuxtApp.isHydrating = true;
    try {
      await mount();
    } finally {
      nuxtApp.isHydrating = false;
    }
    expect(asked).toBe(0);
    for (const callback of readyCallbacks) await callback();
    return asked;
  }

  it("asks again for a signed in reader, once the page has hydrated", async () => {
    reader.user = { uid: "editor" };
    expect(await askedAgain({ focusNodeId: "full" })).toBe(1);
  });

  it("keeps the server's answer for everybody else", async () => {
    reader.user = null;
    expect(await askedAgain({ focusNodeId: "full" })).toBe(0);
  });

  it("leaves a graph from a source to its url, which says who is asking", async () => {
    reader.user = { uid: "editor" };
    const source = "/api/graph/article/full";
    expect(await askedAgain({ focusNodeId: "", source })).toBe(0);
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
    const seen = {
      nodes: [] as string[],
      edges: 0,
      omitted: 0,
      ready: false,
    };
    await mountSuspended(
      defineComponent({
        setup() {
          const { nodesFiltered, edgesFiltered, omitted, ready } = useGraph(
            opts as any,
          );
          watchEffect(() => {
            seen.omitted = omitted.value;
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

  describe("around a company", () => {
    const company = (depth: number, people = 0) => ({
      type: "rect",
      depth,
      stats: { people },
    });
    const someone = (depth: number) => ({
      type: "circle",
      depth,
      stats: { people: 0 },
    });
    const region = (depth: number) => ({
      type: "document",
      depth,
      stats: { people: 0 },
    });

    /** What the graph of `focus` draws out of `nodes`, given these relations. */
    async function drawnAround(
      focus: string,
      nodes: Record<string, unknown>,
      relations: [string, string, string][],
    ) {
      registerEndpoint(`/api/graph/local/${focus}`, () => ({
        nodes,
        edges: relations.map(([source, target, type]) => ({
          source,
          target,
          type,
        })),
        nodeGroups: [],
      }));
      return layoutFrom({ focusNodeId: focus });
    }

    it("draws it with nobody working there, and everything next to it", async () => {
      const seen = await drawnAround(
        "bare",
        {
          bare: company(0),
          owner: company(1),
          subsidiary: company(1),
          powiat: region(1),
        },
        [
          ["owner", "bare", "owns"],
          ["bare", "subsidiary", "owns"],
          ["powiat", "bare", "seat"],
        ],
      );

      expect(seen.nodes).toEqual(["bare", "owner", "powiat", "subsidiary"]);
      expect(seen.edges).toBe(3);
      expect(seen.omitted).toBe(0);
    });

    it("draws it alone past a hundred neighbours, and says how many it left out", async () => {
      const held = Array.from({ length: 120 }, (_, i) => `held-${i}`);
      const seen = await drawnAround(
        "treasury",
        {
          treasury: company(0),
          ...Object.fromEntries(held.map((id) => [id, company(1)])),
        },
        held.map((id) => ["treasury", id, "owns"]),
      );

      expect(seen.nodes).toEqual(["treasury"]);
      expect(seen.omitted).toBe(120);
    });

    it("keeps what is next to it when the reader asks for two steps", async () => {
      // The owner's people are in the layout now. The far company nobody in it
      // works at is still left out.
      const seen = await drawnAround(
        "bare-wide",
        {
          "bare-wide": company(0),
          owner: company(1, 1),
          subsidiary: company(1),
          director: someone(2),
          far: company(2),
        },
        [
          ["owner", "bare-wide", "owns"],
          ["bare-wide", "subsidiary", "owns"],
          ["director", "owner", "employed"],
          ["owner", "far", "owns"],
        ],
      );

      expect(seen.nodes).toEqual([
        "bare-wide",
        "director",
        "owner",
        "subsidiary",
      ]);
      expect(seen.omitted).toBe(1);
    });

    it("keeps it when the reader expands somebody who works for the owner", async () => {
      // An expanded node comes back a step away, wherever it stands.
      const seen = await drawnAround(
        "bare-expanded",
        {
          "bare-expanded": company(0),
          owner: company(1, 1),
          director: someone(1),
          elsewhere: company(2, 1),
        },
        [
          ["owner", "bare-expanded", "owns"],
          ["director", "owner", "employed"],
          ["director", "elsewhere", "employed"],
        ],
      );

      expect(seen.nodes).toEqual([
        "bare-expanded",
        "director",
        "elsewhere",
        "owner",
      ]);
    });

    it("leaves a subsidiary with nobody out of a graph that has people", async () => {
      const seen = await drawnAround(
        "staffed",
        {
          staffed: company(0, 1),
          subsidiary: company(1),
          director: someone(1),
        },
        [
          ["staffed", "subsidiary", "owns"],
          ["director", "staffed", "employed"],
        ],
      );

      expect(seen.nodes).toEqual(["director", "staffed"]);
    });

    it("draws no company on a region's graph for being in it", async () => {
      const seen = await drawnAround(
        "gmina",
        { gmina: region(0), spolka: company(1) },
        [["gmina", "spolka", "seat"]],
      );

      expect(seen.nodes).toEqual(["gmina"]);
    });
  });
});
