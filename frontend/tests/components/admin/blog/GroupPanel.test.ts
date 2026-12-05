import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { mountSuspended } from "@nuxt/test-utils/runtime";
import { flushPromises } from "@vue/test-utils";
import { defineComponent, h } from "vue";
import GroupPanel from "../../../../app/components/admin/blog/GroupPanel.vue";
import type { BlogGroupAdmin } from "../../../../server/api/admin/blog/group.get";
import type { BlogGroupChanged } from "../../../../server/api/admin/blog/group.post";
import type { GroupMember } from "../../../../shared/blogGroup";

const { mockAuthRequest } = vi.hoisted(() => ({ mockAuthRequest: vi.fn() }));

vi.mock("~/composables/auth", () => ({ authRequest: mockAuthRequest }));

/** Stands in for the person search, so a test can say who was picked. */
const PickerStub = defineComponent({
  props: { modelValue: { type: Object, default: undefined }, entity: null },
  emits: ["update:modelValue"],
  setup: () => () => h("div", { class: "picker-stub" }),
});

type Request = { method?: string; body?: Record<string, unknown> };

// Everybody here is invented.
const member = (
  id: string,
  name: string,
  extra: Partial<GroupMember> = {},
): GroupMember => ({
  person: { id, name, url: `/osoba/${id}`, parties: ["Partia A"] },
  label: "za",
  connectionCount: 0,
  connections: [],
  ...extra,
});

const adminGroup = (
  members: GroupMember[],
  counts: Partial<BlogGroupAdmin["counts"]> = {},
): BlogGroupAdmin => ({
  view: {
    members,
    totals: { members: members.length, withConnections: 0, connectedPeople: 0 },
    computedAt: "2026-12-05T10:00:00.000Z",
    includesDrafts: true,
  },
  counts: { total: members.length, public: 0, ready: 0, waiting: 0, ...counts },
});

const unchanged = (
  extra: Partial<BlogGroupChanged> = {},
): BlogGroupChanged => ({
  added: [],
  relabeled: [],
  unchanged: [],
  removed: [],
  published: [],
  unresolved: [],
  ...extra,
});

/** What GET /api/admin/blog/group answers, and what a change answers. */
let loaded: BlogGroupAdmin;
let afterChange: { changed: BlogGroupChanged; group: BlogGroupAdmin };

const calls = (url: string) =>
  mockAuthRequest.mock.calls
    .filter(([called]) => called === url)
    .map(([, request]) => request as Request);
const changes = () =>
  calls("/api/admin/blog/group").filter((request) => request.method !== "GET");

type Mounted = Awaited<ReturnType<typeof mountSuspended>>;

const mounted: Mounted[] = [];

/** `attach` puts it in the document, for where focus goes. */
async function mountPanel(
  props: { postId?: string | null; live?: boolean } = {},
  { attach = false } = {},
) {
  const wrapper = await mountSuspended(GroupPanel, {
    props: { postId: "p1", live: false, ...props },
    ...(attach ? { attachTo: document.body } : {}),
    global: { stubs: { FormEntityPicker: PickerStub } },
  });
  mounted.push(wrapper);
  await flushPromises();
  return wrapper;
}

const tableNames = (wrapper: Mounted) =>
  wrapper.findAll("[data-group-member] .bgpanel__name").map((a) => a.text());

/** Who the person search holds, and picking somebody in it. */
const picker = (wrapper: Mounted) => ({
  holds: () =>
    (
      wrapper.findComponent(PickerStub).props("modelValue") as
        { id: string } | undefined
    )?.id,
  pick: async (id: string) => {
    wrapper
      .findComponent(PickerStub)
      .vm.$emit("update:modelValue", { type: "person", id, name: id });
    await flushPromises();
  },
});

beforeEach(() => {
  vi.clearAllMocks();
  loaded = adminGroup(
    [
      member("anna", "Anna Kowalska", { connectionCount: 3 }),
      member("bogdan", "Bogdan Nowak", { draft: true }),
      member("celina", "Celina Szkic", {
        draft: true,
        person: {
          id: "celina",
          name: "Celina Szkic",
          url: "/osoba/celina",
          parties: [],
          draft: true,
        },
      }),
    ],
    { public: 1, ready: 1, waiting: 1 },
  );
  afterChange = {
    changed: unchanged(),
    group: adminGroup([member("jan", "Jan Nowy")]),
  };
  mockAuthRequest.mockImplementation(async (url: string, request: Request) => {
    if (url === "/api/admin/blog/group") {
      return request.method === "GET" ? loaded : afterChange;
    }
    if (url === "/api/admin/blog/publish") {
      return {
        id: "p1",
        published: true,
        membersPublished: 1,
      };
    }
    throw new Error(`no answer for ${url}`);
  });
  vi.stubGlobal(
    "confirm",
    vi.fn(() => true),
  );
});

