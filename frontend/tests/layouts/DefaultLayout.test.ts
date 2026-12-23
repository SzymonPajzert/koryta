import { describe, it, expect, vi, beforeEach } from "vitest";
import { ref } from "vue";
import { clearNuxtState } from "#imports";
import { flushPromises, mount } from "@vue/test-utils";
import { mockNuxtImport } from "@nuxt/test-utils/runtime";
import { authRequest, useAuthState } from "../../app/composables/auth";
import DefaultLayout from "../../app/layouts/default.vue";
import type { MockAuthState } from "../shared/types";

import { createVuetify } from "vuetify";

// Mock dependencies
vi.mock("../../app/composables/auth");

vi.mock("vuetify", async () => {
  const actual = await vi.importActual("vuetify");
  return {
    ...actual,
    useDisplay: () => ({ mdAndUp: { value: true } }),
  };
});
const vuetify = createVuetify();

// mockNuxtImport is hoisted above the module body, so the route has to be too.
// Each test sets the path before it mounts.
const route = vi.hoisted(() => ({
  path: "/",
  meta: {} as Record<string, unknown>,
}));
mockNuxtImport("useRoute", () => () => route);

function mountLayout(
  isAdmin = false,
  {
    isDatascience = false,
    isOwner = false,
    config = ref<Record<string, unknown>>({}),
  } = {},
) {
  vi.mocked(useAuthState).mockReturnValue({
    user: ref({ uid: "test-admin" }),
    isAdmin: ref(isAdmin),
    isOwner: ref(isOwner),
    isDatascience: ref(isDatascience),
    userConfig: { data: config },
    logout: vi.fn(),
  } as MockAuthState);

  return mount(DefaultLayout, {
    global: {
      plugins: [vuetify],
      stubs: {
        NuxtPage: true,
        DialogMulti: true,
        OmniSearch: true,
        "v-app-bar": {
          template: "<div><slot /><slot name='append' /></div>",
        },
        "v-app-bar-title": true,
        "v-spacer": true,
        "v-btn": {
          template: "<button :to='to' :data-active='active'><slot /></button>",
          props: ["to", "active"],
        },
        "v-icon": true,
        "v-avatar": { template: "<span><slot /></span>" },
        "v-img": {
          template: "<img :src='src' @error='$emit(\"error\")' />",
          props: ["src"],
          emits: ["error"],
        },
        "v-main": { template: "<div><slot /></div>" },
        "v-toolbar": { template: "<div><slot /></div>" },
        "v-container": { template: "<div><slot /></div>" },
        // Open, in place: the real menu draws its list only once clicked,
        // and then outside the toolbar.
        "v-menu": {
          template:
            "<div data-menu><slot name='activator' :props='{}' /><div data-menu-list><slot /></div></div>",
        },
        // Drawn in place as well, hovered or not.
        "v-tooltip": {
          template:
            "<div><slot name='activator' :props='{}' /><div v-if='!disabled' data-tip><slot /></div></div>",
          props: ["disabled"],
        },
        "v-list": { template: "<div><slot /></div>" },
        "v-list-item": {
          template:
            "<a :data-to='typeof to === \"string\" ? to : JSON.stringify(to)' :data-subtitle='subtitle' :href='href'>{{ title }}</a>",
          props: ["to", "href", "title", "subtitle"],
        },
      },
    },
  });
}

/** The toolbar is client-only, so it is there a tick after mounting. */
async function toolbarButton(
  wrapper: ReturnType<typeof mountLayout>,
  label: string,
) {
  await flushPromises();
  return wrapper.findAll("button").find((b) => b.text() === label);
}

/** The entries of the menu under `label`, in order. */
async function menuEntries(
  wrapper: ReturnType<typeof mountLayout>,
  label: string,
) {
  await flushPromises();
  const menu = wrapper
    .findAll("[data-menu]")
    .find((node) => node.find("button").text() === label);
  return (menu?.findAll("[data-menu-list] a") ?? []).map((entry) => ({
    title: entry.text(),
    to: entry.attributes("data-to"),
  }));
}

