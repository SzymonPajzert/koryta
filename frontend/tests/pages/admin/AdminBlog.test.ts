import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { mockNuxtImport, mountSuspended } from "@nuxt/test-utils/runtime";
import { flushPromises } from "@vue/test-utils";
import { useRouter } from "#app";
import BlogPage from "../../../app/pages/admin/blog.vue";
import type { BlogGroupAdmin } from "../../../server/api/admin/blog/group.get";
import type { BlogEditable } from "../../../server/api/admin/blog/post.get";
import type { BlogPreview } from "../../../server/api/admin/blog/preview.post";

const { mockAuthRequest, leave } = vi.hoisted(() => ({
  mockAuthRequest: vi.fn(),
  /** The guard the page asks the router to run before it is left. */
  leave: { guard: undefined as (() => boolean) | undefined },
}));

vi.mock("~/composables/auth", () => ({ authRequest: mockAuthRequest }));
vi.mock("@plausible-analytics/tracker", () => ({
  init: vi.fn(),
  track: vi.fn(),
}));
// Mounted outside a router view, the page would register no guard at all.
mockNuxtImport("onBeforeRouteLeave", () => (guard: () => boolean) => {
  leave.guard = guard;
});

type Mounted = Awaited<ReturnType<typeof mountSuspended>>;
type Request = {
  method?: string;
  body?: Record<string, unknown>;
  query?: Record<string, string>;
};

const POSTS = [
  {
    id: "p1",
    slug: "wzor-grupy",
    title: "Wzór grupy",
    date: "2026-12-05",
    published: false,
    shadowedByRepoPost: false,
  },
  {
    id: "p2",
    slug: "stary-wpis",
    title: "Stary wpis",
    date: "2026-11-01",
    published: true,
    shadowedByRepoPost: false,
  },
];

const editable = (id: string): BlogEditable => {
  const listed = POSTS.find((post) => post.id === id)!;
  return {
    id,
    revisionId: `rev-${id}`,
    published: listed.published,
    meta: {
      title: listed.title,
      slug: listed.slug,
      description: "Opis wpisu.",
      date: listed.date,
      authors: ["Zespół Koryta.pl"],
    },
    content: `Tekst wpisu ${id}.\n`,
    shadowedByRepoPost: false,
  };
};

/** What the preview endpoint answers: the text as one paragraph. */
const previewOf = (content: string, problems: string[] = []): BlogPreview => ({
  body: { type: "minimark", value: [["p", {}, content.trim()]] },
  problems,
  readingMinutes: 1,
});

/** The group the panel reads, which the preview draws. Invented people. */
const GROUP: BlogGroupAdmin = {
  view: {
    members: [
      {
        person: {
          id: "anna",
          name: "Anna Wzorowa",
          url: "/osoba/anna",
          parties: [],
        },
        label: null,
        connectionCount: 1,
        connections: [
          {
            person: {
              id: "jan",
              name: "Jan Wzorowy",
              url: "/osoba/jan",
              parties: [],
            },
            relation: "brat",
            job: null,
          },
        ],
      },
    ],
    totals: { members: 1, withConnections: 1, connectedPeople: 1 },
    computedAt: "2026-12-05T10:00:00.000Z",
    includesDrafts: true,
  },
  counts: { total: 1, public: 0, ready: 0, waiting: 0 },
};

/** Answers by url; a test replaces one with `answer`. */
let answers: Record<string, (request: Request) => unknown> = {};
const answer = (url: string, reply: (request: Request) => unknown) => {
  answers[`/api/admin/blog/${url}`] = reply;
};

const calls = (url: string) =>
  mockAuthRequest.mock.calls
    .filter(([called]) => called === `/api/admin/blog/${url}`)
    .map(([, request]) => request as Request);

const input = (wrapper: Mounted, name: string) =>
  wrapper.find(`[data-blog-${name}] input, [data-blog-${name}] textarea`);
