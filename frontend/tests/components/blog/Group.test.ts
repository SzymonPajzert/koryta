import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { mountSuspended, registerEndpoint } from "@nuxt/test-utils/runtime";
import { flushPromises } from "@vue/test-utils";
import { clearNuxtData } from "#app";
import { ref } from "vue";
import { useCurrentUser } from "vuefire";
import BlogGroup from "../../../app/components/blog/Group.vue";
import {
  BLOG_GROUP_PRESET,
  BLOG_POST_CONTEXT,
} from "../../../app/composables/blogGroup";
import type {
  BlogGroup as Group,
  GroupConnection,
  GroupMember,
} from "../../../shared/blogGroup";

// Everybody here is invented.
const SLUG = "wzor-grupy";

/** What the route answers, logged out and signed in, and whether it fails. */
let publicGroup: Group;
let signedInGroup: Group;
let failing = false;
/** The `latest` flag of every request, null for none. */
const asked: (string | null)[] = [];

registerEndpoint(`/api/blog/${SLUG}/group`, (event) => {
  const latest = new URL(
    event.node.req.url ?? "/",
    "http://test",
  ).searchParams.get("latest");
  asked.push(latest);
  if (failing) throw createError({ statusCode: 500 });
  return latest ? signedInGroup : publicGroup;
});

const person = (id: string, name: string, parties = ["Partia A"]) => ({
  id,
  name,
  url: `/osoba/${id}`,
  parties,
});

const connection = (
  id: string,
  name: string,
  extra: Partial<GroupConnection> = {},
): GroupConnection => ({
  person: person(id, name, []),
  relation: "brat",
  job: {
    edgeId: `job-${id}`,
    role: "Prezes",
    company: {
      id: `firma-${id}`,
      name: "Spółka Wodna SA",
      url: `/instytucja/firma-${id}`,
      isPublic: true,
    },
    start: "2024-01-15",
    end: null,
    current: true,
  },
  ...extra,
});

const member = (
  id: string,
  name: string,
  connections: GroupConnection[] = [],
  extra: Partial<GroupMember> = {},
): GroupMember => ({
  person: person(id, name),
  label: "za",
  connectionCount: connections.length,
  connections,
  ...extra,
});

const groupOf = (
  members: GroupMember[],
  extra: Partial<Group> = {},
): Group => ({
  members,
  totals: {
    members: members.length,
    withConnections: members.filter((m) => m.connectionCount > 0).length,
    connectedPeople: new Set(
      members.flatMap((m) => m.connections.map((c) => c.person.id)),
    ).size,
  },
  computedAt: "2026-12-05T10:00:00.000Z",
  includesDrafts: false,
  ...extra,
});

/** Twelve members with people tied to them, then three with none. */
function bigGroup(): Group {
  const tied = Array.from({ length: 12 }, (_, i) =>
    member(`m${i}`, `Poseł ${String(i).padStart(2, "0")}`, [
      connection(`c${i}`, `Krewny ${i}`),
      ...(i === 0
        ? [connection("x0", "Druga Osoba"), connection("x1", "Trzecia")]
        : []),
    ]),
  );
  return groupOf([
    ...tied,
    member("w1", "Wolna Anna"),
    member("w2", "Wolny Bogdan"),
    member("w3", "Wolna Celina"),
  ]);
}

/** Undefined until Firebase has restored or ruled out a session. */
const currentUser = ref<
  | {
      uid: string;
      getIdToken: () => Promise<string>;
    }
  | null
  | undefined
>(null);

type Mounted = Awaited<ReturnType<typeof mountSuspended>>;

/** Unmounted after each test: a mounted embed would still refetch when the
 * next test signs a reader in. */
const mounted: Mounted[] = [];

async function mountGroup(
  options: {
    attrs?: Record<string, unknown>;
    preset?: Group | null;
  } = {},
) {
  const { attrs = {}, preset } = options;
  const wrapper = await mountSuspended(BlogGroup, {
    attrs,
    attachTo: document.body,
    global: {
      provide: {
        [BLOG_POST_CONTEXT as symbol]: { slug: SLUG },
        ...(preset !== undefined
          ? { [BLOG_GROUP_PRESET as symbol]: ref(preset) }
          : {}),
      },
    },
  });
  mounted.push(wrapper);
  await flushPromises();
  return wrapper;
}

const rows = (wrapper: Mounted) =>
  wrapper
    .findAll("[data-testid=blog-group-row]")
    .map((row) => row.find(".bgrow__name").text());

beforeEach(() => {
  clearNuxtData();
  asked.length = 0;
  failing = false;
  publicGroup = bigGroup();
  signedInGroup = bigGroup();
  currentUser.value = null;
  vi.mocked(useCurrentUser).mockReturnValue(currentUser as never);
});