afterEach(() => {
  for (const wrapper of mounted.splice(0)) wrapper.unmount();
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
});

describe("AdminBlogGroupPanel", () => {
  it("lists every member, with what waits and why", async () => {
    const wrapper = await mountPanel({ live: true });

    expect(calls("/api/admin/blog/group")).toEqual([
      { method: "GET", query: { id: "p1" } },
    ]);
    expect(tableNames(wrapper)).toEqual([
      "Anna Kowalska",
      "Bogdan Nowak",
      "Celina Szkic",
    ]);
    expect(wrapper.get("[data-group-counts]").text()).toBe(
      "1 publicznie · 2 szkice",
    );
    const states = wrapper
      .findAll("[data-group-member]")
      .map((row) => row.findAll("td")[3]!.text());
    expect(states).toEqual(["", "do opublikowania", "szkic strony"]);
    expect(wrapper.get("[data-group-publish-ready]").text()).toBe(
      "Opublikuj gotowych (1)",
    );
  });

  it("asks nothing for a post not saved yet", async () => {
    const wrapper = await mountPanel({ postId: null });

    expect(wrapper.find("[data-group-unsaved]").exists()).toBe(true);
    expect(mockAuthRequest).not.toHaveBeenCalled();
  });

  it("adds the person picked, with the label, and draws the answer", async () => {
    const wrapper = await mountPanel();

    wrapper.findComponent(PickerStub).vm.$emit("update:modelValue", {
      type: "person",
      id: "jan",
      name: "Jan Nowy",
    });
    await wrapper
      .get("[data-group-pick-label] input")
      .setValue("wstrzymał się");
    await flushPromises();
    afterChange.changed = unchanged({ added: ["jan"] });
    await wrapper.get("[data-group-add]").trigger("click");
    await flushPromises();

    expect(changes()).toEqual([
      { body: { id: "p1", add: [{ ref: "jan", label: "wstrzymał się" }] } },
    ]);
    expect(tableNames(wrapper)).toEqual(["Jan Nowy"]);
    expect(wrapper.emitted("notify")).toEqual([["Dodano.", false]]);
    expect(wrapper.emitted("update:group")?.at(-1)).toEqual([
      afterChange.group,
    ]);
  });

  it("takes a member out once the editor agrees", async () => {
    const wrapper = await mountPanel();
    const [, bogdan] = wrapper.findAll("[data-group-remove]");

    expect(bogdan!.attributes("aria-label")).toBe("Usuń z grupy: Bogdan Nowak");
    vi.mocked(window.confirm).mockReturnValueOnce(false);
    await bogdan!.trigger("click");
    expect(changes()).toEqual([]);

    await bogdan!.trigger("click");
    await flushPromises();
    expect(changes()).toEqual([{ body: { id: "p1", remove: ["bogdan"] } }]);
  });

  it("relabels a member in place, and clears a label", async () => {
    const wrapper = await mountPanel();
    const relabel = async (value: string) => {
      await wrapper.findAll("[data-group-label]")[0]!.trigger("click");
      const input = wrapper.get("[data-group-label-input] input");
      await input.setValue(value);
      await input.trigger("keydown", { key: "Enter" });
      await flushPromises();
    };

    afterChange.group = loaded;
    await relabel("  wstrzymał   się ");
    await relabel("");

    expect(changes()).toEqual([
      { body: { id: "p1", add: [{ ref: "anna", label: "wstrzymał się" }] } },
      { body: { id: "p1", add: [{ ref: "anna", label: null }] } },
    ]);
  });

  it("saves a label on leaving the field, and keeps it on Escape", async () => {
    afterChange.group = loaded;
    const wrapper = await mountPanel();
    const edit = async (value: string, leave: "blur" | "Escape") => {
      await wrapper.findAll("[data-group-label]")[0]!.trigger("click");
      const input = wrapper.get("[data-group-label-input] input");
      await input.setValue(value);
      if (leave === "blur") await input.trigger("blur");
      else await input.trigger("keydown", { key: "Escape" });
      await flushPromises();
    };

    await edit("przeciw", "Escape");
    await edit("za", "blur");
    expect(changes()).toEqual([]);

    await edit("przeciw", "blur");
    expect(changes()).toEqual([
      { body: { id: "p1", add: [{ ref: "anna", label: "przeciw" }] } },
    ]);
  });

  it("sends a pasted list at once, and lists every line it could not use", async () => {
    const wrapper = await mountPanel();
    await wrapper.get("[data-group-paste-open]").trigger("click");
    const long = "x".repeat(41);
    await wrapper
      .get("[data-group-paste-text] textarea")
      .setValue(
        [
          "# posłowie",
          "anna\tza",
          "https://koryta.pl/osoba/jan-nowak-jan wstrzymał się",
          "brak;za",
          "https://koryta.pl/instytucja/spolka-1",
          `bogdan ${long}`,
          "",
        ].join("\n"),
      );
    afterChange.changed = unchanged({
      added: ["jan"],
      unchanged: ["anna"],
      unresolved: [{ ref: "brak", reason: "nie ma takiej strony" }],
    });

    await wrapper.get("[data-group-paste-send]").trigger("click");
    await flushPromises();

    expect(changes()).toEqual([
      {
        body: {
          id: "p1",
          add: [
            { ref: "anna", label: "za" },
            {
              ref: "https://koryta.pl/osoba/jan-nowak-jan",
              label: "wstrzymał się",
            },
            { ref: "brak", label: "za" },
          ],
        },
      },
    ]);
    const result = wrapper.get("[data-group-paste-result]");
    expect(result.get(".bgpanel__summary").text()).toBe(
      "Dodano: 1 · Nowa etykieta: 0 · Bez zmian: 1 · Nie wczytano: 3",
    );
    expect(result.findAll("li").map((li) => li.text())).toEqual([
      "https://koryta.pl/instytucja/spolka-1 - nie rozpoznano adresu",
      `bogdan ${long} - etykieta: najwyżej 40 znaków`,
      "brak;za - nie ma takiej strony",
    ]);
  });

  it("puts live the members whose pages went live, then reads the group again", async () => {
    const wrapper = await mountPanel({ live: true });

    await wrapper.get("[data-group-publish-ready]").trigger("click");
    await flushPromises();

    expect(calls("/api/admin/blog/publish")).toEqual([
      { body: { id: "p1", published: true } },
    ]);
    expect(
      calls("/api/admin/blog/group").filter((r) => r.method === "GET"),
    ).toHaveLength(2);
    expect(wrapper.emitted("notify")).toEqual([["Opublikowano: 1."]]);
  });

  it("reads the group again when the post goes live", async () => {
    const wrapper = await mountPanel();
    await wrapper.setProps({ live: true });
    await flushPromises();

    expect(
      calls("/api/admin/blog/group").filter((r) => r.method === "GET"),
    ).toHaveLength(2);
    expect(tableNames(wrapper)).toHaveLength(3);
  });

  it("shows nothing of the last post while the next one's group loads", async () => {
    const wrapper = await mountPanel({ live: true });
    let answer!: (group: BlogGroupAdmin) => void;
    mockAuthRequest.mockImplementationOnce(
      () => new Promise((resolve) => (answer = resolve)),
    );

    await wrapper.setProps({ postId: "p2" });
    await flushPromises();

    expect(calls("/api/admin/blog/group").at(-1)).toEqual({
      method: "GET",
      query: { id: "p2" },
    });
    expect(tableNames(wrapper)).toEqual([]);
    expect(wrapper.find("[data-group-publish-ready]").exists()).toBe(false);
    expect(wrapper.emitted("update:group")?.at(-1)).toEqual([null]);

    answer(adminGroup([member("jan", "Jan Nowy")]));
    await flushPromises();
    expect(tableNames(wrapper)).toEqual(["Jan Nowy"]);
  });

  it("clears who was added, not who was picked meanwhile", async () => {
    const wrapper = await mountPanel();
    const { pick, holds } = picker(wrapper);
    const add = () => wrapper.get("[data-group-add]").trigger("click");
    let land!: () => void;
    mockAuthRequest.mockImplementationOnce(
      () => new Promise((resolve) => (land = () => resolve(afterChange))),
    );

    await pick("jan");
    await add();
    await pick("ola");
    land();
    await flushPromises();
    expect(holds()).toBe("ola");

    await add();
    await flushPromises();
    expect(holds()).toBeUndefined();
  });

  describe("a change answered once the next post is open", () => {
    /** Has the first post's change wait for its answer, opens the next post,
     * runs `meanwhile`, and lets the answer in. */
    async function answerLate(
      wrapper: Mounted,
      send: () => Promise<unknown>,
      meanwhile: () => unknown = () => {},
    ) {
      let land!: () => void;
      mockAuthRequest.mockImplementationOnce(
        () => new Promise((resolve) => (land = () => resolve(afterChange))),
      );
      await send();
      await flushPromises();
      expect(changes()).toHaveLength(1);

      loaded = adminGroup([member("ewa", "Ewa Druga")]);
      await wrapper.setProps({ postId: "p2" });
      await flushPromises();
      await meanwhile();
      land();
      await flushPromises();
    }

    it("does not put the last post's people under this one", async () => {
      // There, relabelling one of them added them to this post's group.
      const wrapper = await mountPanel();
      await wrapper.get("[data-group-paste-open]").trigger("click");
      await wrapper.get("[data-group-paste-text] textarea").setValue("jan");
      await answerLate(wrapper, () =>
        wrapper.get("[data-group-paste-send]").trigger("click"),
      );

      expect(tableNames(wrapper)).toEqual(["Ewa Druga"]);
      expect(wrapper.emitted("update:group")?.at(-1)).toEqual([loaded]);
      expect(wrapper.find("[data-group-paste-result]").exists()).toBe(false);
    });

    it("keeps who was picked for this post", async () => {
      const wrapper = await mountPanel();
      const { pick, holds } = picker(wrapper);
      await pick("jan");
      // Even the same person: here they are not added yet.
      await answerLate(
        wrapper,
        () => wrapper.get("[data-group-add]").trigger("click"),
        () => pick("jan"),
      );

      expect(holds()).toBe("jan");
      expect(wrapper.emitted("notify")).toBeUndefined();
    });

    it("leaves the focus where it was put", async () => {
      const wrapper = await mountPanel({}, { attach: true });
      const field = () =>
        wrapper.get("[data-group-pick-label] input").element as HTMLElement;
      await answerLate(
        wrapper,
        () => wrapper.findAll("[data-group-remove]")[0]!.trigger("click"),
        () => field().focus(),
      );

      expect(document.activeElement).toBe(field());
    });
  });

  it("starts a label button's name with the label it shows", async () => {
    loaded = adminGroup([
      member("anna", "Anna Kowalska"),
      member("bogdan", "Bogdan Nowak", { label: null }),
    ]);
    const wrapper = await mountPanel();

    expect(
      wrapper
        .findAll("[data-group-label]")
        .map((button) => [button.text(), button.attributes("aria-label")]),
    ).toEqual([
      ["za", "za, zmień etykietę: Anna Kowalska"],
      ["-", "bez etykiety, zmień etykietę: Bogdan Nowak"],
    ]);
  });

  it("gives focus back to the label after Enter or Escape", async () => {
    afterChange.group = loaded;
    const wrapper = await mountPanel({}, { attach: true });
    const close = async (value: string, key: "Enter" | "Escape") => {
      await wrapper.findAll("[data-group-label]")[0]!.trigger("click");
      const input = wrapper.get("[data-group-label-input] input");
      await input.setValue(value);
      await input.trigger("keydown", { key });
      await flushPromises();
    };
    const annaLabel = () =>
      wrapper.get('[data-group-member="anna"] [data-group-label]').element;

    await close("przeciw", "Enter");
    expect(changes()).toHaveLength(1);
    expect(document.activeElement).toBe(annaLabel());

    await close("wstrzymał się", "Escape");
    expect(changes()).toHaveLength(1);
    expect(document.activeElement).toBe(annaLabel());
  });

  it("focuses the row in a removed member's place, or its own if that failed", async () => {
    const wrapper = await mountPanel({}, { attach: true });
    const focused = (id: string, control: "label" | "remove") =>
      wrapper.get(`[data-group-member="${id}"] [data-group-${control}]`)
        .element;

    afterChange.group = adminGroup([
      member("anna", "Anna Kowalska"),
      member("celina", "Celina Szkic"),
    ]);
    await wrapper
      .get('[data-group-member="bogdan"] [data-group-remove]')
      .trigger("click");
    await flushPromises();
    expect(tableNames(wrapper)).toEqual(["Anna Kowalska", "Celina Szkic"]);
    expect(document.activeElement).toBe(focused("celina", "label"));

    afterChange.group = adminGroup([member("anna", "Anna Kowalska")]);
    await wrapper
      .get('[data-group-member="celina"] [data-group-remove]')
      .trigger("click");
    await flushPromises();
    expect(document.activeElement).toBe(focused("anna", "label"));

    mockAuthRequest.mockRejectedValueOnce(new Error("offline"));
    await wrapper
      .get('[data-group-member="anna"] [data-group-remove]')
      .trigger("click");
    await flushPromises();
    expect(tableNames(wrapper)).toEqual(["Anna Kowalska"]);
    expect(document.activeElement).toBe(focused("anna", "remove"));
  });
});
