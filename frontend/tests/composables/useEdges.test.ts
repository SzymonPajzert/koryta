import { describe, it, expect, beforeEach, vi } from "vitest";
import { defineComponent, h, nextTick, ref } from "vue";
import { mountSuspended, registerEndpoint } from "@nuxt/test-utils/runtime";
import { flushPromises } from "@vue/test-utils";
import { localGraphUrl, useEdges } from "~/composables/edges";
import { clearNuxtData } from "#imports";

/** The ids /api/graph/local was asked about. */
const asked: string[] = [];
registerEndpoint("/api/graph/local/osoba1", () => {
  asked.push("osoba1");
  return {
    nodes: { osoba1: { name: "Jan" }, firma1: { name: "Orlen" } },
    edges: [{ source: "osoba1", target: "firma1", type: "employed" }],
  };
});

for (const missing of ["/api/graph/local/", "/api/graph/local/undefined"]) {
  registerEndpoint(missing, () => {
    asked.push(missing);
    return { nodes: {}, edges: [] };
  });
}

describe("useEdges", () => {
  beforeEach(() => {
    asked.length = 0;
    clearNuxtData();
  });

  // The table has no person open until a row is: it used to ask for
  // /api/graph/local/undefined in the meantime.
  it("asks nothing until there is an id, and asks for it once there is", async () => {
    const id = ref<string | undefined>(undefined);
    let edges: Awaited<ReturnType<typeof useEdges>> | undefined;
    await mountSuspended(
      defineComponent({
        async setup() {
          edges = await useEdges(id);
          return () => h("div");
        },
      }),
    );
    await flushPromises();
    expect(asked).toEqual([]);
    expect(edges!.targets.value).toEqual([]);

    id.value = "osoba1";
    await nextTick();
    await flushPromises();
    await vi.waitFor(() => expect(edges!.targets.value).toHaveLength(1));
    expect(asked).toEqual(["osoba1"]);
  });
});

describe("localGraphUrl", () => {
  it("is the same question for the lists and for a one-hop canvas", () => {
    expect(localGraphUrl("A", { latest: false })).toBe(
      "/api/graph/local/A?latest=false&distance=1",
    );
    expect(
      localGraphUrl("A", { latest: true, distance: 2, expand: ["C", "D"] }),
    ).toBe("/api/graph/local/A?latest=true&distance=2&expand=C,D");
  });
});
