import { afterEach, describe, it, expect, vi } from "vitest";
import { enableAutoUnmount, mount, flushPromises } from "@vue/test-utils";
import { ref, type Ref } from "vue";
import { createVuetify } from "vuetify";
import * as components from "vuetify/components";
import * as directives from "vuetify/directives";
import PeopleList from "../../../app/components/card/PeopleList.vue";
import { useListWithStats } from "../../../app/composables/entity/listWithStats";

const vuetify = createVuetify({ components, directives });

// The mock factories are hoisted above the `vue` import, so they hand out refs
// created below rather than making their own.
const state = vi.hoisted(() => ({
  list: undefined as
    | {
        tableItems: Ref<unknown[]>;
        totalItems: Ref<number>;
        pending: Ref<boolean>;
      }
    | undefined,
}));

// Nuxt aliases the composable under both roots.
vi.mock("~~/app/composables/entity/listWithStats", () => ({
  useListWithStats: vi.fn(() => Promise.resolve(state.list)),
}));
vi.mock("~/composables/entity/listWithStats", () => ({
  useListWithStats: vi.fn(() => Promise.resolve(state.list)),
}));

const listResult = {
  tableItems: ref<unknown[]>([]),
  totalItems: ref(0),
  pending: ref(false),
};
state.list = listResult;

const reader = vi.hoisted(() => ({ user: null as { uid: string } | null }));
vi.mock("vuefire", () => ({
  useCurrentUser: vi.fn(() => ref(reader.user)),
  useFirestore: vi.fn(() => ({})),
  useFirebaseAuth: vi.fn(() => ({})),
}));

enableAutoUnmount(afterEach);

function mountCard() {
  return mount(
    {
      components: { PeopleList },
      // `region.people` deliberately disagrees with the list: it is the map's
      // precomputed, approved-only stat.
      template: `<Suspense><PeopleList :region="{ teryt: '1411', id: '1411', name: 'Powiat makowski', people: 1 }"/></Suspense>`,
    },
    {
      global: {
        plugins: [vuetify],
        stubs: { PartyChip: true, NuxtLink: { template: "<a><slot /></a>" } },
      },
    },
  );
}

const TARNOW = { teryt: "1263", id: "1263", d: "M 0 0", name: "Tarnów" };

/** The card with the powiat picked and let go in the page around it. */
const mountPicking = (region?: typeof TARNOW & { people?: number }) =>
  mount(
    {
      components: { PeopleList },
      data: () => ({ region }),
      template: `<Suspense><PeopleList :region="region" /></Suspense>`,
    },
    {
      attachTo: document.body,
      global: {
        plugins: [vuetify],
        stubs: { PartyChip: true, NuxtLink: { template: "<a><slot /></a>" } },
      },
    },
  );

