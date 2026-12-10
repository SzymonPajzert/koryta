import { describe, it, expect, vi, beforeEach } from "vitest";
import { defineComponent, h } from "vue";
import { mount, flushPromises } from "@vue/test-utils";
import { createVuetify } from "vuetify";
import * as components from "vuetify/components";
import * as directives from "vuetify/directives";
import AddSourcedEdgeDialog from "../../../app/components/article/AddSourcedEdgeDialog.vue";
import type { Link, NodeType } from "~~/shared/model";

const { mockAuthRequest } = vi.hoisted(() => ({ mockAuthRequest: vi.fn() }));

vi.mock("~/composables/auth", () => ({ authRequest: mockAuthRequest }));

const vuetify = createVuetify({ components, directives });

// Vuetify's overlay measures the viewport as it opens, and jsdom has neither of
// these. Without them the dialog throws before it renders anything.
global.ResizeObserver = class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver;
global.visualViewport = {
  width: 1024,
  height: 768,
  addEventListener: () => {},
  removeEventListener: () => {},
  dispatchEvent: () => true,
} as unknown as VisualViewport;

/** Stands in for the entity autocomplete, so a test can say who was picked. */
const PickerStub = defineComponent({
  props: { modelValue: { type: Object, default: undefined } },
  emits: ["update:modelValue"],
  setup: () => () => h("div"),
});

/** The foot of the dialog, whose switch has a test of its own
 * (../form/RelationActions.test.ts). */
const ActionsStub = defineComponent({
  props: { modelValue: Boolean, publishable: Boolean },
  emits: ["update:modelValue"],
  setup:
    (_props, { slots }) =>
    () =>
      h("div", slots.default?.()),
});

const jan: Link<NodeType> = {
  id: "jan",
  type: "person",
  name: "Jan Testowy",
  published: true,
};
const orlen: Link<NodeType> = {
  id: "orlen",
  type: "place",
  name: "Orlen",
  published: true,
};

function mountDialog() {
  return mount(AddSourcedEdgeDialog, {
    props: {
      modelValue: true,
      articleId: "article-1",
      articleName: "Zet o spółce",
    },
    global: {
      plugins: [vuetify],
      stubs: {
        FormEntityPicker: PickerStub,
        FormRelationActions: ActionsStub,
      },
    },
    attachTo: document.body,
  });
}

type Wrapper = ReturnType<typeof mountDialog>;

const actions = (wrapper: Wrapper) => wrapper.getComponent(ActionsStub);

/** Says who the relation is about, and with whom. */
async function pick(
  wrapper: Wrapper,
  from: Link<NodeType>,
  to: Link<NodeType>,
) {
  const [first, second] = wrapper.findAllComponents(PickerStub);
  first!.vm.$emit("update:modelValue", from);
  second!.vm.$emit("update:modelValue", to);
  await flushPromises();
}

async function submit() {
  document
    .querySelector<HTMLButtonElement>('[data-testid="sourced-edge-submit"]')!
    .click();
  await flushPromises();
}

describe("ArticleAddSourcedEdgeDialog", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAuthRequest.mockResolvedValue({ id: "edge-new" });
    document.body.innerHTML = "";
  });

  it("adds a draft citing the article, unless the switch is on", async () => {
    const wrapper = mountDialog();
    await pick(wrapper, jan, orlen);
    expect(actions(wrapper).props()).toEqual({
      modelValue: false,
      publishable: true,
    });
    await submit();

    expect(mockAuthRequest).toHaveBeenCalledWith("/api/edges/create", {
      method: "POST",
      body: expect.objectContaining({
        source: "jan",
        target: "orlen",
        type: "employed",
        references: ["article-1"],
        publish: false,
      }),
    });
  });

  it("asks for the relation on the site at once with the switch on", async () => {
    const wrapper = mountDialog();
    await pick(wrapper, jan, orlen);
    actions(wrapper).vm.$emit("update:modelValue", true);
    await submit();

    expect(mockAuthRequest.mock.calls[0]![1].body).toMatchObject({
      publish: true,
    });
  });

  it.each([
    ["first", { ...jan, published: false }, orlen],
    ["second", jan, { ...orlen, published: false }],
  ])("tells the switch when the %s page is a draft", async (_, from, to) => {
    const wrapper = mountDialog();
    await pick(wrapper, from, to);

    expect(actions(wrapper).props("publishable")).toBe(false);
  });

  it("starts with the switch off every time it opens", async () => {
    const wrapper = mountDialog();
    actions(wrapper).vm.$emit("update:modelValue", true);
    await flushPromises();
    expect(actions(wrapper).props("modelValue")).toBe(true);

    await wrapper.setProps({ modelValue: false });
    await wrapper.setProps({ modelValue: true });
    await flushPromises();

    expect(actions(wrapper).props("modelValue")).toBe(false);
  });
});
