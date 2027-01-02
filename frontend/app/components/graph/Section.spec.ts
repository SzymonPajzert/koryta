import { describe, it, expect, vi } from "vitest";
import { mountSuspended } from "@nuxt/test-utils/runtime";
import Section from "./Section.vue";

/** Whether the reader is on a phone, set before a mount. Marked as a ref for
 * the template, which reads it as one: `ref` itself is not in yet when the
 * mocks are. */
const display = vi.hoisted(() => ({
  smAndDown: { __v_isRef: true, value: false },
}));
vi.mock("vuetify", async (importOriginal) => ({
  ...(await importOriginal<typeof import("vuetify")>()),
  useDisplay: () => display,
}));
vi.mock("./Container.vue", () => ({
  default: {
    name: "GraphContainer",
    props: ["focusNodeId", "maxDepth", "source", "layout", "height"],
    emits: ["settled"],
    template: "<div class='graph-panel' />",
  },
}));

async function mount(props: Record<string, unknown>, phone = false) {
  display.smAndDown.value = phone;
  const wrapper = await mountSuspended(Section, {
    props: { focusNodeId: "p1", ...props },
  });
  return {
    wrapper,
    panel: () => wrapper.findComponent({ name: "GraphContainer" }),
    button: () => wrapper.find("button"),
    classes: () => wrapper.get(".graph-section").classes(),
  };
}

describe("GraphSection", () => {
  it("draws the graph on a computer, and holds its place until it answers", async () => {
    const layout = { nodes: {}, edges: [], nodeGroups: [] };
    const { wrapper, panel, button, classes } = await mount({
      maxDepth: 2,
      layout,
    });
    await vi.waitFor(() => expect(panel().exists()).toBe(true));
    expect(panel().props()).toMatchObject({
      focusNodeId: "p1",
      maxDepth: 2,
      layout,
      height: 520,
    });
    expect(classes()).toContain("graph-section--waiting");
    // The phone's button, hidden from a computer by class.
    expect(button().element.closest(".hidden-md-and-up")).not.toBeNull();

    panel().vm.$emit("settled");
    await wrapper.vm.$nextTick();
    expect(classes()).not.toContain("graph-section--waiting");
    expect(wrapper.emitted("settled")).toHaveLength(1);
  });

  it("gives a phone the button first", async () => {
    const { panel, button } = await mount({}, true);
    expect(panel().exists()).toBe(false);

    await button().trigger("click");
    await vi.waitFor(() => expect(panel().exists()).toBe(true));
    expect(button().exists()).toBe(false);
  });

  it("waits for the button on a computer too when asked to, holding no place", async () => {
    const { wrapper, panel, button, classes } = await mount({
      focusNodeId: "",
      source: "/api/graph/article/a",
      height: 460,
      onRequest: true,
    });
    expect(panel().exists()).toBe(false);
    expect(button().text()).toBe("Pokaż graf powiązań");
    // Drawn on every screen, over no frame of a graph that is not coming yet.
    expect(button().element.closest(".hidden-md-and-up")).toBeNull();
    expect(classes()).toEqual(["graph-section", "graph-section--on-request"]);

    await button().trigger("click");
    expect(wrapper.emitted("update:open")).toEqual([[true]]);
    // At once, before the panel's own code is in: the click excuses it.
    expect(classes()).toContain("graph-section--open");
    expect(classes()).toContain("graph-section--waiting");
    await vi.waitFor(() => expect(panel().exists()).toBe(true));
    expect(panel().props()).toMatchObject({
      source: "/api/graph/article/a",
      height: 460,
    });
  });
});
