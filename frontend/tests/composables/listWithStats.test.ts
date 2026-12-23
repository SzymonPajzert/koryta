import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { computed, defineComponent, h, ref, shallowRef } from "vue";
import { mountSuspended, registerEndpoint } from "@nuxt/test-utils/runtime";
import { enableAutoUnmount, flushPromises } from "@vue/test-utils";
import type { User } from "firebase/auth";
import { useCurrentUser, useIsCurrentUserLoaded } from "vuefire";
import { useNuxtApp } from "#imports";
import type { Query } from "~~/server/api/nodes/index.get";
import {
  useListWithStats,
  type UseListWithStatsOptions,
} from "~/composables/entity/listWithStats";

/** Every request the list made, and as whom. */
const asked: string[] = [];
const recorded =
  <T>(what: string, answer: T) =>
  (event: { headers: Headers }) => {
    asked.push(`${what} as ${event.headers.get("authorization") ?? "nobody"}`);
    return answer;
  };

registerEndpoint(
  "/api/nodes",
  recorded("nodes", {
    nodes: { p1: { id: "p1", name: "Jan Przykładowy" } },
    total: 1,
  }),
);
registerEndpoint("/api/graph/local/p1", {
  method: "POST",
  handler: recorded("graph", { nodes: {}, edges: [] }),
});

enableAutoUnmount(afterEach);

const user = shallowRef<User | null | undefined>(undefined);
const reader = {
  uid: "reader",
  getIdToken: () => Promise.resolve("token"),
} as unknown as User;

const ONCE_AS_NOBODY = ["nodes as nobody", "graph as nobody"];
const ONCE_AS_THE_READER = ["nodes as Bearer token", "graph as Bearer token"];

let lists = 0;

/** A list under a key of its own: two that share one share their rows. */
async function mountList(
  options: UseListWithStatsOptions = { server: false, lazy: true },
  key = `list-${++lists}`,
) {
  const query = ref({ type: "person", limit: 10, page: 1 } as Query);
  await mountSuspended(
    defineComponent({
      async setup() {
        await useListWithStats(query, key, options);
        return () => h("div");
      },
    }),
  );
  return query;
}

/** Until nothing more is asked for: the requests go through a real fetch. */
async function settled() {
  let before = -1;
  while (before !== asked.length) {
    before = asked.length;
    await new Promise((resolve) => setTimeout(resolve, 60));
    await flushPromises();
  }
}

describe("useListWithStats, as whom it asks", () => {
  beforeEach(() => {
    asked.length = 0;
    user.value = undefined;
    vi.mocked(useCurrentUser).mockReturnValue(user as never);
    vi.mocked(useIsCurrentUserLoaded).mockReturnValue(
      computed(() => user.value !== undefined) as never,
    );
  });

  it.each([
    ["nobody is signed in", null, ONCE_AS_NOBODY],
    ["somebody is", reader, ONCE_AS_THE_READER],
  ])(
    "asks once on a first load, when Firebase has said that %s",
    async (_, who, requests) => {
      await mountList();
      await settled();
      expect(asked).toEqual([]);

      user.value = who;
      await settled();
      expect(asked).toEqual(requests);
    },
  );

  it("asks again when somebody signs in, and when they sign out", async () => {
    user.value = null;
    await mountList();
    await settled();
    asked.length = 0;

    user.value = reader;
    await settled();
    expect(asked).toEqual(ONCE_AS_THE_READER);
    asked.length = 0;

    user.value = null;
    await settled();
    expect(asked).toEqual(ONCE_AS_NOBODY);
  });

  it("asks again when the question changes", async () => {
    user.value = null;
    const query = await mountList();
    await settled();
    asked.length = 0;

    query.value = { ...query.value, page: 2 };
    await settled();
    expect(asked).toEqual(ONCE_AS_NOBODY);
  });

  /** The home page's card: its rows are in the page, asked for by the server
   * as nobody. */
  it.each([
    ["nobody's, for nobody", null, []],
    ["nobody's, for a signed-in reader", reader, ONCE_AS_THE_READER],
  ])("with rows that came with the page, %s", async (_, who, requests) => {
    const nuxtApp = useNuxtApp();
    const key = `hydrated-${++lists}`;
    nuxtApp.payload.data[key] = {
      nodes: [],
      total: 0,
      subgraphEdges: [],
      subgraphNodes: {},
    };
    nuxtApp.payload.serverRendered = true;
    nuxtApp.isHydrating = true;
    try {
      await mountList({}, key);
    } finally {
      nuxtApp.isHydrating = false;
      nuxtApp.payload.serverRendered = false;
    }

    user.value = who;
    await settled();
    expect(asked).toEqual(requests);
  });
});
