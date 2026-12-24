import { beforeEach, describe, expect, it, vi } from "vitest";
import { getPageMeta } from "../../functions/src/getPageMeta";

const { fetched } = vi.hoisted(() => ({ fetched: vi.fn() }));

vi.mock("axios", () => ({
  default: {
    get: async (url: string) => {
      fetched(url);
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

const call = (auth?: { uid: string }) =>
  getPageMeta.run({
    data: { url: "example.pl/artykul" },
    auth,
  } as unknown as Parameters<typeof getPageMeta.run>[0]);

beforeEach(() => fetched.mockClear());

describe("getPageMeta", () => {
  it("fetches nothing for anybody who is not signed in", async () => {
    await expect(call()).rejects.toMatchObject({ code: "unauthenticated" });
    expect(fetched).not.toHaveBeenCalled();
  });

  it("reads the page a signed-in reader is adding", async () => {
    expect(await call({ uid: "reader" })).toEqual({
      title: "Nowy prezes MPWiK",
    });
    expect(fetched).toHaveBeenCalledWith("https://example.pl/artykul");
  });
});
