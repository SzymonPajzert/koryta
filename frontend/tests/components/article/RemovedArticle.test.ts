import { describe, it, expect, vi } from "vitest";
import { mountSuspended } from "@nuxt/test-utils/runtime";
import { ref } from "vue";
import ArticleDetailView from "../../../app/components/article/DetailView.vue";
import { authFetch } from "~/composables/auth";

vi.mock("~/composables/auth", () => ({
  useAuthState: vi.fn(() => ({
    user: ref({ uid: "admin" }),
    isAdmin: ref(true),
    isDatascience: ref(false),
  })),
  authFetch: vi.fn(),
  authRequest: vi.fn(),
}));

/** The page over an article with `fields`, its children stubbed. */
async function mountWith(fields: Record<string, unknown>) {
  vi.mocked(authFetch).mockReturnValue({
    data: ref({
      node: { id: "a1", type: "article", name: "Artykuł", ...fields },
    }),
    status: ref("success"),
    refresh: vi.fn(),
  } as never);
  return mountSuspended(ArticleDetailView, {
    props: { nodeId: "a1" },
    shallow: true,
    global: { renderStubDefaultSlot: true },
  });
}

describe("a removed article", () => {
  it("says that a removed page was removed", async () => {
    const REMOVED = "Strona usunięta - widzą ją tylko administratorzy.";
    expect((await mountWith({ deleted: true })).text()).toContain(REMOVED);
    expect((await mountWith({ published: true })).text()).not.toContain(
      REMOVED,
    );
  });
});
