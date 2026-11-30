import { describe, it, expect, vi } from "vitest";
import { mountSuspended, registerEndpoint } from "@nuxt/test-utils/runtime";
import { flushPromises } from "@vue/test-utils";
import { defineComponent, h, shallowRef } from "vue";
import {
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
  it("lists a gmina that both owns and seats the company once, as its owner", () => {
    // 131 companies in the 2026-09-27 export: the gmina they are registered in
    // also holds their shares, and „Właściciele" printed it twice.
    const rows = onePerNode(
      [edge("seat", "seat", "gmina"), edge("owns", "owns", "gmina")],
      ["owns", "seat"],
    );
    expect(ids(rows)).toEqual(["owns"]);
  });

  it("collapses a second copy of the same seat", () => {
    // 62 companies carry two seat edges from one region, written a second
    // apart in May, before edge ids were derived.
    const rows = onePerNode(
      [edge("a", "seat", "katowice"), edge("b", "seat", "katowice")],
      ["owns", "seat"],
    );
    expect(ids(rows)).toEqual(["a"]);
  });

  it("prefers the published copy, so a live relation is not drawn as a draft", () => {
    const rows = onePerNode(
      [
        edge("draft", "seat", "gliwice", false),
        edge("live", "seat", "gliwice"),
      ],
      ["owns", "seat"],
    );
    expect(ids(rows)).toEqual(["live"]);
  });

  it("puts the type ahead of publication", () => {
    // The row's remove button acts on the edge it holds. Under „Właściciele"
    // that has to be the ownership, drafted or not.
    const rows = onePerNode(
      [edge("seat", "seat", "gmina"), edge("owns", "owns", "gmina", false)],
      ["owns", "seat"],
    );
    expect(ids(rows)).toEqual(["owns"]);
  });

  it("keeps different nodes apart, in the order they first came", () => {
    const rows = onePerNode(
      [
        edge("gdansk", "owns", "gdansk"),
        edge("pkp", "owns", "pkp"),
        edge("pomorskie", "owns", "pomorskie"),
        edge("gdynia", "seat", "gdynia"),
      ],
      ["owns", "seat"],
    );
    expect(ids(rows)).toEqual(["gdansk", "pkp", "pomorskie", "gdynia"]);
  });

  it("keeps the first of equals when no preference is given", () => {
    const rows = onePerNode([
      edge("first", "owns", "gmina"),
      edge("second", "seat", "gmina"),
    ]);
    expect(ids(rows)).toEqual(["first"]);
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
