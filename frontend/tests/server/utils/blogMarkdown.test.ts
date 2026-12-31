// @vitest-environment node
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import { parseMarkdown } from "@nuxtjs/mdc/runtime/parser/index";
import { fromHast } from "minimark/hast";
import {
  blogContentProblems,
  parseBlogMarkdown,
} from "../../../server/utils/blogMarkdown";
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

  it("gives a heading the same id every time its post is read", async () => {
    const first = await parseBlogMarkdown("## Źródła\n\nTekst.\n");

    expect(await parseBlogMarkdown("## Źródła\n\nTekst.\n")).toEqual(first);
  });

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

describe("blogContentProblems", () => {
  it("finds nothing wrong with a plain post, and times it", async () => {
    const words = Array.from({ length: 400 }, (_, i) => `słowo${i}`).join(" ");
    const checked = await blogContentProblems(`## Śródtytuł\n\n${words}\n`);

    expect(checked.problems).toEqual([]);
    expect(checked.readingMinutes).toBe(2);
    expect(checked.body.value).toContainEqual([
      "h2",
      expect.any(Object),
      "Śródtytuł",
    ]);
  });

  it("refuses front matter, which MDC would drop unread", async () => {
    const checked = await blogContentProblems(
      "---\ntitle: Tytuł\n---\nTekst wpisu.\n",
    );

    expect(checked.problems).toEqual([
      expect.stringMatching(/zaczyna się blokiem „---”/),
    ]);
    // A line of dashes further down is a rule, not front matter.
    expect(
      (await blogContentProblems("Tekst.\n\n---\n\nDalej.\n")).problems,
    ).toEqual([]);
  });

  it("sees front matter behind CRLF line ends too", async () => {
    expect(
      (await blogContentProblems("---\r\ntitle: x\r\n---\r\nTekst.\r\n"))
        .problems,
    ).toEqual([expect.stringMatching(/„---”/)]);
  });

  it("refuses a post with no text", async () => {
    expect((await blogContentProblems("  \n\n")).problems).toEqual([
      "Wpis nie ma treści.",
    ]);
  });

  it("lists what validatePostBody finds", async () => {
    const { problems } = await blogContentProblems(
      '# Tytuł\n\n<iframe src="x"></iframe>\n\nTekst :callout i dalej.\n',
    );

    expect(problems).toEqual([
      expect.stringMatching(/Nagłówek „#”/),
      expect.stringMatching(/Nieznany element „iframe”/),
      expect.stringMatching(/„callout” stoi w akapicie/),
    ]);
  });
});
