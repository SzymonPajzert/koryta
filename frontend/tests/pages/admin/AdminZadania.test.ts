import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { mountSuspended } from "@nuxt/test-utils/runtime";
import { flushPromises } from "@vue/test-utils";
import { useRoute } from "#app";
import ZadaniaPage from "../../../app/pages/admin/zadania.vue";
import {
  searchWords,
  type ListedTask,
  type Task,
  type TaskPatch,
} from "../../../shared/tasks";

const { mockAuthRequest } = vi.hoisted(() => ({ mockAuthRequest: vi.fn() }));

vi.mock("~/composables/auth", () => ({
  authRequest: mockAuthRequest,
  useAuthState: () => ({ user: { value: { uid: "owner" } } }),
}));

vi.mock("@plausible-analytics/tracker", () => ({
  init: vi.fn(),
  track: vi.fn(),
}));

// The fields of an open task observe their own size; happy-dom cannot.
global.ResizeObserver = class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver;

const T0 = "2026-12-28T08:00:00.000Z";

function task(id: string, fields: Partial<Task> = {}): Task {
  return {
    id,
    title: `Task ${id}`,
    body: "",
    kind: "task",
    who: "owner",
    status: "open",
    dependsOn: [],
    tags: [],
    links: [],
    branches: [],
    createdAt: T0,
    updatedAt: T0,
    createdBy: "agent",
    log: [],
    ...fields,
  };
}

/** What the server holds, whole, by id. */
let held: Map<string, Task>;
/** Answers held back until a test lets them go, by route. */
let waiting: Map<string, Promise<void>>;
/** Routes that fail, and with what words. */
let failing: Map<string, string>;

const LIST = "/api/ops/tasks/list";
const READ = "/api/ops/tasks/read";
const WORDS = "/api/ops/tasks/words";
const UPDATE = "/api/ops/tasks/update";

type Options = {
  query?: { id: string };
  body?: { id: string; patch: TaskPatch };
};

/** The four routes as the server answers them: the list without the texts
 * and the histories, one task whole, the words of every text, and a change
 * answered with the task as written. */
async function answer(url: string, options: Options = {}) {
  await waiting.get(url);
  const problem = failing.get(url);
  if (problem) throw { data: { message: problem } };
  if (url === LIST) {
    return {
      tasks: [...held.values()].map(
        ({ body: _body, log: _log, ...listed }): ListedTask => listed,
      ),
    };
  }
  if (url === READ) return { task: held.get(options.query!.id) };
  if (url === WORDS) {
    return {
      words: Object.fromEntries(
        [...held.values()].map((t) => [t.id, searchWords(t.body)]),
      ),
    };
  }
  if (url === UPDATE) {
    const { id, patch } = options.body!;
    const { note, ...fields } = patch;
    const before = held.get(id)!;
    const after = {
      ...before,
      ...(fields as Partial<Task>),
      log: note
        ? [...before.log, { at: T0, by: "owner" as const, text: note }]
        : before.log,
    };
    held.set(id, after);
    return { task: after, also: [] };
  }
  throw new Error(`unexpected request: ${url}`);
}

/** Holds a route's answers back; the function returned lets them go. */
function holdBack(url: string) {
  let release = () => {};
  waiting.set(url, new Promise<void>((resolve) => (release = resolve)));
  return async () => {
    release();
    await flushPromises();
  };
}

const requests = (url: string) =>
  mockAuthRequest.mock.calls.filter(([asked]) => asked === url);

let wrapper: Awaited<ReturnType<typeof mountSuspended>> | null = null;

async function open(route = "/") {
  wrapper = await mountSuspended(ZadaniaPage, {
    route,
    attachTo: document.body,
  });
  await flushPromises();
  return wrapper;
}

type Page = Awaited<ReturnType<typeof open>>;

const row = (page: Page, id: string) => page.get(`#t-${id}`);
const toggle = async (page: Page, id: string) => {
  await row(page, id).get("[data-row-toggle]").trigger("click");
  await flushPromises();
};
const count = (page: Page, section: string) => {
  const head = page.find(`[data-section="${section}"] [data-section-count]`);
  return head.exists() ? Number(head.text()) : 0;
};
const searchField = (page: Page) =>
  page.get<HTMLInputElement>("[data-task-search] input");
/** Types into the search, which takes the focus with the first letter only. */
const search = async (page: Page, text: string) => {
  searchField(page).element.focus();
  await searchField(page).setValue(text);
  await flushPromises();
};