const value = (wrapper: Mounted, name: string) =>
  (input(wrapper, name).element as HTMLInputElement).value;

/** Every page mounted, unmounted after each test: one left mounted would
 * answer the next test's beforeunload. */
const mounted: Mounted[] = [];
/** The page's navigations, which it does not wait for. Awaited after each
 * test: one settling after the file's teardown throws. */
const navigations: Promise<unknown>[] = [];

/** The page, on a path of its own choosing: at /admin/blog the router would
 * run the admin middleware, which waits for a Firebase sign-in. */
async function mountPage(query: Record<string, string> = {}) {
  const wrapper = await mountSuspended(BlogPage, {
    route: { path: "/", query },
  });
  mounted.push(wrapper);
  await flushPromises();
  return wrapper;
}

/** A server refusal, as `$fetch` throws it. */
const refusal = (statusCode: number, message: string, data: object) =>
  Object.assign(new Error(message), {
    statusCode,
    data: { statusCode, message, data },
  });

beforeEach(() => {
  vi.clearAllMocks();
  const router = useRouter();
  const replace = router.replace.bind(router);
  vi.spyOn(router, "replace").mockImplementation((to) => {
    const navigation = replace(to);
    navigations.push(navigation);
    return navigation;
  });
  leave.guard = undefined;
  answers = {};
  // A copy: the page keeps the list and writes a save or a publish into it.
  answer("posts", () => ({ posts: structuredClone(POSTS) }));
  answer("post", ({ query }) => editable(query!.id!));
  answer("preview", ({ body }) => previewOf(String(body!.content)));
  answer("save", ({ body }) => ({
    id: body!.id ?? "new-1",
    slug: (body!.meta as { slug: string }).slug,
    revisionId: "rev-saved",
    published: false,
    unchanged: false,
  }));
  answer("publish", ({ body }) => ({
    id: body!.id,
    published: body!.published,
    membersPublished: 0,
  }));
  answer("group", () => GROUP);
  mockAuthRequest.mockImplementation(async (url: string, request: Request) => {
    const reply = answers[url];
    if (!reply) throw new Error(`no answer for ${url}`);
    return reply(request);
  });
});

afterEach(async () => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  await Promise.allSettled(navigations.splice(0));
  for (const wrapper of mounted.splice(0)) wrapper.unmount();
  document.body.innerHTML = "";
  // Back to /, where every mount starts: a mount that has to navigate waits
  // on Nuxt's repaint timer, which the preview test fakes.
  await useRouter().replace("/");
});