describe("CardPeopleList", () => {
  it("counts the region link off the same query that fills the list", async () => {
    listResult.tableItems.value = [
      { id: "a", name: "Jan Kowalski", experience: 4 },
      { id: "b", name: "Anna Nowak", experience: 2 },
    ];
    listResult.totalItems.value = 2;

    const wrapper = mountCard();
    await flushPromises();

    expect(wrapper.text()).toContain("Jan Kowalski");
    expect(wrapper.text()).toContain("Anna Nowak");
    expect(wrapper.text()).toContain("(2 powiązania)");
    expect(wrapper.text()).not.toContain("(1 powiązanie)");
  });

  it("holds the count back until the list has loaded", async () => {
    listResult.tableItems.value = [];
    listResult.totalItems.value = 0;
    listResult.pending.value = true;

    const wrapper = mountCard();
    await flushPromises();

    expect(wrapper.text()).not.toContain("powiąza");
    listResult.pending.value = false;
  });

  it("lets the reader unpick the powiat from its header", async () => {
    listResult.tableItems.value = [];
    listResult.totalItems.value = 0;

    const wrapper = mountCard();
    await flushPromises();
    const close = wrapper.get('[data-testid="people-list-close"]');
    expect(close.attributes("aria-label")).toBe("Wróć do listy powiatów");
    await close.trigger("click");

    expect(wrapper.findComponent(PeopleList).emitted("close")).toHaveLength(1);
  });

  it("gives a person's work in whole years", async () => {
    listResult.tableItems.value = [
      { id: "a", name: "Jan Kowalski", experience: 21.8 },
      { id: "b", name: "Anna Nowak", experience: 0.4 },
    ];

    const wrapper = mountCard();
    await flushPromises();

    expect(wrapper.text()).toContain("22 lata pracy");
    expect(wrapper.text()).toContain("poniżej roku pracy");
  });

  it("holds the height of the rows that are coming", async () => {
    listResult.pending.value = true;
    const rows = async (people?: number) => {
      const wrapper = mountPicking({ ...TARNOW, people });
      await flushPromises();
      return wrapper.findAll(".v-skeleton-loader").length;
    };

    expect(await rows(125)).toBe(9);
    expect(await rows(3)).toBe(3);
    expect(await rows(0)).toBe(1);

    // Signed in, the list is the same one.
    reader.user = { uid: "u1" };
    expect(await rows(3)).toBe(3);
    reader.user = null;
    listResult.pending.value = false;
  });

  // The map counts published people for everybody, so the list beside it has
  // no drafts for a signed-in reader (decision on 2027-01-02). The table does,
  // and the row promises its count.
  it.each([
    ["nobody is signed in", null, undefined],
    ["somebody is", { uid: "u1" }, "public"],
  ])(
    "lists the public's people, and opens the table on them, when %s",
    async (_, user, visibility) => {
      reader.user = user;
      const wrapper = mountCard();
      await flushPromises();

      const asked = vi.mocked(useListWithStats).mock.lastCall!;
      expect(asked[2]).toMatchObject({ publicOnly: true });
      const row = wrapper
        .findAllComponents(components.VListItem)
        .find((item) => item.props("title") === "Zobacz cały region")!;
      expect(row.props("to")).toMatchObject({
        path: "/eksploruj/tabela",
        query: { teryt: "1411", visibility },
      });
      reader.user = null;
    },
  );

  it("says nothing of the rows that are coming to a screen reader", async () => {
    listResult.pending.value = true;
    const wrapper = mountPicking({ ...TARNOW, people: 2 });
    await flushPromises();

    const loaders = wrapper.findAll(".v-skeleton-loader");
    expect(loaders.map((row) => row.attributes("aria-hidden"))).toEqual([
      "true",
      "true",
    ]);
    listResult.pending.value = false;
  });

  it.each([
    ["over the screen", -82, 1],
    ["on the screen", 300, 0],
  ])(
    "brings the powiat's name into view when it is %s",
    async (_, top, times) => {
      const scroll = vi
        .spyOn(Element.prototype, "scrollIntoView")
        .mockImplementation(() => {});
      vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue({
        top,
      } as DOMRect);
      const wrapper = mountPicking();
      await flushPromises();
      await wrapper.setData({ region: TARNOW });
      await flushPromises();

      expect(scroll).toHaveBeenCalledTimes(times);
      vi.restoreAllMocks();
    },
  );

  it("shows nothing and asks for nobody until a powiat is picked", async () => {
    vi.mocked(useListWithStats).mockClear();
    const wrapper = mountPicking();
    await flushPromises();
    const asks = vi.mocked(useListWithStats).mock.calls[0]![2]!
      .enabled as () => boolean;

    expect(wrapper.find(".v-card").exists()).toBe(false);
    expect(asks()).toBe(false);

    await wrapper.setData({ region: TARNOW });
    expect(asks()).toBe(true);
    // The row it was picked from is gone: the reader is put on its name.
    await flushPromises();
    expect(document.activeElement?.textContent.trim()).toBe("Tarnów");
  });
});
