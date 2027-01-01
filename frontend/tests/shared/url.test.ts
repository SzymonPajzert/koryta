import { describe, it, expect } from "vitest";
import {
  addressSpellings,
  normalizeUrl,
  normalizeUrlIgnoringPage,
} from "../../shared/url";

describe("normalizeUrl", () => {
  it("matches a scheme-less url against a stored one", () => {
    // The case that kept every extracted fact from finding its article: the
    // pipeline sends no scheme, the crawler stored https.
    expect(normalizeUrl("wpolityce.pl/polityka/736478-sad")).toBe(
      normalizeUrl("https://wpolityce.pl/polityka/736478-sad"),
    );
  });

  it("ignores www., the scheme, case in the host and a trailing slash", () => {
    const forms = [
      "https://www.Example.pl/a/",
      "http://example.pl/a",
      "example.pl/a",
      "www.example.pl/a/",
    ];
    const normalized = new Set(forms.map(normalizeUrl));
    expect([...normalized]).toEqual(["example.pl/a"]);
  });

  it("keeps the path case, which servers do distinguish", () => {
    expect(normalizeUrl("example.pl/Artykul")).not.toBe(
      normalizeUrl("example.pl/artykul"),
    );
  });

  it("keeps the query string, which some sites use as the article id", () => {
    expect(normalizeUrl("example.pl/news?id=7")).not.toBe(
      normalizeUrl("example.pl/news?id=8"),
    );
  });

  it("sets aside what only says where the reader came from", () => {
    for (const tracking of [
      "fbclid=abc",
      "utm_source=poczta&utm_medium=newsletter&utm_campaign=x",
      "tpcc=abc&smclient=00000000-0000-0000-0000-000000000000",
      "NLID=abc&disableRedirects=true",
      // An empty one left beside it goes too.
      "utm_source=x&",
      "_gl=1*abc*_gcl_au*abc",
    ]) {
      expect(normalizeUrl(`https://example.pl/a?${tracking}`), tracking).toBe(
        "example.pl/a",
      );
    }
  });

  it("keeps what stands beside it, in its place", () => {
    expect(
      normalizeUrl("example.pl/news?utm_source=x&id=7&fbclid=abc&wer=1"),
    ).toBe("example.pl/news?id=7&wer=1");
    // Named like one, and not one.
    expect(normalizeUrl("example.pl/a?gclidek=1")).toBe(
      "example.pl/a?gclidek=1",
    );
  });

  it("falls back to comparing verbatim when the url will not parse", () => {
    expect(normalizeUrl("  NOT A URL  ")).toBe("not a url");
  });

  it("drops the fragment, which is never sent to the server", () => {
    expect(
      normalizeUrl("https://www.iswinoujscie.pl/artykuly/56911/#komentarz"),
    ).toBe("iswinoujscie.pl/artykuly/56911");
    expect(
      normalizeUrl("https://example.pl/z-urzedu-do-spolki/#:~:text=prezes"),
    ).toBe(normalizeUrl("example.pl/z-urzedu-do-spolki"));
  });
});

describe("addressSpellings", () => {
  it("holds the address as captures and as the pipeline store it", () => {
    for (const given of [
      "https://www.example.pl/a/",
      "http://example.pl/a",
      "example.pl/a",
      "https://example.pl/a?fbclid=abc#komentarz",
    ]) {
      expect(addressSpellings(given), given).toEqual(
        expect.arrayContaining([
          given,
          "example.pl/a",
          "https://example.pl/a",
          "https://www.example.pl/a/",
          "www.example.pl/a",
        ]),
      );
    }
  });

  it("puts the slash before the query, where a site's front page has one", () => {
    expect(addressSpellings("bip.example.pl?page_id=564")).toContain(
      "https://bip.example.pl/?page_id=564",
    );
  });

  it("names nothing that is another address, and fits into one query", () => {
    for (const given of [
      "https://www.example.pl/a/?utm_source=x&id=7#top",
      "example.pl",
      "nie adres",
    ]) {
      const spellings = addressSpellings(given);
      // Firestore takes 30 values in an `in`.
      expect(spellings.length).toBeLessThan(30);
      expect(new Set(spellings.map(normalizeUrl)).size, given).toBe(1);
    }
  });
});

describe("normalizeUrlIgnoringPage", () => {
  it("sets a numeric page aside", () => {
    // The article, and the second page of its comments.
    expect(
      normalizeUrlIgnoringPage(
        "https://www.iswinoujscie.pl/artykuly/56911/?page=1#komentarz",
      ),
    ).toBe(
      normalizeUrlIgnoringPage("https://www.iswinoujscie.pl/artykuly/56911/"),
    );
    expect(
      normalizeUrlIgnoringPage("iswinoujscie.pl/artykuly/25915/?page=0"),
    ).toBe("iswinoujscie.pl/artykuly/25915");
  });

  it("keeps every other parameter, in its place", () => {
    expect(normalizeUrlIgnoringPage("example.pl/a?id=7&page=2&sort=DESC")).toBe(
      "example.pl/a?id=7&sort=DESC",
    );
    expect(
      normalizeUrlIgnoringPage("facebook.com/profile.php?id=100000000000002"),
    ).toBe("facebook.com/profile.php?id=100000000000002");
  });

  it("keeps a page that is not a number, which names a page rather than counting one", () => {
    expect(normalizeUrlIgnoringPage("example.pl/index.php?page=kontakt")).toBe(
      "example.pl/index.php?page=kontakt",
    );
  });
});
