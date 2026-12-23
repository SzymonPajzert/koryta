import { describe, it, expect, vi, beforeEach } from "vitest";
import { mountSuspended } from "@nuxt/test-utils/runtime";
import type { VueWrapper } from "@vue/test-utils";
import { clearNuxtState } from "#app";
import { ref, computed } from "vue";
import { mdiCheckboxBlankOutline, mdiCheckboxMarked } from "@mdi/js";
import Container from "./Container.vue";
import { createVuetify } from "vuetify";
import * as components from "vuetify/components";
import * as directives from "vuetify/directives";
import { brand, contrastRatio, themeColors } from "~~/shared/colors";

const vuetify = createVuetify({ components, directives });

/** What the real composable hands back, minus the fetch. `maxDepth` is captured
 * so the depth control can be checked against the url the container would ask
 * for. */
const asked: { maxDepth?: unknown }[] = [];

/** What the canvas is holding, for the tests that care what the legend makes of
 * it. Reset per test by `beforeEach`. */
let nodes: Record<string, Record<string, unknown>> = {};
let edges: Record<string, unknown>[] = [];

vi.mock("~/composables/graph", () => {
  return {
    useGraph: vi.fn().mockImplementation((opts: { maxDepth?: unknown }) => {
      asked.push(opts);
      return {
        nodesFiltered: computed(() => nodes),
        edgesFiltered: computed(() => edges),
        ready: ref(true),
        omitted: computed(() => 0),
      };
    }),
  };
});

