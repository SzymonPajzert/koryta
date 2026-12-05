// @vitest-environment node
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import { parseMarkdown } from "@nuxtjs/mdc/runtime/parser/index";
import { fromHast } from "minimark/hast";
import { parseBlogMarkdown } from "../../../server/utils/blogMarkdown";
import { localizeFootnotes, type MinimarkBody } from "../../../shared/blog";

const dir = fileURLToPath(new URL("../../../content/blog", import.meta.url));
const files = readdirSync(dir).filter((name) => name.endsWith(".md"));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("parseBlogMarkdown", () => {
  it("has posts to compare against", () => {
    expect(files.length).toBeGreaterThan(0);
  });

  it.each(files)(
    "gives content/blog/%s the tree the lint parses",
    async (file) => {
      // The lint's parse (tests/content/blogPosts.test.ts) with footnotes in
      // Polish, as /api/blog/[slug] serves a file.
      const source = readFileSync(`${dir}/${file}`, "utf8");
      const plain = fromHast((await parseMarkdown(source)).body);

      expect((await parseBlogMarkdown(source)).value).toEqual(
        localizeFootnotes({ type: "minimark", value: plain.value }).value,
      );
    },
  );

  it("puts the footnotes under a Polish heading", async () => {
    const body = await parseBlogMarkdown("Tekst[^1].\n\n[^1]: Przypis.\n");

    expect(JSON.stringify(body.value)).toContain(
      '["h2",{"id":"footnote-label"},"Przypisy"]',
    );
  });

  it("turns an emoji shortcode into the emoji", async () => {
    expect((await parseBlogMarkdown("Hej :smile:\n")).value).toEqual([
      ["p", {}, "Hej 😄"],
    ]);
  });

  it("leaves a fenced block plain, with no request to a highlighter", async () => {
    // #mdc-imports resolves here as in Nitro, so its highlighter is in reach:
    // left on, it adds a <style> and styles the block, and on the server it
    // asks /api/_mdc/highlight, which nothing answers.
    const $fetch = vi.fn();
    vi.stubGlobal("$fetch", $fetch);
    const fetch = vi.spyOn(globalThis, "fetch");

    const body: MinimarkBody = await parseBlogMarkdown(
      "```ts\nconst a = 1;\n```\n",
    );

    expect(body.value).toEqual([
      [
        "pre",
        {
          className: ["language-ts"],
          code: "const a = 1;\n",
          language: "ts",
          meta: "",
        },
        ["code", { __ignoreMap: "" }, "const a = 1;\n"],
      ],
    ]);
    expect($fetch).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
  });

  it("reads CRLF and CR line ends as LF", async () => {
    const lf = await parseBlogMarkdown("Pierwszy\nwiersz.\n\nDrugi akapit.\n");

    expect(
      await parseBlogMarkdown("Pierwszy\r\nwiersz.\r\n\r\nDrugi akapit.\r\n"),
    ).toEqual(lf);
    expect(
      await parseBlogMarkdown("Pierwszy\rwiersz.\r\rDrugi akapit.\r"),
    ).toEqual(lf);
  });
});