describe("DefaultLayout", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(authRequest).mockReset();
    clearNuxtState(["admin-waiting", "admin-waiting-asked"]);
    route.path = "/";
    route.meta = {};
  });

  it("mounts successfully", async () => {
    const wrapper = mountLayout();

    expect(wrapper.exists()).toBe(true);
  });

  it("gives every signed-in reader Rewizje, Aktywność and Zespół", async () => {
    const wrapper = mountLayout();

    for (const label of ["Rewizje", "Aktywność", "Zespół"]) {
      expect(await toolbarButton(wrapper, label)).toBeDefined();
    }
    expect(await toolbarButton(wrapper, "Admin")).toBeUndefined();
  });

  // An expired Google photo drew nothing, and on a phone the account's only
  // control in the bar went with it.
  it("puts the account icon where the reader's photo does not load", async () => {
    const config = ref<Record<string, unknown>>({
      photoURL: "https://photos.example/old",
    });
    const wrapper = mountLayout(false, { config });
    await flushPromises();
    const account = () => wrapper.get("button[to='/profil']");
    expect(account().get("img").attributes("src")).toBe(
      "https://photos.example/old",
    );

    await account().get("img").trigger("error");
    expect(account().find("img").exists()).toBe(false);
    expect(account().find("v-icon-stub").exists()).toBe(true);

    config.value = { photoURL: "https://photos.example/new" };
    await flushPromises();
    expect(account().get("img").attributes("src")).toBe(
      "https://photos.example/new",
    );
  });

  it("folds the admin pages into one Admin menu", async () => {
    const wrapper = mountLayout(true);

    expect(await toolbarButton(wrapper, "Admin")).toBeDefined();
    // The buttons it replaced are not in the strip any more.
    for (const label of ["Kolejka", "Notatki", "Zgłoszenia"]) {
      expect(await toolbarButton(wrapper, label)).toBeUndefined();
    }
  });

  it("puts QA and its problems in the Zespół menu, for everybody", async () => {
    const wrapper = mountLayout();

    const titles = (await menuEntries(wrapper, "Zespół")).map((e) => e.title);
    expect(titles).toEqual([
      "QA - zmiany do sprawdzenia",
      "Problemy z QA",
      "Nowy bug w GitHubie",
    ]);
  });

  it("links the menu's problems to the tab that shows them", async () => {
    const wrapper = mountLayout();

    const problems = (await menuEntries(wrapper, "Zespół")).find(
      (entry) => entry.title === "Problemy z QA",
    );
    expect(JSON.parse(problems!.to!)).toEqual({
      path: "/qa",
      query: { widok: "problemy" },
    });
  });

  // One place for what is wrong: the reports sit beside the QA problems they
  // include, not in a second menu.
  it("gives an admin the reports beside them, and not under Admin", async () => {
    const wrapper = mountLayout(true);

    expect(await menuEntries(wrapper, "Zespół")).toEqual([
      { title: "QA - zmiany do sprawdzenia", to: "/qa" },
      { title: "Problemy z QA", to: expect.stringContaining("problemy") },
      { title: "Zgłoszenia", to: "/admin/opinie" },
      { title: "Nowy bug w GitHubie", to: undefined },
    ]);
    const admin = (await menuEntries(wrapper, "Admin")).map((e) => e.title);
    expect(admin).toEqual([
      "Panel administracyjny",
      "Kolejka zmian",
      "Notatki",
      "Oświadczenia majątkowe",
      "Blog",
    ]);
  });

  // The readings of BIP declarations are every administrator's to work
  // through, as the review queue and the notes are.
  it("lists the declarations' overview under Admin", async () => {
    const entries = await menuEntries(mountLayout(true), "Admin");

    expect(entries).toContainEqual({
      title: "Oświadczenia majątkowe",
      to: "/admin/oswiadczenia",
    });
    expect(
      (await menuEntries(mountLayout(false), "Admin")).map((e) => e.title),
    ).not.toContain("Oświadczenia majątkowe");
  });

  // Posts written on the site are an administrator's to write and publish.
  it("lists the blog editor under Admin, for administrators only", async () => {
    expect(await menuEntries(mountLayout(true), "Admin")).toContainEqual({
      title: "Blog",
      to: "/admin/blog",
    });
    const member = mountLayout(false, { isDatascience: true });
    expect(
      (await menuEntries(member, "Admin")).map((entry) => entry.title),
    ).not.toContain("Blog");
  });

  // /admin/procesy is the datascience group's, and the group is not only
  // administrators: its entry is under Admin for an administrator in it, and
  // somebody in it alone gets the menu with that entry and none of the panel's.
  it("gives the datascience group Procesy under Admin", async () => {
    const admin = mountLayout(true, { isDatascience: true });
    expect(
      (await menuEntries(admin, "Admin")).map((entry) => entry.title),
    ).toEqual([
      "Panel administracyjny",
      "Kolejka zmian",
      "Notatki",
      "Oświadczenia majątkowe",
      "Blog",
      "Procesy",
    ]);

    const member = mountLayout(false, { isDatascience: true });
    expect(await menuEntries(member, "Admin")).toEqual([
      { title: "Procesy", to: "/admin/procesy" },
    ]);
  });

  // What makes a page the admin's is its middleware, as it is for the router:
  // /admin/rewizje sits under /admin but takes any signed-in reader - and that
  // holds for the review queue too, now a section of it: "Kolejka zmian" in
  // the menu lands on a page that lights "Rewizje", not this menu.
  it.each([
    ["/admin/notatki", "admin"],
    ["/admin/krawedzie/", "admin"],
    ["/admin/krawedzie", ["auth", "admin"]],
    ["/admin/blog", "admin"],
  ])("lights the Admin menu on %s", async (path, middleware) => {
    route.path = path;
    route.meta = { middleware };
    const wrapper = mountLayout(true);

    const admin = await toolbarButton(wrapper, "Admin");
    expect(admin?.attributes("data-active")).toBe("true");
    expect(admin?.attributes("aria-current")).toBe("true");
  });

  // Its gate is not `admin`, and it is lit for the group's members who are not
  // administrators as much as for those who are.
  it.each([true, false])(
    "lights the Admin menu on /admin/procesy (admin: %s)",
    async (isAdmin) => {
      route.path = "/admin/procesy";
      route.meta = { middleware: "datascience" };
      const wrapper = mountLayout(isAdmin, { isDatascience: true });

      const admin = await toolbarButton(wrapper, "Admin");
      expect(admin?.attributes("data-active")).toBe("true");
      expect(admin?.attributes("aria-current")).toBe("true");
    },
  );

  // /admin/opinie is an admin's page, but its entry is under "Zespół" now.
  it.each([
    ["/admin/rewizje", "auth"],
    ["/admin/rewizje/abc123", "auth"],
    ["/", undefined],
    ["/admin/opinie", "admin"],
  ])("leaves the Admin menu dark on %s", async (path, middleware) => {
    route.path = path;
    route.meta = { middleware };
    const wrapper = mountLayout(true);

    const admin = await toolbarButton(wrapper, "Admin");
    expect(admin?.attributes("data-active")).toBe("false");
    expect(admin?.attributes("aria-current")).toBeUndefined();
  });

  // Like "Admin", the menu has no `to` of its own to light it.
  it.each([
    ["/qa", "auth"],
    ["/qa/", "auth"],
    ["/admin/opinie", "admin"],
  ])("lights the Zespół menu on %s", async (path, middleware) => {
    route.path = path;
    route.meta = { middleware };
    const wrapper = mountLayout(true);

    const team = await toolbarButton(wrapper, "Zespół");
    expect(team?.attributes("data-active")).toBe("true");
    expect(team?.attributes("aria-current")).toBe("true");
  });

  it.each([
    ["/", undefined],
    ["/admin/notatki", "admin"],
    ["/qa-cos-innego", undefined],
  ])("leaves the Zespół menu dark on %s", async (path, middleware) => {
    route.path = path;
    route.meta = { middleware };
    const wrapper = mountLayout(true);

    const team = await toolbarButton(wrapper, "Zespół");
    expect(team?.attributes("data-active")).toBe("false");
    expect(team?.attributes("aria-current")).toBeUndefined();
  });

  describe("what waits for an admin", () => {
    const button = async (wrapper: ReturnType<typeof mountLayout>) => {
      await flushPromises();
      return wrapper.findAll("button").find((b) => /^Admin/.test(b.text()));
    };
    const tip = (wrapper: ReturnType<typeof mountLayout>) =>
      wrapper
        .findAll("[data-tip]")
        .find((node) => node.text().startsWith("Od innych"));
    const subtitle = (wrapper: ReturnType<typeof mountLayout>, title: string) =>
      wrapper
        .findAll("[data-menu-list] a")
        .find((entry) => entry.text() === title)
        ?.attributes("data-subtitle");

    it("counts what others sent on Admin, and says so in the tooltip and the menu", async () => {
      vi.mocked(authRequest).mockResolvedValue({
        proposals: 187,
        reports: 48,
        decisions: 248,
      });
      const wrapper = mountLayout(true, { isOwner: true });

      expect((await button(wrapper))?.text()).toMatch(/^Admin\s+235$/);
      expect(
        tip(wrapper)
          ?.findAll("div")
          .map((line) => line.text()),
      ).toEqual(["Od innych, do decyzji", "187 propozycji", "48 zgłoszeń"]);
      expect(subtitle(wrapper, "Panel administracyjny")).toBe(
        "187 propozycji · 48 zgłoszeń",
      );
      // The owner's own list, so beside its entry and not in the number.
      expect(subtitle(wrapper, "Zadania")).toBe("248 decyzji");
    });

    it("shows no number and no tooltip when nothing waits", async () => {
      vi.mocked(authRequest).mockResolvedValue({
        proposals: 0,
        reports: 0,
        decisions: null,
      });
      const wrapper = mountLayout(true);

      expect((await button(wrapper))?.text()).toBe("Admin");
      expect(tip(wrapper)).toBeUndefined();
      expect(subtitle(wrapper, "Panel administracyjny")).toBeUndefined();
    });

    it("asks nothing for somebody who is not an admin, nor shows them an admin's number", async () => {
      vi.mocked(authRequest).mockResolvedValue({
        proposals: 5,
        reports: 0,
        decisions: null,
      });
      // In the datascience group alone, which has the menu for „Procesy”.
      const member = () => mountLayout(false, { isDatascience: true });
      expect((await button(member()))?.text()).toBe("Admin");
      expect(authRequest).not.toHaveBeenCalled();

      const admin = mountLayout(true);
      expect((await button(admin))?.text()).toMatch(/^Admin\s+5$/);
      admin.unmount();

      // Signed in on the same tab after that admin.
      expect((await button(member()))?.text()).toBe("Admin");
    });
  });
});
