import { describe, it, expect } from "vitest";
import {
  generateNodeUrl,
  isNodePageUrl,
  mangledIdKey,
  mayBeMangledId,
  parseEntityUrlSlug,
  slugRedirectCode,
} from "../../shared/slugs";
import type { Node, Region } from "../../shared/model";

/** A place node, with whatever identifiers the caller wants to give it. */
function place(fields: Record<string, unknown>): Node {
  return { type: "place", name: "Podmiot", ...fields } as unknown as Node;
}

describe("generateNodeUrl", () => {
  it("opens a company's own page", () => {
    // Between 2026-05-21 and 2026-08-24 this answered
    // `/eksploruj/tabela?place=abc` instead, and the company page was
    // unreachable behind that redirect.
    expect(generateNodeUrl(place({ id: "abc", krsNumber: "0000033198" }))).toBe(
      "/instytucja/podmiot-abc",
    );
  });

  it("does the same for an institution with no KRS number", () => {
    // Ministries, urzędy and wojewódzkie fundusze are not in the register, so
    // the url is keyed on the node id and the name only decorates it.
    expect(
      generateNodeUrl(
        place({ id: "ministerstwo", name: "Ministerstwo Infrastruktury" }),
      ),
    ).toBe("/instytucja/ministerstwo-infrastruktury-ministerstwo");
  });

  it("opens a region's own page, a gmina's and Kraków's alike", () => {
    // Every region but Kraków was the table filtered to it until December
    // 2026, for want of a page.
    const region = (id: string, name: string) =>
      generateNodeUrl({ type: "region", id, name } as unknown as Node);
    expect(region("teryt2215042", "Gmina Choczewo")).toBe(
      "/region/gmina-choczewo-teryt2215042",
    );
    expect(region("teryt1261", "Kraków")).toBe("/region/krakow-teryt1261");
  });

  it("names a województwo in full, however it is stored", () => {
    const stored = { type: "region", id: "teryt10", teryt: "10" } as Region;
    const path = "/region/wojewodztwo-lodzkie-teryt10";
    expect(generateNodeUrl({ ...stored, name: "łódzkie" })).toBe(path);
    expect(generateNodeUrl({ ...stored, name: "Województwo łódzkie" })).toBe(
      path,
    );
  });

  it("has no url for a node that was never saved", () => {
    expect(generateNodeUrl(place({ krsNumber: "0000033198" }))).toBeUndefined();
  });

  it("gives an article the readable url the sitemap advertises", () => {
    // Articles used to fall past every branch and come back undefined, which
    // [seoType]/[slug].vue then redirected to the site root - so every article
    // link in the sitemap, and every one ever shared, landed on the homepage.
    expect(
      generateNodeUrl({
        type: "article",
        id: "DRf5LYAdf5TwXKDZYMcP",
        name: "1,7 mln dla młodego lekarza",
      } as unknown as Node),
    ).toBe("/artykul/1-7-mln-dla-mlodego-lekarza-DRf5LYAdf5TwXKDZYMcP");
  });

  it("moves an article's address with its name, and keeps its id in both", () => {
    // retitle-url-named-articles.ts renames the articles named after their
    // own url. The old address still carries the id, which is what
    // [seoType]/[slug].vue resolves before it sends the reader on - with a
    // 301, as e2e/article_propose.spec.ts checks for a stale article slug.
    const id = "OxjwBd9r9vn4NGw9mzjW";
    const before = generateNodeUrl({
      type: "article",
      id,
      name: "https://bip.karczew.pl/fls/bip_pliki/2024_10/BIPF0000000000000Z/Kowalski_Jan_zanonimi.pdf",
    } as unknown as Node)!;
    const after = generateNodeUrl({
      type: "article",
      id,
      name: "Jan Kowalski: dokument z bip.karczew.pl",
    } as unknown as Node)!;

    expect(before).toBe(
      `/artykul/https-bip-karczew-pl-fls-bip-pliki-2024-10-bipf0000000000000z-kowalski-jan-zanonimi-pdf-${id}`,
    );
    expect(after).toBe(`/artykul/jan-kowalski-dokument-z-bip-karczew-pl-${id}`);
    expect(parseEntityUrlSlug(before.split("/")[2]!).id).toBe(id);
    expect(slugRedirectCode(after)).toBe(301);
  });

  it("sends a blog post written on the site to the blog, draft or not", () => {
    const post = {
      type: "article",
      id: "Pq7RsT2uVw9XyZ0aBc1D",
      name: "Wzór grupy",
      blog: { slug: "grupa-wzor" },
    };
    expect(generateNodeUrl(post as unknown as Node)).toBe("/blog/grupa-wzor");
    expect(
      generateNodeUrl({ ...post, published: false } as unknown as Node),
    ).toBe("/blog/grupa-wzor");
  });

  it("keeps an article whose blog map has no slug at /artykul", () => {
    expect(
      generateNodeUrl({
        type: "article",
        id: "Pq7RsT2uVw9XyZ0aBc1D",
        name: "Wzór grupy",
        blog: { slug: "" },
      } as unknown as Node),
    ).toBe("/artykul/wzor-grupy-Pq7RsT2uVw9XyZ0aBc1D");
  });

  it("keeps the id's case, which the document id depends on", () => {
    const url = generateNodeUrl({
      type: "person",
      id: "SVb31mmNOMmlOy1BsPhH",
      name: "Adam Niedziałek",
    } as unknown as Node);
    expect(url).toBe("/osoba/adam-niedzialek-SVb31mmNOMmlOy1BsPhH");
  });
});

