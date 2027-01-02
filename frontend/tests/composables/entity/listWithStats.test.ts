import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { defineComponent, h, ref, shallowRef } from "vue";
import { mountSuspended, registerEndpoint } from "@nuxt/test-utils/runtime";
import { enableAutoUnmount, flushPromises } from "@vue/test-utils";
import { readBody, type H3Event } from "h3";
import type { User } from "firebase/auth";
import { useCurrentUser, useIsCurrentUserLoaded } from "vuefire";
import type { Query } from "~~/server/api/nodes/index.get";
import {
  useListWithStats,
  type UseListWithStatsOptions,
} from "~/composables/entity/listWithStats";

/** Every request the list made, and as whom. */
const asked: string[] = [];
const asWhom = (event: H3Event) =>
  event.headers.get("authorization") ?? "nobody";

registerEndpoint("/api/nodes", (event) => {
  asked.push(`people as ${asWhom(event)}`);
  return {
    nodes: {
      p1: {
        id: "p1",
        type: "person",
        name: "Jan Przykładowy",
        // As the server answers a token. Nobody is sent no `all`.
        stats: {
          edges: {
            approved: { experienceMonths: 4 },
            all: { experienceMonths: 9 },
          },
        },
      },
    },
    total: 1,
  };
});
registerEndpoint("/api/graph/local/p1", {
  method: "POST",
  handler: async (event) => {
    const { latest } = await readBody(event);
    asked.push(`graph as ${asWhom(event)}, drafts ${latest}`);
    return { nodes: {}, edges: [] };
  },
});

const AS_NOBODY = ["people as nobody", "graph as nobody, drafts false"];

const user = shallowRef<User | null | undefined>();
const loaded = ref(true);
const reader = {
  uid: "reader",
  getIdToken: () => Promise.resolve("token"),
} as unknown as User;

enableAutoUnmount(afterEach);

let lists = 0;

/** A list under a key of its own, as two that share one share their rows. */
async function mountList(options: UseListWithStatsOptions = {}) {
  let list!: Awaited<ReturnType<typeof useListWithStats>>;
  await mountSuspended(
    defineComponent({
      async setup() {
        list = await useListWithStats(
          ref({ type: "person", limit: 9, page: 1 } as Query),
          `list-${++lists}`,
          options,
        );
        return () => h("div");
      },
    }),
  );
  await flushPromises();
  return list;
}

beforeEach(() => {
  asked.length = 0;
  user.value = reader;
  loaded.value = true;
  vi.mocked(useCurrentUser).mockReturnValue(user as never);
  vi.mocked(useIsCurrentUserLoaded).mockReturnValue(loaded as never);
});

describe("useListWithStats", () => {
  it("asks as the reader, drafts and all", async () => {
    const { tableItems } = await mountList();

    expect(asked).toEqual([
      "people as Bearer token",
      "graph as Bearer token, drafts true",
    ]);
    expect(tableItems.value[0]!.experience).toBe(9);
  });

  it("asks for a public list as nobody, whoever is signed in", async () => {
    const { tableItems } = await mountList({ publicOnly: true });

    expect(asked).toEqual(AS_NOBODY);
    expect(tableItems.value[0]!.experience).toBe(4);
  });

  it("neither waits for a sign-in with a public list nor asks again after one", async () => {
    user.value = undefined;
    loaded.value = false;
    await mountList({ publicOnly: true });
    expect(asked).toEqual(AS_NOBODY);

    user.value = reader;
    loaded.value = true;
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(asked).toEqual(AS_NOBODY);
  });
});
