import { describe, it, expect } from "vitest";
import { withoutTypedText } from "../../shared/sentry";

describe("withoutTypedText", () => {
  it.each([
    ["/api/search?q=jan+kowalski", "/api/search?q=[Filtered]"],
    [
      '/api/search?latest=true&q="o\'hara"&limit=5#wynik',
      "/api/search?latest=true&q=[Filtered]&limit=5#wynik",
    ],
    // The query string by itself.
    ["q=kowalski&limit=5", "q=[Filtered]&limit=5"],
    ["?q=kowalski", "?q=[Filtered]"],
    // The page to come back to after signing in.
    [
      "/login?redirect=/admin/notatki?q=kowalski&konto=nowe",
      "/login?redirect=/admin/notatki?q=[Filtered]&konto=nowe",
    ],
    [
      "/login?redirect=%2Fadmin%2Fnotatki%3Fq%3Dkowalski%26page%3D2&konto=nowe",
      "/login?redirect=%2Fadmin%2Fnotatki%3Fq%3D[Filtered]&konto=nowe",
    ],
    // In a message.
    [
      '[GET] "/api/search?q=kowalski&limit=5": 500 Server Error',
      '[GET] "/api/search?q=[Filtered]&limit=5": 500 Server Error',
    ],
    [
      "[Firestore Read] 20 docs, triggered by: /api/search?q=kowalski",
      "[Firestore Read] 20 docs, triggered by: /api/search?q=[Filtered]",
    ],
  ])("leaves the text of a search out of %s", (text, left) => {
    expect(withoutTypedText("url", text)).toBe(left);
  });

  it("leaves it out of a parameter sent by itself", () => {
    expect(withoutTypedText("query.q", "kowalski")).toBe("[Filtered]");
    expect(withoutTypedText("query.q", ["jan", "kowalski"])).toBe("[Filtered]");
  });

  it.each([
    [
      "https://koryta.pl/wypisz?u=czyj&t=zeton&k=callsToAction",
      "https://koryta.pl/wypisz?u=[Filtered]&t=[Filtered]&k=callsToAction",
    ],
    [
      "/newsletter/potwierdz?s=czyj&t=zeton",
      "/newsletter/potwierdz?s=[Filtered]&t=[Filtered]",
    ],
    [
      "POST /api/mail/unsubscribe?u=czyj&t=zeton",
      "POST /api/mail/unsubscribe?u=[Filtered]&t=[Filtered]",
    ],
    ["u=czyj&t=zeton", "u=[Filtered]&t=[Filtered]"],
  ])(
    "leaves the reader and the token of a mail's link out of %s",
    (text, left) => {
      expect(withoutTypedText("url", text)).toBe(left);
    },
  );

  it("leaves those out of a parameter sent by itself, and keeps the rest", () => {
    for (const key of ["query.u", "query.s", "query.t"])
      expect(withoutTypedText(key, "zeton")).toBe("[Filtered]");
    expect(withoutTypedText("query.k", "callsToAction")).toBe("callsToAction");
  });

  it.each([
    "/eksploruj/tabela?party=PO&sortBy=name",
    "text/html,application/json;q=0.9,*/*;q=0.8",
    "/api/search?q=",
  ])("leaves %s as it is", (text) => {
    expect(withoutTypedText("url", text)).toBe(text);
  });

  it("leaves an element's title out of its name", () => {
    const name = (text: string) => withoutTypedText("message", text);
    expect(
      name('div.row > span.msg[title="Proszę usunąć\n ["mnie"] z bazy"]'),
    ).toBe("div.row > span.msg");
    expect(
      name(
        'a[aria-label="Zgłoś"][title="Zgłoś błąd"] > img[title="a"][alt="b"]',
      ),
    ).toBe('a[aria-label="Zgłoś"] > img[alt="b"]');
    expect(name('[HTMLElement: span.msg[title="Proszę"]]')).toBe(
      "[HTMLElement: span.msg]",
    );
    // No closing: the SDK cut the first, a search took the second's along.
    expect(name(`span.msg[title="${"a".repeat(2000)}...`)).toBe("span.msg");
    expect(name('span.msg[title="Proszę: example.com/?q=jan"]')).toBe(
      "span.msg",
    );
  });

  it("leaves anything but a text as it is", () => {
    const value = { page: 2 };
    expect(withoutTypedText("data", value)).toBe(value);
    expect(withoutTypedText("size", 20)).toBe(20);
  });
});