describe("GraphContainer unit tests", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    asked.length = 0;
    nodes = { "2": { name: "Orlen", type: "rect", color: "#6b7a83" } };
    edges = [];
    // Shared state, so that a reader keeps the descriptions across pages -
    // and so across tests too, which all run in one Nuxt app. Each starts off.
    clearNuxtState("graph-edge-labels");
  });

  it("names what the reader picked, and offers its page", async () => {
    const component = await mountSuspended(Container, {
      global: { plugins: [vuetify], stubs: { GraphCanvas: true } },
      props: { focusNodeId: "1" },
    });

    expect(component.exists()).toBe(true);
    // Nothing picked yet: the footer says how to use the canvas rather than
    // sitting empty.
    expect(component.text()).toContain("Najedź na węzeł");

    const canvas = component.findComponent({ name: "GraphCanvas" });
    canvas.vm.$emit("select", "2");
    await component.vm.$nextTick();

    expect(component.text()).toContain("Orlen");
    expect(component.text()).toContain("Otwórz stronę");
  });

  it("asks for the reach the page wanted", async () => {
    await mountSuspended(Container, {
      global: { plugins: [vuetify], stubs: { GraphCanvas: true } },
      props: { focusNodeId: "1", maxDepth: 2 },
    });

    // A ref rather than a number: the bar above the canvas lets the reader
    // change it, and the url has to follow.
    expect(asked[0]?.maxDepth).toMatchObject({ value: 2 });
  });

  it("explains what the nodes are", async () => {
    const component = await mountSuspended(Container, {
      global: { plugins: [vuetify], stubs: { GraphCanvas: true } },
      props: { focusNodeId: "1" },
    });

    expect(component.text()).toContain("Osoba");
    expect(component.text()).toContain("Instytucja");
    expect(component.text()).toContain("Region");
  });

  it("names the party colours the canvas is actually using", async () => {
    nodes = {
      "2": { name: "Jan Kowalski", type: "circle", parties: ["PiS"] },
      "3": { name: "Anna Nowak", type: "circle", parties: ["Nowa Lewica"] },
      // Same red as Nowa Lewica - the same party renamed - so the legend has
      // to say so on one line rather than draw the swatch twice.
      "4": { name: "Piotr Wójcik", type: "circle", parties: ["SLD"] },
      // No colour of its own, so it is drawn as „Inne” - a tie to a party the
      // site does not paint - and is counted on that line, not on its own.
      "5": { name: "Ewa Lis", type: "circle", parties: ["Kukiz'15"] },
      // „Inne” is passed over for the party that is named, so this is one
      // more PiS and no second „Inne”.
      "6": { name: "Adam Nowicki", type: "circle", parties: ["Inne", "PiS"] },
      // Its own wine since 2026-11-28.
      "7": { name: "Marta Zszywka", type: "circle", parties: ["Razem"] },
    };

    const component = await mountSuspended(Container, {
      global: { plugins: [vuetify], stubs: { GraphCanvas: true } },
      props: { focusNodeId: "1" },
    });

    const legend = component.get('[data-testid="graph-legend"]');
    expect(legend.text()).toContain("PiS");
    expect(legend.text()).toContain("Nowa Lewica / SLD");
    expect(legend.text()).toContain("Razem");
    expect(legend.text()).not.toContain("Kukiz");
    expect(legend.text()).toContain("Inne");
    // PO is nobody's here, and a legend listing all eight parties would be
    // longer than the graph it explains.
    expect(legend.text()).not.toContain("PO");
    // The plain grey stops being "a person" once a colour means something -
    // and with „Inne” on a line of its own, what it means is no party at all.
    expect(legend.text()).toContain("Osoba: brak partii");
    expect(legend.text()).not.toContain("inne / brak partii");

    const swatches = legend.findAll("circle").map((c) => c.attributes("fill"));
    expect(swatches).toContain("#073b76");
    expect(swatches).toContain("#D40E20");
    expect(swatches).toContain("#871057");
    expect(swatches.filter((fill) => fill === "#c3c2b7")).toHaveLength(1);
  });

  it("stands the legend in the bar with nothing to fold it away", async () => {
    const component = await mountSuspended(Container, {
      global: { plugins: [vuetify], stubs: { GraphCanvas: true } },
      props: { focusNodeId: "1" },
    });

    expect(component.find('[data-testid="graph-legend"]').exists()).toBe(true);
    // The fold button defaulted to open and reset to open on every fresh
    // document, so it never bought back the room it promised.
    expect(component.find('[data-testid="graph-legend-toggle"]').exists()).toBe(
      false,
    );
  });

  it("names the line styles the canvas is actually drawing", async () => {
    edges = [
      { source: "1", target: "2", type: "employed" },
      // Drawn the same grey dash, so they are one entry and not three - the
      // legend would otherwise claim a distinction the canvas is not making.
      { source: "3", target: "1", type: "mentions" },
      { source: "4", target: "1", type: "comment" },
    ];

    const component = await mountSuspended(Container, {
      global: { plugins: [vuetify], stubs: { GraphCanvas: true } },
      props: { focusNodeId: "1" },
    });

    const legend = component.get('[data-testid="graph-edge-legend"]');
    expect(legend.text()).toContain("Zatrudnienie");
    expect(legend.text()).toContain("Wzmianka w artykule lub notatce");
    // Nothing on this canvas is a seat or a candidacy, and a legend listing
    // every relation the site knows would be longer than the graph.
    expect(legend.text()).not.toContain("Siedziba");
    expect(legend.text()).not.toContain("Kandydatura");

    const lines = legend.findAll("line");
    expect(lines).toHaveLength(2);
    // The question the reader asked: employment is the one solid line, and
    // everything else is dashed.
    expect(lines[0]?.attributes("stroke-dasharray")).toBeUndefined();
    expect(lines[1]?.attributes("stroke-dasharray")).toBe("2 4");
  });

  it("says nothing about lines when the canvas draws none", async () => {
    const component = await mountSuspended(Container, {
      global: { plugins: [vuetify], stubs: { GraphCanvas: true } },
      props: { focusNodeId: "1" },
    });

    expect(component.find('[data-testid="graph-edge-legend"]').exists()).toBe(
      false,
    );
  });

  it("asks the canvas for edge labels only once the reader does", async () => {
    const component = await mountSuspended(Container, {
      global: { plugins: [vuetify], stubs: { GraphCanvas: true } },
      props: { focusNodeId: "1" },
    });

    const canvas = component.findComponent({ name: "GraphCanvas" });
    const toggle = component.get('[data-testid="graph-edge-labels-toggle"]');

    // Off to begin with: at two hops there are more labels than there is room.
    expect(canvas.props("edgeLabels")).toBe(false);
    expect(toggle.attributes("aria-checked")).toBe("false");

    await toggle.trigger("click");
    expect(canvas.props("edgeLabels")).toBe(true);
    expect(toggle.attributes("aria-checked")).toBe("true");
  });

  it("says whether the descriptions are on with its box, not its words", async () => {
    const component = await mountSuspended(Container, {
      global: { plugins: [vuetify], stubs: { GraphCanvas: true } },
      props: { focusNodeId: "1" },
    });

    const button = edgeLabelsButton(component);
    const off = {
      text: button.text(),
      box: boxOf(button),
    };

    await button.trigger("click");

    // The same words either way: words that changed with the state would
    // change the button's width, and a click would move the controls to the
    // other row of the bar.
    expect(off.text).toContain("Opisy na liniach");
    expect(button.text()).toBe(off.text);
    // So it is the box that says which way it is set.
    expect(off.box).toBe(mdiCheckboxBlankOutline);
    expect(boxOf(button)).toBe(mdiCheckboxMarked);
  });

  it("draws the ticked toggle in an ink that can be read", async () => {
    const component = await mountSuspended(Container, {
      global: { plugins: [vuetify], stubs: { GraphCanvas: true } },
      props: { focusNodeId: "1" },
    });

    const button = edgeLabelsButton(component);
    await button.trigger("click");

    // Not `primary`, the pale sage fill: at 1.85:1 on white the label would
    // look switched off just as it was switched on. Read as a token rather
    // than a hex, as the home explorer's test does.
    const token = button
      .classes()
      .find((name: string) => name.startsWith("text-") && name !== "text-none")
      ?.replace(/^text-/, "");
    expect(token, "the ticked toggle carries no colour class").toBeDefined();
    const palette: Record<string, string> = { ...themeColors, ...brand };
    const hex = palette[token!];
    expect(hex, `${token} is not a colour this test knows`).toBeDefined();
    expect(contrastRatio(hex!, "#ffffff")).toBeGreaterThanOrEqual(4.5);
  });
});

/** The descriptions toggle as a component, for its props: see `boxOf`. */
function edgeLabelsButton(
  component: Awaited<ReturnType<typeof mountSuspended>>,
): VueWrapper {
  const button = component
    .findAllComponents({ name: "VBtn" })
    .find(
      (btn: VueWrapper) =>
        btn.attributes("data-testid") === "graph-edge-labels-toggle",
    );
  if (!button) throw new Error("no descriptions toggle in the bar");
  return button;
}

/** The box the toggle is drawn with, read off its props rather than its
 * markup: this spec's Vuetify has no svg icon set, so it draws an mdi path as a
 * class name. */
function boxOf(button: VueWrapper): string | undefined {
  return (button.props() as { prependIcon?: string }).prependIcon;
}
