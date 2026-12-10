import { beforeEach, describe, expect, it } from "vitest";
import { mountSuspended } from "@nuxt/test-utils/runtime";
import { flushPromises } from "@vue/test-utils";
import TagMenu from "../../../app/components/party/TagMenu.vue";
import TagAdd from "../../../app/components/party/TagAdd.vue";

// Vuetify's overlay observes resizes, which the test DOM cannot.
global.ResizeObserver = class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as never;

/** The menu is teleported to the body, so it is read from the document. */
const inMenu = (id: string) =>
  document.querySelector<HTMLElement>(
    `.v-overlay-container [data-testid="${id}"]`,
  );

async function open(
  wrapper: { get: (s: string) => { trigger: (e: string) => Promise<void> } },
  id: string,
) {
  await wrapper.get(`[data-testid="${id}"]`).trigger("click");
  await flushPromises();
  await new Promise((resolve) => setTimeout(resolve, 0));
}

beforeEach(() => {
  document.body.innerHTML = "";
});

describe("PartyTagMenu", () => {
  const mount = (props: Record<string, unknown> = {}) =>
    mountSuspended(TagMenu, { props: { party: "PSL", ...props } });

  it("is the tag itself, as the page draws it", async () => {
    const own = await mount();
    expect(own.get("button .chip").classes()).not.toContain("chip--connected");

    const tied = await mount({ tie: "connected", note: "Powiązanie" });
    expect(tied.get("button .chip").classes()).toContain("chip--connected");
    expect(tied.get("button").attributes("title")).toBe("Powiązanie");
  });

  it("makes the person's own party only a tie", async () => {
    const wrapper = await mount();
    await open(wrapper, "party-tag-PSL");

    inMenu("party-tag-tie")!.click();

    expect(wrapper.emitted("set")).toEqual([[false]]);
  });

  it("makes a tie the person's own party", async () => {
    const wrapper = await mount({ tie: "backing", note: "Poparcie" });
    await open(wrapper, "party-tag-PSL");

    inMenu("party-tag-own")!.click();

    expect(wrapper.emitted("set")).toEqual([[true]]);
  });

  it("says why the tag is pale, and nothing on the answer it already has", async () => {
    const wrapper = await mount({ tie: "backing", note: "Poparcie 2018" });
    await open(wrapper, "party-tag-PSL");

    expect(inMenu("party-tag-tie")!.textContent).toContain("Poparcie 2018");
    inMenu("party-tag-tie")!.click();

    expect(wrapper.emitted("set")).toBeUndefined();
  });

  it("takes the party off", async () => {
    const wrapper = await mount();
    await open(wrapper, "party-tag-PSL");

    inMenu("party-tag-remove")!.click();

    expect(wrapper.emitted("remove")).toHaveLength(1);
  });
});

describe("PartyTagAdd", () => {
  it("offers the parties the person has no tag of", async () => {
    const wrapper = await mountSuspended(TagAdd, {
      props: { held: ["PO", "PSL"] },
    });
    await open(wrapper, "party-tag-add");

    expect(inMenu("party-tag-add-PO")).toBeNull();
    inMenu("party-tag-add-PiS")!.click();

    expect(wrapper.emitted("add")).toEqual([["PiS"]]);
  });
});
