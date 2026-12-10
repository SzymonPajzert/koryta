import { describe, it, expect, afterEach } from "vitest";
import { mountSuspended } from "@nuxt/test-utils/runtime";
import { enableAutoUnmount } from "@vue/test-utils";
import { mdiBankOutline, mdiFlashOutline } from "@mdi/js";
import { VSelect } from "vuetify/components";
import CategorySelect from "../../../app/components/form/CategorySelect.vue";

global.ResizeObserver = class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

enableAutoUnmount(afterEach);

const mount = (modelValue: string[] | null = null) =>
  mountSuspended(CategorySelect, { props: { modelValue } });

type Wrapper = Awaited<ReturnType<typeof mount>>;

const select = (wrapper: Wrapper) => wrapper.getComponent(VSelect);
const list = (wrapper: Wrapper, open: boolean) =>
  select(wrapper).vm.$emit("update:menu", open);
const tick = (wrapper: Wrapper, values: string[]) =>
  select(wrapper).vm.$emit("update:modelValue", values);
const applied = (wrapper: Wrapper) =>
  (wrapper.emitted("update:modelValue") ?? []).map(([value]) => value);

describe("the category select", () => {
  it("offers the sectors, and what narrows them after a line", async () => {
    const wrapper = await mount();
    const items = select(wrapper).props("items") as {
      value: string;
      props?: Record<string, unknown>;
    }[];

    expect(items.map((item) => item.value)).toEqual([
      "szpitale",
      "przychodnie",
      "wodociagi",
      "cieplownictwo",
      "energetyka",
      "odpady",
      "koleje",
      "komunikacja-miejska",
      "sport",
      "obronnosc",
      "skarb-panstwa",
      "w-likwidacji",
      "w-upadlosci",
    ]);
    expect(
      items.filter((item) => item.props).map((item) => item.value),
    ).toEqual(["skarb-panstwa"]);
  });

  it("shows what is chosen as chips with the categories' icons", async () => {
    const wrapper = await mount(["energetyka", "skarb-panstwa"]);

    const chips = wrapper.findAll(".v-chip");
    expect(chips.map((chip) => chip.text())).toEqual([
      "Energetyka",
      "Skarb Państwa",
    ]);
    expect(
      chips.map((chip) =>
        chip.get(".v-chip__prepend svg path").attributes("d"),
      ),
    ).toEqual([mdiFlashOutline, mdiBankOutline]);
  });

  it("applies what was ticked when the list closes, and once", async () => {
    const wrapper = await mount(["energetyka"]);

    list(wrapper, true);
    tick(wrapper, ["energetyka", "skarb-panstwa"]);
    tick(wrapper, ["energetyka", "skarb-panstwa", "koleje"]);
    expect(applied(wrapper)).toEqual([]);

    list(wrapper, false);
    expect(applied(wrapper)).toEqual([
      ["energetyka", "koleje", "skarb-panstwa"],
    ]);
  });

  it("shows what is ticked while the list is open", async () => {
    const wrapper = await mount(["energetyka"]);

    list(wrapper, true);
    tick(wrapper, ["koleje", "energetyka"]);
    await wrapper.vm.$nextTick();
    expect(wrapper.findAll(".v-chip").map((chip) => chip.text())).toEqual([
      "Energetyka",
      "Koleje",
    ]);
  });

  it("asks nothing again when the list closes on the same choice", async () => {
    const wrapper = await mount(["energetyka"]);

    list(wrapper, true);
    tick(wrapper, []);
    tick(wrapper, ["energetyka"]);
    list(wrapper, false);
    expect(applied(wrapper)).toEqual([]);
  });

  it("applies a chip taken off, or all of them, at once", async () => {
    const wrapper = await mount(["energetyka", "koleje"]);

    tick(wrapper, ["koleje"]);
    expect(applied(wrapper)).toEqual([["koleje"]]);

    tick(wrapper, []);
    expect(applied(wrapper).at(-1)).toBeNull();
  });

  it("opens the list from a press on a chip, and not on its x", async () => {
    const wrapper = await mount(["skarb-panstwa"]);
    const opened = () => select(wrapper).emitted("update:menu");

    await wrapper.get(".v-chip__close").trigger("mousedown");
    expect(opened()).toBeUndefined();

    await wrapper.get(".v-chip__content").trigger("mousedown");
    expect(opened()).toEqual([[true]]);
  });

  it("follows the filter where it changes by itself", async () => {
    const wrapper = await mount(["energetyka"]);

    list(wrapper, true);
    tick(wrapper, ["energetyka", "koleje"]);
    await wrapper.setProps({ modelValue: null });
    expect(wrapper.findAll(".v-chip")).toHaveLength(0);

    list(wrapper, false);
    expect(applied(wrapper)).toEqual([]);
  });
});
