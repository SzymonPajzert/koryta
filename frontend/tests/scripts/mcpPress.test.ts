// @vitest-environment node
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { deflateSync } from "node:zlib";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  articlesSearch,
  beginnings,
  fold,
  personQuery,
  type ArticlesQuestion,
} from "../../scripts/mcp/press";

const ARTICLES = [
  {
    url: "wiadomosci.example/prezes",
    date: "2026-03-04",
    title: "Nowy prezes wodociągów",
    text: "Rada odwołała wczoraj prezesa. Zastąpi go Jan Wróbel, dotąd radny.",
  },
  {
    url: "https://kurier.example/rozmowa",
    date: "2025-11-30",
    title: "Rozmowa",
    text: "Rozmawiamy z Janem Marią Wróblem o cenach wody w gminie Żółwin.",
    copies: 3,
  },
  {
    url: "kurier.example/janina",
    date: "2026-05-01",
    title: "Jubileusz",
    text: "Janina Wróbel i Janusz Wróbel obchodzili złote gody w Żółwinie.",
  },
  {
    url: "kurier.example/lista",
    date: "",
    title: "Lista nagrodzonych",
    text: "Nagrody odebrali: Wróbel Jan, Agnieszka Kowalska, Kozioł Marek.",
  },
  {
    url: "wiadomosci.example/obok",
    date: "2026-06-01",
    title: "Kto był na sesji",
    text: "Był Jan Zmyślny, a Wróbel przyszedł po przerwie.",
  },
  {
    url: "wiadomosci.example/o-agnieszce",
    date: "2026-07-01",
    title: "Przetarg",
    text: "Mówiono o Agnieszce Nowak-Kowalskiej i o umowie z Markiem Koziołem.",
  },
  {
    url: "wiadomosci.example/zdjecie",
    date: "2026-08-01",
    title: "Budowa",
    text: "Mówi wójt Ewa Lis fot. Marek Zmyślny, Ewa Lis, Adam Zmyślny. Ewa B. Lis liczy na dotację z ministerstwa jeszcze w tym roku, a prace mają ruszyć wiosną.",
  },
  {
    url: "wiadomosci.example/inny",
    date: "2026-08-02",
    title: "Pogoda",
    text: "Ewa B. Lis liczy na dotację z ministerstwa jeszcze w tym roku, a prace mają ruszyć wiosną. Jutro deszcz.",
  },
  {
    url: "wiadomosci.example/przewodniczacy",
    date: "2026-08-03",
    title: "Sesja",
    text: `Przewodniczącym został Jan Zmyśl. ${"Radni mówili o drogach. ".repeat(40)}`,
  },
  // Shorter, so ranked before the one above, and about somebody else.
  ...Array.from({ length: 60 }, (_, n) => ({
    url: `kurier.example/mecz-${n}`,
    date: "2026-08-04",
    title: "Sport",
    text: `Gola strzelił Jan Zmyślny, ${n}.`,
  })),
];

let folder: string;
let file: string;

beforeAll(() => {
  folder = mkdtempSync(join(tmpdir(), "press-"));
  file = join(folder, "archive.db");
  const { DatabaseSync } = process.getBuiltinModule("node:sqlite");
  const db = new DatabaseSync(file);
  db.exec(
    "CREATE TABLE art(id INTEGER PRIMARY KEY, url TEXT, date TEXT, title TEXT, z BLOB, copies INT DEFAULT 1);" +
      "CREATE VIRTUAL TABLE fts USING fts5(title, body, content='', tokenize='unicode61 remove_diacritics 2')",
  );
  const plain = (text: string) => text.replace(/[łŁ]/g, "l");
  ARTICLES.forEach(({ url, date, title, text, copies = 1 }, index) => {
    db.prepare("INSERT INTO art VALUES (?, ?, ?, ?, ?, ?)").run(
      index + 1,
      url,
      date,
      title,
      deflateSync(Buffer.from(text)),
      copies,
    );
    db.prepare("INSERT INTO fts(rowid, title, body) VALUES (?, ?, ?)").run(
      index + 1,
      plain(title),
      plain(text),
    );
  });
  db.close();
});

afterAll(() => rmSync(folder, { recursive: true, force: true }));

const ask = (question: ArticlesQuestion) => articlesSearch(question, file);
const found = (question: ArticlesQuestion) =>
  [...ask(question).matchAll(/^\[(\d+)\]/gm)].map(([, id]) => Number(id));