afterEach(() => {
  for (const wrapper of mounted.splice(0)) wrapper.unmount();
  document.body.innerHTML = "";
});

describe("BlogGroup", () => {
  it("lists the members with people tied to them, ten at first, as served", async () => {
    const wrapper = await mountGroup();

    expect(rows(wrapper)).toEqual(
      Array.from(
        { length: 10 },
        (_, i) => `Poseł ${String(i).padStart(2, "0")}`,
      ),
    );
    expect(wrapper.get("[data-testid=blog-group-more]").text()).toBe(
      "Pokaż wszystkie (12)",
    );
    expect(wrapper.get("ol").attributes("role")).toBe("list");
    expect(asked).toEqual([null]);
  });

  it("opens the whole list on the first new row, and folds back to the caption", async () => {
    const wrapper = await mountGroup();

    await wrapper.get("[data-testid=blog-group-more]").trigger("click");
    await flushPromises();
    expect(rows(wrapper)).toHaveLength(12);
    expect(document.activeElement?.textContent).toBe("Poseł 10");
    expect(wrapper.get("[data-testid=blog-group-more]").text()).toBe(
      "Zwiń listę",
    );

    await wrapper.get("[data-testid=blog-group-more]").trigger("click");
    await flushPromises();
    expect(rows(wrapper)).toHaveLength(10);
    expect(document.activeElement?.tagName).toBe("FIGCAPTION");
  });

  it("names the best tie, and opens the others from the count", async () => {
    const wrapper = await mountGroup();
    const [first, second] = wrapper.findAll("[data-testid=blog-group-row]");

    // The person over their job, beside the member (picked on 2026-12-05).
    expect(first!.find(".bgrow__best").text()).toMatch(
      /^m\.in\. Krewny 0 \(brat\)\s*Spółka Wodna SA · Prezes · 2024-01-15 - obecnie$/,
    );
    expect(first!.find(".bgline__job").text()).toBe(
      "Spółka Wodna SA · Prezes · 2024-01-15 - obecnie",
    );
    // One piece, so that no line ends at a date's hyphen.
    expect(first!.find(".bgline__period").text()).toBe("2024-01-15 - obecnie");
    // One person: no „m.in.”, and nothing to open.
    expect(second!.find(".bgrow__best").text()).toMatch(/^Krewny 1 \(brat\)/);
    expect(second!.find("button").exists()).toBe(false);
    expect(second!.find(".bgrow__count").text()).toBe("1 osoba");

    const count = first!.get("button.bgrow__count");
    expect(count.text()).toContain("3 osoby");
    expect(count.attributes("aria-expanded")).toBe("false");
    expect(count.attributes("aria-controls")).toBeUndefined();

    await count.trigger("click");
    expect(count.attributes("aria-expanded")).toBe("true");
    const others = wrapper.get(`#${count.attributes("aria-controls")}`);
    expect(others.attributes("role")).toBe("list");
    expect(others.findAll("li").map((li) => li.text())).toEqual([
      expect.stringMatching(/^Druga Osoba/),
      expect.stringMatching(/^Trzecia/),
    ]);

    await count.trigger("click");
    expect(count.attributes("aria-expanded")).toBe("false");
  });

  it("ends a member's opened list with a link to the rest past what is served", async () => {
    publicGroup = groupOf([
      member(
        "m",
        "Poseł Wzór",
        [connection("c1", "Krewny 1"), connection("c2", "Krewny 2")],
        { connectionCount: 4 },
      ),
    ]);
    const wrapper = await mountGroup();
    const count = wrapper.get("button.bgrow__count");
    expect(count.text()).toContain("4 osoby");

    await count.trigger("click");
    const items = wrapper
      .get(`#${count.attributes("aria-controls")}`)
      .findAll("li");
    expect(items.map((li) => li.text())).toEqual([
      expect.stringMatching(/^Krewny 2/),
      "i jeszcze 2",
    ]);
    expect(items.at(-1)!.get("a").attributes("href")).toBe("/osoba/m");
  });

  it("keeps the order it is served in, which no sort gives", async () => {
    // Zofia before Anna at one tie each, Bogdan's two last.
    publicGroup = groupOf([
      member("z", "Zofia Zet", [connection("c1", "Krewny 1")]),
      member("a", "Anna Ast", [connection("c2", "Krewny 2")]),
      member("b", "Bogdan Bet", [
        connection("c3", "Krewny 3"),
        connection("c4", "Krewny 4"),
      ]),
    ]);
    const wrapper = await mountGroup();

    expect(rows(wrapper)).toEqual(["Zofia Zet", "Anna Ast", "Bogdan Bet"]);
  });

  it("puts the members with no known tie in one line that opens their names", async () => {
    const wrapper = await mountGroup();
    const toggle = wrapper.get("[data-testid=blog-group-rest]");

    expect(toggle.text()).toBe("i 3 osoby bez znanych powiązań");
    expect(toggle.attributes("aria-expanded")).toBe("false");
    expect(rows(wrapper)).not.toContain("Wolna Anna");

    await toggle.trigger("click");
    expect(toggle.attributes("aria-expanded")).toBe("true");
    const names = wrapper.get(`#${toggle.attributes("aria-controls")}`);
    expect(names.attributes("role")).toBe("list");
    expect(
      names.findAll("a").map((a) => [a.text(), a.attributes("href")]),
    ).toEqual([
      ["Wolna Anna", "/osoba/w1"],
      ["Wolny Bogdan", "/osoba/w2"],
      ["Wolna Celina", "/osoba/w3"],
    ]);
    // One item a name, its chips with it.
    expect(
      names.findAll("li").map((li) => li.text().replace(/\s+/g, " ")),
    ).toEqual([
      "Wolna Anna Partia A",
      "Wolny Bogdan Partia A",
      "Wolna Celina Partia A",
    ]);
  });

  it("draws a person's main party alone, as every other list does", async () => {
    const tied = connection("c", "Krewny 1");
    publicGroup = groupOf([
      member(
        "m",
        "Poseł Wzór",
        [
          {
            ...tied,
            person: { ...tied.person, connectedParties: ["Partia C"] },
          },
        ],
        {
          person: {
            ...person("m", "Poseł Wzór", ["Partia A", "Partia B"]),
            mainParty: "Partia B",
          },
        },
      ),
    ]);
    const wrapper = await mountGroup();
    const chips = (at: string) =>
      wrapper
        .get(at)
        .findAll(".chip")
        .map((chip) => [chip.text(), chip.classes("chip--connected")]);

    expect(chips(".bgrow__who")).toEqual([["Partia B", false]]);
    // One held through somebody else is the pale chip, and says so.
    expect(chips(".bgrow__best")).toEqual([
      [expect.stringMatching(/^powiązanie\s+Partia C$/), true],
    ]);
  });

  it("is that line alone while nobody has a known tie", async () => {
    publicGroup = groupOf([
      member("w1", "Wolna Anna"),
      member("w2", "Wolny Bogdan"),
    ]);
    const wrapper = await mountGroup();

    expect(wrapper.find("ol").exists()).toBe(false);
    expect(wrapper.find("[data-testid=blog-group-more]").exists()).toBe(false);
    expect(wrapper.get("[data-testid=blog-group-rest]").text()).toBe(
      "2 osoby bez znanych powiązań",
    );
    expect(wrapper.get("[data-testid=blog-group-totals]").text()).toBe(
      "2 osoby · stan na 5 grudnia 2026",
    );
  });

  it("says how many, and as of which Warsaw day", async () => {
    publicGroup = groupOf(bigGroup().members, {
      computedAt: "2026-12-05T23:30:00.000Z",
    });
    const wrapper = await mountGroup();

    expect(wrapper.get("[data-testid=blog-group-totals]").text()).toBe(
      "15 osób · 12 z powiązaniami · 14 powiązanych osób · stan na 6 grudnia 2026",
    );
    // The (i) wraps with the last part, never alone.
    const last = wrapper.get(".blog-group__last");
    expect(last.text()).toBe("stan na 6 grudnia 2026");
    expect(last.find("[data-testid=section-info]").exists()).toBe(true);
  });

  it("prints a label only where it is not the one most share", async () => {
    publicGroup = groupOf([
      member("a", "Anna Za", [connection("c1", "Krewny 1")]),
      member("b", "Bogdan Za", [connection("c2", "Krewny 2")]),
      member("c", "Celina Wstrzymała", [connection("c3", "Krewny 3")], {
        label: "wstrzymał się",
      }),
    ]);
    const wrapper = await mountGroup();

    expect(
      wrapper.findAll(".bgrow__label").map((label) => label.text()),
    ).toEqual(["wstrzymał się"]);
  });

  it("shows only the members with its label, counted alone", async () => {
    publicGroup = groupOf([
      member("a", "Anna Za", [connection("c1", "Krewny 1")]),
      member("c", "Celina Wstrzymała", [connection("c3", "Krewny 3")], {
        label: "wstrzymał się",
      }),
      member("d", "Dawid Wstrzymał", [], { label: "wstrzymał się" }),
    ]);
    const wrapper = await mountGroup({
      attrs: { label: "wstrzymał się", title: "Wstrzymali się" },
    });

    expect(rows(wrapper)).toEqual(["Celina Wstrzymała"]);
    expect(wrapper.find(".bgrow__label").exists()).toBe(false);
    expect(wrapper.get(".blog-group__title").text()).toBe("Wstrzymali się");
    expect(wrapper.get("[data-testid=blog-group-totals]").text()).toMatch(
      /^2 osoby · 1 z powiązaniami · 1 powiązana osoba · /,
    );
    expect(wrapper.get("[data-testid=blog-group-rest]").text()).toBe(
      "i 1 osoba bez znanych powiązań",
    );
  });

  it("prints where the list comes from", async () => {
    const wrapper = await mountGroup({ attrs: { source: "Sejm RP" } });
    expect(wrapper.get(".blog-group__source").text()).toBe("Źródło: Sejm RP");
  });

  it("says the list is empty", async () => {
    publicGroup = groupOf([]);
    const wrapper = await mountGroup();

    expect(wrapper.get("[data-testid=blog-group-empty]").text()).toBe(
      "Lista jest jeszcze pusta.",
    );
    expect(wrapper.find("[data-testid=blog-group-totals]").exists()).toBe(
      false,
    );
  });

  it("says it could not load, and loads again when asked", async () => {
    failing = true;
    const wrapper = await mountGroup();
    expect(wrapper.get("[data-testid=blog-group-error]").text()).toContain(
      "Nie udało się wczytać listy.",
    );

    failing = false;
    await wrapper.get("[data-testid=blog-group-retry]").trigger("click");
    await vi.waitUntil(() => rows(wrapper).length > 0, { timeout: 5000 });
    expect(wrapper.find("[data-testid=blog-group-error]").exists()).toBe(false);
  });

  it("says it cannot draw itself for props it does not take, asking nothing", async () => {
    const wrapper = await mountGroup({ attrs: { limit: "10" } });
    expect(wrapper.find("[data-testid=blog-embed-error]").exists()).toBe(true);
    expect(asked).toEqual([]);
  });

  it("asks a signed-in reader's drafts once they are known, marked", async () => {
    signedInGroup = groupOf(
      [
        ...bigGroup().members.slice(0, 2),
        member(
          "s",
          "Szkic Posła",
          [connection("cs", "Krewny Szkic", { draft: true })],
          {
            draft: true,
          },
        ),
      ],
      { includesDrafts: true },
    );
    const wrapper = await mountGroup();
    expect(wrapper.text()).not.toContain("Szkice widzą tylko zalogowani.");

    currentUser.value = { uid: "reader", getIdToken: async () => "token" };
    await vi.waitUntil(() => asked.length === 2, { timeout: 5000 });
    await flushPromises();

    expect(asked).toEqual([null, "true"]);
    expect(rows(wrapper)).toContain("Szkic Posła");
    expect(wrapper.text()).toContain("Szkice widzą tylko zalogowani.");
    expect(
      wrapper.findAll(".bgrow__who .v-chip").map((chip) => chip.text()),
    ).toEqual(["szkic"]);
  });

  it.each([
    ["powiązanie", (tie: GroupConnection) => (tie.draft = true)],
    ["osoba", (tie: GroupConnection) => (tie.person.draft = true)],
    ["posada", (tie: GroupConnection) => (tie.job!.draft = true)],
    ["spółka", (tie: GroupConnection) => (tie.job!.company.draft = true)],
  ])("marks a draft (%s) tied to a published member", async (_, mark) => {
    const tie = connection("cp", "Krewny Szkic");
    mark(tie);
    signedInGroup = groupOf([member("p", "Jawny Poseł", [tie])], {
      includesDrafts: true,
    });
    const wrapper = await mountGroup();

    currentUser.value = { uid: "reader", getIdToken: async () => "token" };
    await vi.waitUntil(() => asked.length === 2, { timeout: 5000 });
    await flushPromises();

    expect(wrapper.text()).toContain("Szkice widzą tylko zalogowani.");
    expect(wrapper.find(".bgrow__who .v-chip").exists()).toBe(false);
    expect(
      wrapper.findAll(".bgrow__best .v-chip").map((chip) => chip.text()),
    ).toEqual(["szkic"]);
  });

  it("asks nothing again once the browser finds nobody signed in", async () => {
    currentUser.value = undefined;
    const wrapper = await mountGroup();

    currentUser.value = null;
    await flushPromises();
    await new Promise((resolve) => setTimeout(resolve, 50));
    await flushPromises();

    expect(asked).toEqual([null]);
    expect(rows(wrapper)).toHaveLength(10);
  });

  it("draws a group handed to it, asking nothing", async () => {
    currentUser.value = { uid: "admin", getIdToken: async () => "token" };
    const wrapper = await mountGroup({
      preset: groupOf([
        member("p", "Podgląd Posła", [connection("c", "Krewny")]),
      ]),
    });

    expect(rows(wrapper)).toEqual(["Podgląd Posła"]);
    expect(asked).toEqual([]);
  });
});