describe("/admin/blog", () => {
  it("opens the newest post, with its text in the preview", async () => {
    const wrapper = await mountPage();

    expect(value(wrapper, "title")).toBe("Wzór grupy");
    expect(value(wrapper, "slug")).toBe("wzor-grupy");
    expect(value(wrapper, "content")).toBe("Tekst wpisu p1.\n");
    // The renderer's components load on first use, behind the Suspense.
    await vi.waitFor(() =>
      expect(wrapper.get("[data-blog-preview]").text()).toContain(
        "Tekst wpisu p1.",
      ),
    );
  });

  it("shows the form and the preview one at a time on a narrow screen", async () => {
    const width = window.innerWidth;
    window.innerWidth = 375;
    window.dispatchEvent(new Event("resize"));
    try {
      const wrapper = await mountPage();
      const column = (selector: string) =>
        wrapper.get(selector).element.closest("[class*=v-col]") as HTMLElement;
      const panes = wrapper.get("[data-blog-panes]");
      expect(panes.findAll("button").map((b) => b.text())).toEqual([
        "Edycja",
        "Podgląd",
      ]);
      expect(column("[data-blog-preview]").style.display).toBe("none");

      await panes.findAll("button")[1]!.trigger("click");
      await flushPromises();
      expect(column("[data-blog-preview]").style.display).toBe("");
      expect(column("textarea").style.display).toBe("none");
    } finally {
      window.innerWidth = width;
      window.dispatchEvent(new Event("resize"));
    }
  });

  it("puts the form beside the preview on a wide screen", async () => {
    const wrapper = await mountPage();
    expect(wrapper.find("[data-blog-panes]").exists()).toBe(false);
    expect(wrapper.text()).toContain("Edycja");
    expect(wrapper.text()).toContain("Podgląd");
  });

  it("draws the post's group in the preview from what the panel read", async () => {
    // The public route serves no draft post, and the auth mock here has no
    // `authFetch`: a group asking it would fail to draw.
    answer("preview", () => ({
      body: { type: "minimark", value: [["group", {}]] },
      problems: [],
      readingMinutes: null,
    }));
    const wrapper = await mountPage();

    expect(calls("group")).toEqual([{ method: "GET", query: { id: "p1" } }]);
    await vi.waitFor(() =>
      expect(
        wrapper.get("[data-blog-preview] [data-testid=blog-group-row]").text(),
      ).toContain("Anna Wzorowa"),
    );
    expect(wrapper.get("[data-blog-group-panel]").text()).toContain(
      "Anna Wzorowa",
    );
  });

  it("opens the post the address names", async () => {
    const wrapper = await mountPage({ id: "p2" });

    expect(value(wrapper, "title")).toBe("Stary wpis");
  });

  it("starts a new post on today's date in Warsaw, signed by the team", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    // Already the 6th in Warsaw, still the 5th in UTC.
    vi.setSystemTime(new Date("2026-12-05T23:30:00.000Z"));
    answer("posts", () => ({ posts: [] }));

    const wrapper = await mountPage();

    expect(value(wrapper, "title")).toBe("");
    expect(value(wrapper, "date")).toBe("2026-12-06");
    expect(wrapper.get("[data-blog-authors]").text()).toContain(
      "Zespół Koryta.pl",
    );
    expect(wrapper.find("[data-blog-preview-empty]").exists()).toBe(true);
  });

  it("makes the address of a new post from its title, until one is typed", async () => {
    answer("posts", () => ({ posts: [] }));
    const wrapper = await mountPage();

    await input(wrapper, "title").setValue("Kto zasiada w Łodzi");
    expect(value(wrapper, "slug")).toBe("kto-zasiada-w-lodzi");

    await input(wrapper, "slug").setValue("moj-adres");
    await input(wrapper, "title").setValue("Inny tytuł");
    expect(value(wrapper, "slug")).toBe("moj-adres");
  });

  it("keeps the address of a published post", async () => {
    const wrapper = await mountPage({ id: "p2" });

    expect(input(wrapper, "slug").attributes("readonly")).toBeDefined();
    await input(wrapper, "title").setValue("Nowy tytuł");
    expect(value(wrapper, "slug")).toBe("stary-wpis");
  });

  it("saves what the form says, at the revision it was opened at", async () => {
    const wrapper = await mountPage();
    expect(
      wrapper.get("[data-blog-save]").attributes("disabled"),
    ).toBeDefined();

    await input(wrapper, "content").setValue("Nowy tekst.\n");
    await wrapper.get("[data-blog-save]").trigger("click");
    await flushPromises();

    expect(calls("save")).toEqual([
      {
        body: {
          id: "p1",
          baseRevisionId: "rev-p1",
          meta: {
            title: "Wzór grupy",
            slug: "wzor-grupy",
            description: "Opis wpisu.",
            date: "2026-12-05",
            authors: ["Zespół Koryta.pl"],
          },
          content: "Nowy tekst.\n",
        },
      },
    ]);
    // Saved: nothing is left to save, and the next save names the new revision.
    expect(
      wrapper.get("[data-blog-save]").attributes("disabled"),
    ).toBeDefined();
    await input(wrapper, "content").setValue("Jeszcze nowszy.\n");
    await wrapper.get("[data-blog-save]").trigger("click");
    await flushPromises();
    expect(calls("save")[1]?.body).toMatchObject({
      baseRevisionId: "rev-saved",
    });
  });

  describe("while an answer is on its way", () => {
    /** Has `url` answer only when the returned function is called. */
    function hold(url: string, reply: (request: Request) => unknown) {
      const landing: (() => void)[] = [];
      answer(
        url,
        (request) =>
          new Promise((resolve) => {
            landing.push(() => resolve(reply(request)));
          }),
      );
      return async () => {
        for (const land of landing.splice(0)) land();
        await flushPromises();
      };
    }
    /** Whether another post can be opened: picked, and started. */
    const openable = (wrapper: Mounted) => [
      !wrapper.getComponent({ name: "VSelect" }).props("readonly"),
      wrapper.get("[data-blog-new]").attributes("disabled") === undefined,
    ];
    /** Whether the form takes no typing. */
    const still = (wrapper: Mounted) =>
      !!wrapper.get("[data-blog-title]").element.closest("[inert]");

    it("takes no typing before the first post is open", async () => {
      // What was typed over the list went under the post the list opened.
      const land = hold("posts", () => ({ posts: structuredClone(POSTS) }));
      const wrapper = await mountPage();
      expect(still(wrapper)).toBe(true);
      expect(openable(wrapper)).toEqual([false, false]);

      await land();
      expect(value(wrapper, "title")).toBe("Wzór grupy");
      expect(still(wrapper)).toBe(false);
      expect(openable(wrapper)).toEqual([true, true]);
    });

    it("opens a new post only once the last one is saved", async () => {
      // Opened before that, the second post was saved over the first.
      answer("posts", () => ({ posts: [] }));
      const land = hold("save", ({ body }) => ({
        id: `new-${calls("save").length}`,
        slug: (body!.meta as { slug: string }).slug,
        revisionId: "rev-1",
        published: false,
        unchanged: false,
      }));
      const wrapper = await mountPage();
      const write = async (title: string) => {
        await input(wrapper, "title").setValue(title);
        await input(wrapper, "description").setValue("Opis.");
        await input(wrapper, "content").setValue("Tekst.");
        await wrapper.get("[data-blog-save]").trigger("click");
        await flushPromises();
      };

      await write("Pierwszy");
      expect(openable(wrapper)).toEqual([false, false]);
      // Typed on meanwhile, the text stays, as changes not saved yet.
      await input(wrapper, "content").setValue("Tekst, dalej.");
      await land();
      expect(value(wrapper, "content")).toBe("Tekst, dalej.");
      expect(wrapper.text()).toContain("Niezapisane zmiany");
      await wrapper.get("[data-blog-save]").trigger("click");
      await land();

      expect(openable(wrapper)).toEqual([true, true]);
      await wrapper.get("[data-blog-new]").trigger("click");
      await flushPromises();
      await write("Drugi");
      expect(
        calls("save").map(({ body }) => [
          body!.id,
          (body!.meta as { title: string }).title,
        ]),
      ).toEqual([
        [undefined, "Pierwszy"],
        ["new-1", "Pierwszy"],
        [undefined, "Drugi"],
      ]);
      await land();
    });

    it("takes no typing and no save while another post is opened", async () => {
      const wrapper = await mountPage();
      const land = hold("post", ({ query }) => editable(query!.id!));
      await input(wrapper, "content").setValue("Nowy tekst.\n");
      vi.stubGlobal("confirm", () => true);
      expect(still(wrapper)).toBe(false);

      await wrapper
        .getComponent({ name: "VSelect" })
        .vm.$emit("update:modelValue", "p2");
      await flushPromises();
      expect(still(wrapper)).toBe(true);
      expect(
        wrapper.get("[data-blog-save]").attributes("disabled"),
      ).toBeDefined();

      await land();
      expect(still(wrapper)).toBe(false);
      expect(value(wrapper, "content")).toBe("Tekst wpisu p2.\n");
    });
  });

  it("does not send fields the schema refuses, and says which", async () => {
    const wrapper = await mountPage();

    await input(wrapper, "title").setValue("  ");
    await wrapper.get("[data-blog-save]").trigger("click");
    await flushPromises();

    expect(calls("save")).toEqual([]);
    expect(wrapper.get("[data-blog-title]").text()).toContain("Wpisz tytuł");
  });

  it("puts an address taken by another post on the address field", async () => {
    answer("save", () => {
      throw refusal(409, "Adres /blog/wzor-grupy ma już inny wpis.", {
        field: "slug",
      });
    });
    const wrapper = await mountPage();

    await input(wrapper, "content").setValue("Nowy tekst.\n");
    await wrapper.get("[data-blog-save]").trigger("click");
    await flushPromises();

    expect(wrapper.get("[data-blog-slug]").text()).toContain(
      "Adres /blog/wzor-grupy ma już inny wpis.",
    );
  });

  it("offers to reload a post somebody else changed meanwhile", async () => {
    answer("save", () => {
      throw refusal(
        409,
        "Wpis zmienił się od otwarcia edytora. Odśwież i zapisz jeszcze raz.",
        { field: "base" },
      );
    });
    const wrapper = await mountPage();

    await input(wrapper, "content").setValue("Nowy tekst.\n");
    await wrapper.get("[data-blog-save]").trigger("click");
    await flushPromises();

    expect(wrapper.get("[data-blog-stale]").text()).toContain(
      "Wpis zmienił się od otwarcia edytora.",
    );
    await wrapper.get("[data-blog-reload]").trigger("click");
    await flushPromises();
    expect(calls("post")).toHaveLength(2);
    expect(value(wrapper, "content")).toBe("Tekst wpisu p1.\n");
    expect(wrapper.find("[data-blog-stale]").exists()).toBe(false);
  });

  it("says a post did not open only until another is opened", async () => {
    answer("post", ({ query }) => {
      if (query!.id === "p1") throw refusal(404, "Nie ma takiego wpisu.", {});
      return editable(query!.id!);
    });
    const wrapper = await mountPage();
    const picker = wrapper.findComponent({ name: "VSelect" });
    const error = () => wrapper.find("[data-blog-post-error]");
    expect(error().text()).toContain("Nie ma takiego wpisu.");

    await picker.vm.$emit("update:modelValue", "p2");
    await flushPromises();
    expect(value(wrapper, "title")).toBe("Stary wpis");
    expect(error().exists()).toBe(false);

    await picker.vm.$emit("update:modelValue", "p1");
    await flushPromises();
    expect(error().exists()).toBe(true);
    await wrapper.get("[data-blog-new]").trigger("click");
    await flushPromises();
    expect(error().exists()).toBe(false);
  });

  it("keeps saying the list did not load, past the new post it opens", async () => {
    answer("posts", () => {
      throw new Error("fetch failed");
    });
    const wrapper = await mountPage();

    expect(wrapper.text()).toContain(
      "Nie udało się wczytać wpisów: fetch failed",
    );
    expect(value(wrapper, "title")).toBe("");
  });

  it("asks for a preview once typing pauses, and shows only the newest", async () => {
    // Before the mount, so that no debounce the page starts runs on a real
    // clock.
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const wrapper = await mountPage();
    await vi.advanceTimersByTimeAsync(600);
    // By what they asked: an earlier test's debounce can still fire.
    const asked = (content: string) =>
      calls("preview").filter(({ body }) => body?.content === content);
    expect(asked("Tekst wpisu p1.\n")).toHaveLength(1);

    // The first answer comes back after the second.
    let answerFirst: (() => void) | undefined;
    answer("preview", ({ body }) => {
      const content = String(body!.content);
      if (content !== "Pierwszy.") return previewOf(content);
      return new Promise((resolve) => {
        answerFirst = () => resolve(previewOf(content));
      });
    });

    await input(wrapper, "content").setValue("Pierwszy.");
    await vi.advanceTimersByTimeAsync(599);
    expect(asked("Pierwszy.")).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(1);
    expect(asked("Pierwszy.")).toHaveLength(1);

    await input(wrapper, "content").setValue("Drugi.");
    await vi.advanceTimersByTimeAsync(600);
    expect(asked("Drugi.")).toHaveLength(1);
    await flushPromises();
    answerFirst!();
    await flushPromises();

    const preview = wrapper.get("[data-blog-preview]").text();
    expect(preview).toContain("Drugi.");
    expect(preview).not.toContain("Pierwszy.");
  });

  it("lists the problems, and keeps the post from going out with them", async () => {
    answer("preview", ({ body }) =>
      previewOf(String(body!.content), [
        "„chart” stoi w akapicie. Napisz go w osobnej linii, od „::chart”.",
      ]),
    );
    const wrapper = await mountPage();

    expect(wrapper.get("[data-blog-problems]").text()).toContain(
      "„chart” stoi w akapicie.",
    );
    expect(
      wrapper.get("[data-blog-publish]").attributes("disabled"),
    ).toBeDefined();
  });

  it("asks before it publishes, and saves the changes first", async () => {
    const wrapper = await mountPage();
    await input(wrapper, "content").setValue("Nowy tekst.\n");

    await wrapper.get("[data-blog-publish]").trigger("click");
    await flushPromises();
    expect(calls("publish")).toEqual([]);
    expect(document.body.textContent).toContain("Opublikować wpis?");
    expect(document.body.textContent).toContain(
      "„Wzór grupy” pojawi się na /blog i na stronie głównej.",
    );

    (document.querySelector("[data-blog-confirm-yes]") as HTMLElement).click();
    await flushPromises();

    expect(calls("save")).toHaveLength(1);
    expect(calls("publish")).toEqual([{ body: { id: "p1", published: true } }]);
    expect(wrapper.find("[data-blog-unpublish]").exists()).toBe(true);
    expect(wrapper.find("[data-blog-open]").attributes("href")).toBe(
      "/blog/wzor-grupy",
    );
  });

  it("asks before it takes a post down", async () => {
    const wrapper = await mountPage({ id: "p2" });

    await wrapper.get("[data-blog-unpublish]").trigger("click");
    await flushPromises();
    expect(document.body.textContent).toContain(
      "„Stary wpis” zniknie z /blog i ze strony głównej.",
    );
    (document.querySelector("[data-blog-confirm-yes]") as HTMLElement).click();
    await flushPromises();

    expect(calls("publish")).toEqual([
      { body: { id: "p2", published: false } },
    ]);
    expect(wrapper.find("[data-blog-publish]").exists()).toBe(true);
  });

  it("asks before leaving unsaved changes, by link or by closing", async () => {
    const confirm = vi.fn(() => false);
    vi.stubGlobal("confirm", confirm);
    /** Whether the page asks the browser to keep the tab open. */
    const holdsTheTab = () => {
      const unload = new Event("beforeunload", { cancelable: true });
      window.dispatchEvent(unload);
      return unload.defaultPrevented;
    };
    const wrapper = await mountPage();
    expect(leave.guard?.()).toBe(true);
    expect(holdsTheTab()).toBe(false);

    await input(wrapper, "content").setValue("Nowy tekst.\n");

    expect(leave.guard?.()).toBe(false);
    expect(confirm).toHaveBeenCalledWith(
      "Masz niezapisane zmiany. Wyjść bez zapisu?",
    );
    expect(holdsTheTab()).toBe(true);

    // Another post from the list is a way out too.
    await wrapper
      .findComponent({ name: "VSelect" })
      .vm.$emit("update:modelValue", "p2");
    await flushPromises();
    expect(calls("post")).toHaveLength(1);
    expect(value(wrapper, "content")).toBe("Nowy tekst.\n");
  });
});