describe("articles_search", () => {
  it("finds a person in any case, either way round, with a second name", () => {
    expect(found({ person: "Jan Wróbel" }).sort()).toEqual([1, 2, 4]);
    expect(found({ person: "Agnieszka Kowalska" }).sort()).toEqual([4, 6]);
    expect(found({ person: "Marek Kozioł" }).sort()).toEqual([4, 6]);
  });

  it("does not take Janina or Janusz for Jan, nor two people for one", () => {
    expect(found({ person: "Jan Wróbel" })).not.toContain(3);
    expect(found({ person: "Jan Wróbel" })).not.toContain(5);
  });

  it("does not join a name with the photographer's", () => {
    expect(found({ person: "Marek Lis" })).toEqual([]);
    expect(found({ person: "Adam Lis" })).toEqual([]);
    expect(found({ person: "Ewa Lis", newest: true })).toContain(7);
  });

  it("quotes a headline that stands on many pages once", () => {
    expect(found({ person: "Ewa Lis" })).toHaveLength(1);
  });

  it("asks for both halves of a double surname", () => {
    expect(found({ person: "Agnieszka Nowak-Kowalska" })).toEqual([6]);
  });

  it("takes a question in FTS5's own words, accents or not", () => {
    expect(found({ query: "wodociagow AND rad*" })).toEqual([1]);
    expect(found({ query: '"złote gody"' })).toEqual([3]);
  });

  it("narrows a person by words, days and site", () => {
    expect(found({ person: "Jan Wróbel", query: "żółwin*" })).toEqual([2]);
    expect(found({ person: "Jan Wróbel", since: "2026-01-01" })).toEqual([1]);
    // An article with no date is not one from before the day.
    expect(found({ person: "Jan Wróbel", until: "2025-12-31" })).toEqual([2]);
    expect(found({ person: "Jan Wróbel", until: "2026-03-04" })).toContain(1);
    expect(found({ person: "Jan Wróbel", site: "kurier" }).sort()).toEqual([
      2, 4,
    ]);
  });

  it("reads on where the first articles are about a longer name", () => {
    expect(found({ person: "Jan Zmyśl" })).toEqual([9]);
  });

  it("takes a paper's address however it is written", () => {
    const site = "https://www.Kurier.example/";
    expect(found({ person: "Jan Wróbel", site }).sort()).toEqual([2, 4]);
  });

  it("says how many articles it left out for want of a date", () => {
    expect(ask({ person: "Jan Wróbel", since: "2026-01-01" })).toContain(
      "1 more have no date",
    );
    expect(ask({ person: "Jan Wróbel" })).not.toContain("no date, so");
  });

  it.each(["4.03.2026", "2026", "wczoraj"])(
    "does not search by the day „%s”",
    (day) => {
      for (const days of [{ since: day }, { until: day }]) {
        expect(() => ask({ person: "Jan Wróbel", ...days })).toThrow(
          /Nothing was searched: write .* as YYYY-MM-DD/,
        );
      }
    },
  );

  it("gives the newest first when asked, and no more than asked", () => {
    expect(found({ person: "Jan Wróbel", newest: true })).toEqual([1, 2, 4]);
    expect(found({ person: "Jan Wróbel", newest: true, limit: 1 })).toEqual([
      1,
    ]);
  });

  it("quotes the place as it was written, with the date and the address", () => {
    const answer = ask({ person: "Jan Wróbel", newest: true });
    expect(answer).toContain(
      "[1] 2026-03-04 https://wiadomosci.example/prezes | Nowy prezes wodociągów",
    );
    expect(answer).toContain("Zastąpi go Jan Wróbel, dotąd radny.");
    expect(answer).toContain("(+2 copies elsewhere)");
    expect(answer).toContain("[4] no date https://kurier.example/lista");
  });

  it("gives one article whole by its number", () => {
    expect(ask({ id: 2 })).toContain(ARTICLES[1]!.text);
    expect(ask({ id: 99 })).toBe("No article 99.");
  });

  it("says that it searched nothing where there is no index", () => {
    expect(() =>
      articlesSearch({ person: "Jan Wróbel" }, join(folder, "none.db")),
    ).toThrow(/Nothing was searched/);
    expect(() => ask({})).toThrow(/Ask for a/);
  });

  it("says so where Node has no SQLite", () => {
    vi.spyOn(process, "getBuiltinModule").mockReturnValueOnce(
      undefined as never,
    );
    expect(() => ask({ person: "Jan Wróbel" })).toThrow(/Nothing was searched/);
  });
});

describe("the forms of a name", () => {
  it.each([
    ["Kowalska", ["kowalsk"]],
    ["Zawadzka", ["zawadzk"]],
    ["Monika", ["monik", "monic"]],
    ["Ewa", ["ew"]],
    ["Marek", ["marek", "mark"]],
    ["Paweł", ["pawel", "pawl"]],
    ["Kozioł", ["koziol", "kozl"]],
    ["Agnieszka", ["agnieszk", "agnieszc"]],
    ["Jadwiga", ["jadwig", "jadwidz"]],
    ["Małgorzata", ["malgorzat", "malgorzac"]],
    ["Robert", ["robert", "roberc"]],
    ["Jan", ["jan"]],
  ])("%s", (name, starts) => expect(beginnings(name)).toEqual(starts));

  it.each([
    ["Ewa Lis", ["NEAR(ewa lis*, 2)", "NEAR(ewie lis*, 2)"]],
    ["Bruno Lis", ["NEAR(bruno lis*, 2)", "NEAR(brunowi lis*, 2)"]],
    ["Jerzy Lis", ["NEAR(jerzy lis*, 2)", "NEAR(jerzego lis*, 2)"]],
    ["Wanda Lis", ["NEAR(wanda lis*, 2)", "NEAR(wandzie lis*, 2)"]],
    ["Olgierd Lis", ["NEAR(olgierd lis*, 2)", "NEAR(olgierdzie lis*, 2)"]],
  ])("asks for %s in the nominative and beyond", (name, forms) => {
    const asked = personQuery(name).split(" OR ");
    expect(asked).toEqual(expect.arrayContaining(forms));
  });

  it("asks for letters alone, whatever else a name has", () => {
    expect(personQuery("Anna-Maria O'Neill")).toMatch(
      /^NEAR\(anna neill\*, 2\)/,
    );
    expect(() => ask({ person: "Anna-Maria O'Neill" })).not.toThrow();
    expect(() => ask({ person: " - " })).toThrow(/No name in/);
  });

  it("writes a question FTS5 takes", () => {
    expect(personQuery("Jan Wróbel")).toMatch(
      /^NEAR\(jan wrobel\*, 2\) OR NEAR\(jan wrobl\*, 2\) OR NEAR\(jana /,
    );
  });

  it("keeps every letter in its place when it takes the accents off", () => {
    expect(fold("Zażółć gęślą JAŹŃ")).toBe("zazolc gesla jazn");
  });
});