describe("/admin/zadania", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    waiting = new Map();
    failing = new Map();
    held = new Map(
      [
        task("leak", {
          title: "Zamknij wyciek",
          body: "W logach widać adresy.\nhttps://example.pl/raport",
          log: [{ at: T0, by: "agent:bridge-cse_01", text: "Znaleziony." }],
        }),
        task("deploy", { dependsOn: ["leak"], body: "Po zamknięciu wycieku." }),
        task("old", {
          title: "Stare zadanie",
          status: "done",
          closedAt: T0,
          body: "Spółki wodociągowe dostały numery.",
        }),
      ].map((t) => [t.id, t]),
    );
    mockAuthRequest.mockImplementation(answer);
  });

  afterEach(() => {
    wrapper?.unmount();
    wrapper = null;
    document.body.innerHTML = "";
  });

  it("draws the lists from one request, and asks for no text", async () => {
    const page = await open();
    expect(count(page, "mine")).toBe(1);
    expect(count(page, "blocked")).toBe(1);
    expect(count(page, "closed")).toBe(1);
    expect(mockAuthRequest.mock.calls.map(([url]) => url)).toEqual([LIST]);
  });

  it("fetches a task's text and history as it opens, and once", async () => {
    const page = await open();
    const arrive = holdBack(READ);
    await toggle(page, "leak");
    const leak = row(page, "leak");
    // What can be done with it is there at once, its text a moment later.
    expect(leak.find('[data-task-action="done"]').exists()).toBe(true);
    expect(leak.find("[data-task-reading]").exists()).toBe(true);
    expect(leak.find(".task-details__body").exists()).toBe(false);

    await arrive();
    expect(leak.find("[data-task-reading]").exists()).toBe(false);
    expect(leak.get(".task-details__body").text()).toContain(
      "W logach widać adresy.",
    );
    expect(leak.get(".task-history").text()).toContain("Znaleziony.");

    await toggle(page, "leak");
    await toggle(page, "leak");
    expect(requests(READ)).toEqual([
      [READ, { method: "GET", query: { id: "leak" }, timeout: 20_000 }],
    ]);
    expect(row(page, "leak").text()).toContain("W logach widać adresy.");
  });

  it("judges an opened task by what it waits on now, not when the list came", async () => {
    const page = await open();
    held.set("leak", { ...held.get("leak")!, dependsOn: ["old", "added"] });
    held.set("added", task("added"));
    await toggle(page, "leak");
    expect(row(page, "leak").text()).toContain("Jeszcze 1 z 2 otwarte.");
  });

  it("opens the task a link names, its text asked for beside the list", async () => {
    const list = holdBack(LIST);
    const page = await open("/#t-leak");
    expect(requests(READ)).toHaveLength(1);
    await list();
    expect(row(page, "leak").text()).toContain("W logach widać adresy.");
    expect(requests(READ)).toHaveLength(1);
  });

  it("asks for a linked task once, whichever comes first", async () => {
    const text = holdBack(READ);
    const page = await open("/#t-leak");
    expect(row(page, "leak").find("[data-task-reading]").exists()).toBe(true);
    await text();
    expect(row(page, "leak").text()).toContain("W logach widać adresy.");
    expect(requests(READ)).toHaveLength(1);
  });

  it("says why a text did not come, and asks for it again", async () => {
    const page = await open();
    failing.set(READ, "Nie ma zadania leak.");
    await toggle(page, "leak");
    const problem = row(page, "leak").get("[data-task-unread]");
    expect(problem.text()).toContain(
      "Nie udało się wczytać zadania: Nie ma zadania leak.",
    );

    failing.clear();
    await problem.get("button").trigger("click");
    await flushPromises();
    expect(row(page, "leak").find("[data-task-unread]").exists()).toBe(false);
    expect(row(page, "leak").text()).toContain("W logach widać adresy.");
  });

  it("finds a closed task by a word of its text", async () => {
    const page = await open();
    // Reaching for the field is enough to have the texts on their way.
    searchField(page).element.focus();
    await flushPromises();
    expect(requests(WORDS)).toHaveLength(1);
    await search(page, "wodociąg");
    expect(count(page, "mine")).toBe(0);
    expect(count(page, "closed")).toBe(1);
    await page.get("[data-toggle-closed]").trigger("click");
    expect(row(page, "old").text()).toContain("Stare zadanie");

    // All the words, wherever each is: in the title and in the text.
    await search(page, "stare numery");
    expect(count(page, "closed")).toBe(1);
    await search(page, "stare wyciek");
    expect(count(page, "closed")).toBe(0);
    expect(page.text()).toContain("Nic nie pasuje do tych filtrów.");
    expect(requests(WORDS)).toHaveLength(1);
  });

  it("finds by title while the texts are on their way, and does not call that all", async () => {
    const page = await open();
    const arrive = holdBack(WORDS);
    await search(page, "wyciek");
    expect(count(page, "mine")).toBe(1);
    await search(page, "wodociąg");
    expect(count(page, "closed")).toBe(0);
    expect(page.text()).not.toContain("Nic nie pasuje do tych filtrów.");

    await arrive();
    expect(count(page, "closed")).toBe(1);
  });

  it("asks for the texts again after a failure, as the search goes on", async () => {
    const page = await open();
    failing.set(WORDS, "Chwilowy błąd.");
    await search(page, "wodo");
    expect(count(page, "closed")).toBe(0);
    expect(document.body.textContent).toContain(
      "Nie udało się wczytać treści zadań: Chwilowy błąd.",
    );

    failing.clear();
    await search(page, "wodoc");
    expect(count(page, "closed")).toBe(1);
  });

  it("offers to edit and to copy a task only once it is whole", async () => {
    const page = await open();
    const arrive = holdBack(READ);
    await toggle(page, "leak");
    const tool = (name: string) =>
      row(page, "leak").get(`[data-task-${name}]`).attributes("disabled");
    expect(tool("edit")).toBeDefined();
    expect(tool("copy")).toBeDefined();
    await arrive();
    expect(tool("edit")).toBeUndefined();
    expect(tool("copy")).toBeUndefined();
  });

  it("keeps a task's text through an edit of its title", async () => {
    const page = await open();
    await toggle(page, "leak");
    await row(page, "leak").get("[data-task-edit]").trigger("click");
    await flushPromises();
    const dialog = document.querySelector("[data-task-dialog]")!;
    expect(dialog.querySelector("textarea")!.value).toContain(
      "W logach widać adresy.",
    );
    const title = dialog.querySelector<HTMLInputElement>(
      "[data-task-title] input",
    )!;
    title.value = "Zamknij wyciek adresów";
    title.dispatchEvent(new Event("input"));
    await flushPromises();
    dialog.querySelector<HTMLElement>("[data-task-save]")!.click();
    await flushPromises();
    expect(requests(UPDATE)).toEqual([
      [
        UPDATE,
        {
          method: "POST",
          body: { id: "leak", patch: { title: "Zamknij wyciek adresów" } },
        },
      ],
    ]);
    expect(row(page, "leak").text()).toContain("W logach widać adresy.");
  });

  it("copies an opened task with its text and history", async () => {
    const writeText = vi.fn(async (_text: string) => undefined);
    vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText } });
    try {
      const page = await open();
      await toggle(page, "leak");
      await row(page, "leak").get("[data-task-copy]").trigger("click");
      await flushPromises();
      expect(writeText).toHaveBeenCalledTimes(1);
      const copied = writeText.mock.calls[0]![0];
      expect(copied).toContain("W logach widać adresy.");
      expect(copied).toContain("Znaleziony.");
      expect(copied).toContain("Then unblocks:\n- [open] deploy: Task deploy");
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("shows a note as written, and clears the field", async () => {
    const page = await open();
    await toggle(page, "leak");
    const note = row(page, "leak").get("[data-task-note] input");
    await note.setValue("Zgłoszone.");
    await note.trigger("keydown", { key: "Enter" });
    await flushPromises();
    const leak = row(page, "leak");
    expect(leak.get(".task-history li").text()).toContain("Zgłoszone.");
    expect(
      (leak.get("[data-task-note] input").element as HTMLInputElement).value,
    ).toBe("");
  });

  it("shows a task picked beside the map whole", async () => {
    const page = await open("/?widok=mapa#t-leak");
    const beside = (id: string) =>
      page.get(`[data-task-panel] [data-task-details="${id}"]`);
    expect(beside("leak").text()).toContain("W logach widać adresy.");
    expect(beside("leak").get(".task-history").text()).toContain("Znaleziony.");

    await beside("leak").get("[data-task-dependents] .v-chip").trigger("click");
    await flushPromises();
    expect(beside("deploy").text()).toContain("Po zamknięciu wycieku.");
    // The pick goes into the address, and a navigation still on its way when
    // the file ends fails the whole run.
    await vi.waitFor(() => expect(useRoute().hash).toBe("#t-deploy"));
  });
});
