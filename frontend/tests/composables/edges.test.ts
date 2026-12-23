import { describe, it, expect, vi } from "vitest";
import { mountSuspended, registerEndpoint } from "@nuxt/test-utils/runtime";
import { flushPromises } from "@vue/test-utils";
import { defineComponent, h, shallowRef } from "vue";
import {
  currentFirst,
  onePerNode,
  useEdges,
  type EdgeNode,
} from "../../app/composables/edges";
import type { EdgeType, Node } from "../../shared/model";

function edge(
  id: string,
  type: EdgeType,
  from: string,
  visibility = true,
): EdgeNode {
  return {
    id,
    type,
    source: from,
    target: "company",
    label: type,
    visibility,
    richNode: { id: from, name: from } as unknown as Node,
  };
}

const ids = (edges: EdgeNode[]) => edges.map((e) => e.id);

describe("onePerNode", () => {
  it("collapses a second copy of the same relation", () => {
    const rows = onePerNode([
      edge("a", "owns", "katowice"),
      edge("b", "owns", "katowice"),
    ]);
    expect(ids(rows)).toEqual(["a"]);
  });

  it("prefers the published copy, so a live relation is not drawn as a draft", () => {
    const rows = onePerNode([
      edge("draft", "owns", "gliwice", false),
      edge("live", "owns", "gliwice"),
      edge("other draft", "owns", "gliwice", false),
    ]);
    expect(ids(rows)).toEqual(["live"]);
  });

  it("keeps different nodes apart, in the order they first came", () => {
    const rows = onePerNode([
      edge("gdansk", "owns", "gdansk"),
      edge("pkp", "owns", "pkp"),
      edge("pomorskie", "owns", "pomorskie"),
    ]);
    expect(ids(rows)).toEqual(["gdansk", "pkp", "pomorskie"]);
  });
});

describe("currentFirst", () => {
  it("puts the owners in order of name, and the former ones after them", () => {
    const former = (id: string, end_date: string) => ({
      ...edge(id, "owns", id),
      end_date,
    });
    const rows = [
      former("adam", "2014-03-07"),
      former("bank", "2023-06-01"),
      edge("żuraw", "owns", "żuraw"),
      edge("łódź", "owns", "łódź"),
    ];
    expect(ids(rows.toSorted(currentFirst))).toEqual([
      "łódź",
      "żuraw",
      "bank",
      "adam",
    ]);
  });
});

/** Which local graphs were asked for, in order. */
const graphsAsked: string[] = [];

registerEndpoint("/api/graph/local/undefined", () => {
  graphsAsked.push("undefined");
  return { nodes: {}, edges: [] };
});
registerEndpoint("/api/graph/local/osoba1", () => {
  graphsAsked.push("osoba1");
  return {
    nodes: {
      osoba1: { id: "osoba1", name: "Jan Testowy", entityType: "person" },
      firma1: { id: "firma1", name: "Firma Testowa", entityType: "place" },
    },
    edges: [
      { id: "job1", source: "osoba1", target: "firma1", type: "employed" },
    ],
  };
});

describe("useEdges", () => {
  it("asks for nothing until a node is chosen, then for that node", async () => {
    // The table's drawer starts with nobody in it, and the page waits for
    // this composable before it shows.
    const nodeId = shallowRef<string | undefined>(undefined);
    let edges: Awaited<ReturnType<typeof useEdges>> | undefined;
    await mountSuspended(
      defineComponent({
        async setup() {
          edges = await useEdges(nodeId);
          return () => h("div");
        },
      }),
    );
    await flushPromises();
    expect(graphsAsked).toEqual([]);
    expect(edges?.targets.value).toEqual([]);

    nodeId.value = "osoba1";
    await vi.waitFor(() => expect(graphsAsked).toEqual(["osoba1"]));
    await vi.waitFor(() =>
      expect(edges?.targets.value.map((edge) => edge.target)).toEqual([
        "firma1",
      ]),
    );
  });
});
