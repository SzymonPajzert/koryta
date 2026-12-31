import { describe, it, expect } from "vitest";
import { pageElements, readPage } from "../../functions/src/pageMeta";
import { pageTitles } from "../../scripts/migrate/retitle-url-named-articles";

const read = (html: string) =>
  readPage(new TextEncoder().encode(html), "text/html; charset=utf-8");

describe("readPage", () => {
  it("takes the first title, trimmed and with its entities read", () => {
    const page = read(
      "<head><title>\n Żuk &amp; Żaba </title></head><svg><title>Logo</title></svg>",
    );
    expect(page.title).toBe("Żuk & Żaba");
  });

  it("answers with an empty title where the page has none", () => {
    expect(read("<p>Bez tytułu</p>")).toMatchObject({ title: "" });
    expect(read("")).toMatchObject({ title: "" });
  });

  it("takes the first ld+json block as it is written", () => {
    const page = read(
      `<title>A</title><script>var a = 1</script>` +
        `<script type="Application/LD+JSON">{"a":"b &amp; <i>c</i>"}</script>` +
        `<script type="application/ld+json">{"second":true}</script>`,
    );
    expect(page.ldJson).toBe(`{"a":"b &amp; <i>c</i>"}`);
  });

  it("leaves ldJson out where there is no block, or an empty one", () => {
    expect(read("<title>A</title>")).not.toHaveProperty("ldJson");
    expect(
      read(`<script type="application/ld+json"></script>`),
    ).not.toHaveProperty("ldJson");
  });

  it("reads a page nested too deep to walk by recursion", () => {
    const deep = "<div>".repeat(100_000);
    expect(read(`${deep}<title>Na dnie</title>`).title).toBe("Na dnie");
  });
});

describe("pageElements", () => {
  it("lists elements in the order they are written, noscript included", () => {
    const names = [
      ...pageElements("<body><noscript><p><b></b></p></noscript><i></i>"),
    ].map(({ name }) => name);
    expect(names).toEqual(["html", "head", "body", "noscript", "p", "b", "i"]);
  });
});

describe("pageTitles", () => {
  it("gives the title, then og:title", () => {
    expect(
      pageTitles(
        pageElements(
          `<title> Tytuł </title><meta property="og:title" content="Inny ">`,
        ),
      ),
    ).toEqual(["Tytuł", "Inny"]);
    expect(pageTitles(pageElements("<p></p>"))).toEqual(["", ""]);
  });
});
