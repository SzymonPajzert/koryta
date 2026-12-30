import { describe, it, expect, vi } from "vitest";
import { mountSuspended } from "@nuxt/test-utils/runtime";
import { flushPromises } from "@vue/test-utils";
import { nextTick, ref, type Ref } from "vue";
import ArticleDetailView from "../../../app/components/article/DetailView.vue";
import MentionChips from "../../../app/components/article/MentionChips.vue";
import GraphSection from "../../../app/components/graph/Section.vue";
import { authFetch, authRequest, useAuthState } from "~/composables/auth";
import type { ArticleRelation } from "../../../server/api/articles/[id]/relations.get";

vi.mock("~/composables/auth", () => ({
  useAuthState: vi.fn(() => ({ user: ref(null), isAdmin: ref(false) })),
  authFetch: vi.fn(),
  authRequest: vi.fn(),
}));
vi.mock("~/composables/extractions", async (importOriginal) => ({
  ...(await importOriginal<typeof import("~/composables/extractions")>()),
  useExtractions: vi.fn(() => ({ data: ref({ facts: [] }) })),
}));
vi.mock("~/composables/captures", async (importOriginal) => ({
  ...(await importOriginal<typeof import("~/composables/captures")>()),
  useCanCapture: vi.fn(() => ref(false)),
}));
// Even mounted shallow, the page starts the graph's lazy import, which can
// outlive the file's environment (see place/DetailView.test.ts).
vi.mock("~/components/graph/Container.vue", () => ({
  default: { name: "GraphContainer", render: () => null },
}));

const mentioned = (count: number) =>
  Array.from({ length: count }, (_, i) => ({
    edgeId: `e${i}`,
    nodeId: `p${i}`,
    nodeType: "person",
    name: `Osoba ${i}`,
  })) as unknown as ArticleRelation[];

const ARTICLE = { id: "a", type: "article", name: "Lista", published: true };

/** The article page with `count` people named. `name` changes how many, as the
 * drafts a signed in reader gets do. */
async function mountWith(count: number) {
  const relations: Ref<{ topics: never[]; mentions: ArticleRelation[] }> = ref({
    topics: [],
    mentions: mentioned(count),
  });
  const answer = (url: string) => {
    if (url.includes("/relations")) return relations;
    if (url.includes("byReference")) return ref({ edges: [] });
    return ref({ node: ARTICLE });
  };
  vi.mocked(authFetch).mockImplementation(((url: string) => ({
    data: answer(url),
    status: ref("success"),
    refresh: vi.fn(),
  })) as never);

  const page = await mountSuspended(ArticleDetailView, {
    props: { nodeId: "a" },
    // Every child stubbed: each fetches on its own, and what is under test is
    // which of them the page mounts.
    shallow: true,
    global: { renderStubDefaultSlot: true },
  });
  return {
    section: () => page.findComponent(GraphSection),
    /** The graph itself, which a shallow mount leaves as its lazy wrapper. */
    drawn: () =>
      page.find('async-component-wrapper-stub[source^="/api/graph/"]').exists(),
    /** The line under it, and whether that waits for the graph: laid out, not
     * drawn. */
    caption: () => {
      const line = page
        .findAll("p")
        .find((p) => p.text().startsWith("Pokazujemy osoby i instytucje"));
      if (!line) return undefined;
      return line.classes().includes("article-graph-note--waiting")
        ? "waiting"
        : "drawn";
    },
    name: async (more: number) => {
      relations.value = { topics: [], mentions: mentioned(more) };
      await nextTick();
    },
  };
}

describe("an article's graph", () => {
  it("is drawn at once for up to fifty names", async () => {
    const { section, drawn, caption } = await mountWith(50);
    expect(drawn()).toBe(true);
    expect(section().exists()).toBe(false);
    expect(caption()).toBe("drawn");
  });

  it("waits for the reader to ask above fifty", async () => {
    const { section, drawn, caption } = await mountWith(51);
    expect(drawn()).toBe(false);
    expect(section().props()).toMatchObject({
      onRequest: true,
      open: false,
      height: 460,
      source: "/api/graph/article/a?latest=false",
    });
    expect(caption()).toBeUndefined();

    section().vm.$emit("update:open", true);
    await nextTick();
    expect(section().props("open")).toBe(true);
    expect(caption()).toBe("waiting");

    section().vm.$emit("settled");
    await nextTick();
    expect(caption()).toBe("drawn");
  });

  it("is not taken away by the names a signed in reader's drafts add", async () => {
    const { section, drawn, name } = await mountWith(43);
    await name(219);
    expect(drawn()).toBe(true);
    expect(section().exists()).toBe(false);
  });

  it("is decided by the first names there are, where the page opens with none", async () => {
    // A draft article: the server's anonymous render has nothing of it.
    const { section, drawn, name } = await mountWith(0);
    expect(section().exists()).toBe(false);
    await name(60);
    expect(section().exists()).toBe(true);
    expect(drawn()).toBe(false);
  });
});

describe("taking a mention off", () => {
  it("asks once for two quick clicks, and says that it waits", async () => {
    vi.mocked(useAuthState).mockReturnValueOnce({
      user: ref({ uid: "reader" }),
      isAdmin: ref(false),
    } as never);
    const relations = ref({ topics: [], mentions: mentioned(1) });
    vi.mocked(authFetch).mockImplementation(((url: string) => ({
      data: url.includes("/relations")
        ? relations
        : ref(url.includes("byReference") ? { edges: [] } : { node: ARTICLE }),
      status: ref("success"),
      refresh: vi.fn(),
    })) as never);
    let answer = (_changed: unknown) => {};
    vi.mocked(authRequest).mockImplementation(
      () => new Promise((resolve) => (answer = resolve)) as never,
    );
    const page = await mountSuspended(ArticleDetailView, {
      props: { nodeId: "a" },
      shallow: true,
      global: {
        renderStubDefaultSlot: true,
        stubs: {
          ArticleMentionChips: MentionChips,
          VChip: false,
          VIcon: false,
        },
      },
    });

    const remove = page.get('[data-testid="article-mention-remove"]');
    await remove.trigger("click");
    await remove.trigger("click");
    expect(authRequest).toHaveBeenCalledOnce();

    answer({ mentions: [], awaitingRemoval: ["p0"] });
    await flushPromises();
    expect(page.get('[data-testid="article-mention-notice"]').text()).toBe(
      "Usunięcie czeka na administratora.",
    );
  });
});
