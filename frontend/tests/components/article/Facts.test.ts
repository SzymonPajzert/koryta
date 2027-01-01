import { describe, it, expect, vi } from "vitest";
import { mountSuspended } from "@nuxt/test-utils/runtime";
import { ref, toValue } from "vue";
import ArticleDetailView from "../../../app/components/article/DetailView.vue";
import { ExtractionCard } from "#components";
import { authFetch } from "~/composables/auth";
import { useExtractions } from "~/composables/extractions";
import type { ExtractionFact } from "~~/shared/model";

vi.mock("~/composables/auth", () => ({
  useAuthState: vi.fn(() => ({
    user: ref({ uid: "czytelnik" }),
    isAdmin: ref(false),
  })),
  authFetch: vi.fn(),
  authRequest: vi.fn(),
}));
vi.mock("~/composables/extractions", async (importOriginal) => ({
  ...(await importOriginal<typeof import("~/composables/extractions")>()),
  useExtractions: vi.fn(),
}));
vi.mock("~/composables/captures", async (importOriginal) => ({
  ...(await importOriginal<typeof import("~/composables/captures")>()),
  useCanCapture: vi.fn(() => ref(false)),
}));

/** The page of the article `a1`, signed in, its children stubbed. */
async function mountWith(
  article: { sourceURL?: string },
  facts: Partial<ExtractionFact>[],
) {
  vi.mocked(authFetch).mockReturnValue({
    data: ref({
      node: { id: "a1", type: "article", name: "Artykuł", ...article },
    }),
    status: ref("success"),
    refresh: vi.fn(),
  } as never);
  vi.mocked(useExtractions).mockReturnValue({
    data: ref({ facts, total: facts.length }),
  } as never);
  return mountSuspended(ArticleDetailView, {
    props: { nodeId: "a1" },
    shallow: true,
    global: { renderStubDefaultSlot: true },
  });
}

const asked = () => vi.mocked(useExtractions).mock.lastCall![0]!;

describe("an article's facts", () => {
  it("are asked for by its page and by its address", async () => {
    await mountWith({ sourceURL: "https://example.pl/a" }, []);

    expect(toValue(asked().articleNodeId)).toBe("a1");
    expect(toValue(asked().articleUrl)).toBe("https://example.pl/a");
  });

  it("are asked for by its page alone where it keeps no address", async () => {
    await mountWith({}, []);

    expect(toValue(asked().articleNodeId)).toBe("a1");
    expect(toValue(asked().articleUrl)).toBeUndefined();
  });

  it("name the article, so that a relation made of one cites it", async () => {
    // The first came before the page did, and names none.
    const page = await mountWith({ sourceURL: "https://example.pl/a" }, [
      { id: "f1", articleUrl: "example.pl/a" },
      { id: "f2", articleUrl: "https://example.pl/a", articleNodeId: "a1" },
    ]);
    await page.find("[data-testid='article-facts-header']").trigger("click");

    expect(
      page
        .findAllComponents(ExtractionCard)
        .map((card) => card.props("fact").articleNodeId),
    ).toEqual(["a1", "a1"]);
  });
});