describe("mayBeMangledId", () => {
  it("suspects an id that has letters but no capital", () => {
    // Every person page advertised its id like this until 2026-08-08.
    expect(mayBeMangledId("svb31mmnommloy1bsphh")).toBe(true);
  });

  it("suspects an id that ends in punctuation", () => {
    expect(mayBeMangledId("qYJdVvw8Up88QRwoATsj.")).toBe(true);
  });

  it("trusts an id with a capital in it", () => {
    expect(mayBeMangledId("SVb31mmNOMmlOy1BsPhH")).toBe(false);
  });

  it("trusts an id with no letters at all, which has no case to lose", () => {
    expect(mayBeMangledId("1")).toBe(false);
  });
});

describe("mangledIdKey", () => {
  it("is the same for an id and its lowercased, punctuated copies", () => {
    const key = mangledIdKey("SVb31mmNOMmlOy1BsPhH");
    expect(mangledIdKey("svb31mmnommloy1bsphh")).toBe(key);
    expect(mangledIdKey("SVb31mmNOMmlOy1BsPhH.")).toBe(key);
    expect(mangledIdKey("svb31mmnommloy1bsphh),")).toBe(key);
  });

  it("tells apart ids that differ in more than case", () => {
    expect(mangledIdKey("SVb31mmNOMmlOy1BsPhH")).not.toBe(
      mangledIdKey("SVb31mmNOMmlOy1BsPhX"),
    );
  });
});

describe("isNodePageUrl", () => {
  it("is true for a region's page and false for the table filtered to it", () => {
    expect(isNodePageUrl("/region/przemysl-teryt1862")).toBe(true);
    expect(isNodePageUrl("/eksploruj/tabela?teryt=1862")).toBe(false);
  });

  it("is true for a blog post's place on the blog", () => {
    expect(isNodePageUrl("/blog/grupa-wzor")).toBe(true);
  });
});

describe("slugRedirectCode", () => {
  it("moves for good to a node's own page", () => {
    // Under a 302 Google kept the /entity/ url as the page's address.
    expect(
      slugRedirectCode("/osoba/adam-niedzialek-SVb31mmNOMmlOy1BsPhH"),
    ).toBe(301);
    expect(
      slugRedirectCode("/instytucja/amw-invest-warszawa-aRhVbgfIke5i6PqDBZY5"),
    ).toBe(301);
    expect(slugRedirectCode("/region/krakow-teryt1261")).toBe(301);
    // Where the /artykul/ url of a post written on the site goes.
    expect(slugRedirectCode("/blog/grupa-wzor")).toBe(301);
  });

  it("only borrows an address that is no node's own page", () => {
    // A 301 would tell Google that is where the node lives.
    expect(slugRedirectCode("/eksploruj/tabela?teryt=1862")).toBe(302);
  });
});
