import { beforeEach, describe, expect, it, vi } from "vitest";
import { getPageMeta } from "../../functions/src/getPageMeta";
import { onOpenWeb } from "../../functions/src/openWeb";
import { CLAIMS, READERS, from, uidOf } from "../rules/access/readers";
import { CALLABLES } from "../rules/access/table";

const { fetched } = vi.hoisted(() => ({ fetched: vi.fn() }));

vi.mock("axios", () => ({
  default: {
    get: async (url: string, how: object) => {
      fetched(url, how);
      return {
        headers: { "content-type": "text/html" },
        data: new Uint8Array(),
      };
    },
    isAxiosError: () => false,
  },
}));
// It reads the page with cheerio, which is installed for functions/ alone.
vi.mock("../../functions/src/pageMeta", () => ({
  readPage: () => ({ title: "Nowy prezes MPWiK", encodingSource: "header" }),
}));

beforeEach(() => fetched.mockClear());

describe("getPageMeta", () => {
  it.each(READERS)("fetches a page for whom its row says: %s", async (who) => {
    const token = CLAIMS[who];
    const answer = getPageMeta.run({
      data: { url: "example.pl/artykul" },
      auth: token ? { uid: uidOf(who), token } : undefined,
    } as unknown as Parameters<typeof getPageMeta.run>[0]);

    if (from(CALLABLES.getPageMeta!, who)) {
      expect(await answer).toEqual({ title: "Nowy prezes MPWiK" });
      expect(fetched).toHaveBeenCalledWith(
        "https://example.pl/artykul",
        expect.objectContaining(onOpenWeb.request),
      );
    } else {
      await expect(answer).rejects.toMatchObject({ code: "unauthenticated" });
      expect(fetched).not.toHaveBeenCalled();
    }
  });

  it("fetches nothing from this machine or a private network", async () => {
    const answer = getPageMeta.run({
      data: { url: "http://127.0.0.1:8080/" },
      auth: { uid: "u", token: {} },
    } as unknown as Parameters<typeof getPageMeta.run>[0]);

    await expect(answer).rejects.toMatchObject({ code: "internal" });
    expect(fetched).not.toHaveBeenCalled();
  });
});
