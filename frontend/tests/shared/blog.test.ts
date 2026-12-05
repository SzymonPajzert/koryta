import { describe, it, expect } from "vitest";
import {
  blogEmbeds,
  blogPostInputSchema,
  blogPostMetaSchema,
  blogPostSourceUrl,
  blogSlugOfUrl,
  listedPosts,
  localizeFootnotes,
  mergeBlogSources,
  parseEmbedProps,
  readingMinutes,
  slugFromPath,
  validatePostBody,
  type MinimarkBody,
} from "../../shared/blog";

const body = (...value: MinimarkBody["value"]): MinimarkBody => ({
  type: "minimark",
  value,
});

describe("blogPostMetaSchema", () => {
  const meta = {
    title: "Ilu radnych zasiada w spółkach miejskich",
    description: "Policzyliśmy radnych, którzy pracują w spółkach gmin.",
    date: "2026-10-11",
    authors: ["Szymon Pajzert"],
  };

  it("accepts the four fields every post needs", () => {
    expect(blogPostMetaSchema.safeParse(meta).success).toBe(true);
  });

  it.each(["title", "description", "date", "authors"] as const)(
    "refuses a post without %s",
    (field) => {
      const { [field]: _dropped, ...rest } = meta;
      expect(blogPostMetaSchema.safeParse(rest).success).toBe(false);
    },
  );

  it("refuses a day the calendar does not have", () => {
    // The listing sorts on this string, so "2026-10-1" would sort before
    // "2026-10-09" and a misspelt month would never be caught by eye.
    for (const date of ["2026-10-1", "11.10.2026", "2026-02-31"]) {
      expect(blogPostMetaSchema.safeParse({ ...meta, date }).success).toBe(
        false,
      );
    }
  });

  it("wants an image as a path under public/", () => {
    expect(
      blogPostMetaSchema.safeParse({ ...meta, image: "/blog/a/okladka.png" })
        .success,
    ).toBe(true);
    expect(
      blogPostMetaSchema.safeParse({ ...meta, image: "okladka.png" }).success,
    ).toBe(false);
  });
});

describe("blogPostInputSchema", () => {
  const input = {
    title: "Wzór grupy",
    slug: "wzor-grupy",
    description: "Osoby i ich powiązania.",
    date: "2026-12-05",
    authors: ["Zespół Koryta.pl"],
  };
  /** What a parse refused, in its messages, or null. */
  const refusal = (fields: Record<string, unknown>) => {
    const result = blogPostInputSchema.safeParse({ ...input, ...fields });
    return result.success ? null : result.error.issues.map((i) => i.message);
  };

  it("takes what the editor sends", () => {
    expect(blogPostInputSchema.parse(input)).toEqual(input);
    expect(refusal({ tags: ["sejm"], image: "/social-card.png" })).toBeNull();
  });

  it("refuses a misspelt key, where the front matter drops it", () => {
    // `drafts: true` in a file passes and the post goes live.
    expect(
      blogPostInputSchema.safeParse({ ...input, drafts: true }).success,
    ).toBe(false);
    expect(
      blogPostInputSchema.safeParse({ ...input, draft: true }).success,
    ).toBe(false);
  });

  it("wants an address of small letters, digits and single hyphens", () => {
    for (const slug of ["Wzor", "wzór", "a--b", "-a", "a_b", "a b", ""]) {
      expect(refusal({ slug })).toEqual([
        "małe litery bez polskich znaków, cyfry i myślniki",
      ]);
    }
    expect(refusal({ slug: "a".repeat(81) })).toEqual(["najwyżej 80 znaków"]);
    expect(refusal({ slug: "2026-wzor-3" })).toBeNull();
  });

  it("wants a calendar day and a picture under public/", () => {
    expect(refusal({ date: "2026-02-31" })).toEqual([
      "data w formacie RRRR-MM-DD",
    ]);
    expect(refusal({ image: "okladka.png" })).toHaveLength(1);
  });

  it("says in Polish what is missing or too long", () => {
    expect(refusal({ title: "  " })).toEqual(["Wpisz tytuł"]);
    expect(refusal({ description: "" })).toEqual(["Wpisz opis"]);
    expect(refusal({ authors: [] })).toEqual(["Dodaj autora"]);
    expect(refusal({ title: "x".repeat(201) })).toEqual([
      "najwyżej 200 znaków",
    ]);
    expect(refusal({ description: "x".repeat(401) })).toEqual([
      "najwyżej 400 znaków",
    ]);
    expect(refusal({ authors: Array(11).fill("A") })).toEqual([
      "najwyżej 10 autorów",
    ]);
    expect(refusal({ tags: Array(11).fill("t") })).toEqual([
      "najwyżej 10 tagów",
    ]);
  });

  it("trims what it keeps", () => {
    expect(
      blogPostInputSchema.parse({
        ...input,
        title: " Wzór ",
        authors: [" A "],
      }),
    ).toMatchObject({ title: "Wzór", authors: ["A"] });
  });
});

describe("blogSlugOfUrl", () => {
  it.each([
    "https://koryta.pl/blog/wzor-grupy",
    "http://koryta.pl/blog/wzor-grupy",
    "koryta.pl/blog/wzor-grupy",
    "https://www.koryta.pl/blog/wzor-grupy",
    "https://autopush.koryta.pl/blog/wzor-grupy",
    "https://koryta.pl/blog/wzor-grupy/",
    "https://koryta.pl/blog/wzor-grupy?utm_source=x",
    "https://koryta.pl/blog/wzor-grupy#przypisy",
  ])("reads the slug out of %s", (url) => {
    expect(blogSlugOfUrl(url)).toBe("wzor-grupy");
  });

  it.each([
    "https://example.pl/blog/wzor-grupy",
    "https://notkoryta.pl/blog/wzor-grupy",
    "https://koryta.pl.example.pl/blog/wzor-grupy",
    "https://koryta.pl/blog/",
    "https://koryta.pl/blog",
    "https://koryta.pl/blog/wzor/dalej",
    "https://koryta.pl/osoba/jan-kowalski-1",
    "nie ma tu adresu",
  ])("finds no post in %s", (url) => {
    expect(blogSlugOfUrl(url)).toBeNull();
  });

  it("is the reverse of the address a post node stores", () => {
    expect(blogPostSourceUrl("wzor-grupy")).toBe(
      "https://koryta.pl/blog/wzor-grupy",
    );
    expect(blogSlugOfUrl(blogPostSourceUrl("wzor-grupy"))).toBe("wzor-grupy");
  });
});

describe("listedPosts", () => {
  const post = (title: string, date: string, draft = false) => ({
    title,
    date,
    draft,
  });

  it("puts the newest first, and orders a shared day by title", () => {
    const listed = listedPosts(
      [
        post("Starszy", "2026-09-01"),
        post("Nowszy b", "2026-10-11"),
        post("Nowszy a", "2026-10-11"),
      ],
      { includeDrafts: false },
    );
    expect(listed.map((p) => p.title)).toEqual([
      "Nowszy a",
      "Nowszy b",
      "Starszy",
    ]);
  });

  it("leaves drafts out unless asked for them", () => {
    const posts = [
      post("Gotowy", "2026-10-01"),
      post("Szkic", "2026-10-02", true),
    ];
    expect(
      listedPosts(posts, { includeDrafts: false }).map((p) => p.title),
    ).toEqual(["Gotowy"]);
    expect(
      listedPosts(posts, { includeDrafts: true }).map((p) => p.title),
    ).toEqual(["Szkic", "Gotowy"]);
  });
});

describe("mergeBlogSources", () => {
  it("puts the post nodes after the files, and a file keeps its slug", () => {
    const { posts, shadowed } = mergeBlogSources(
      [
        { slug: "plik", from: "file" },
        { slug: "wspolny", from: "file" },
      ],
      [
        { slug: "wspolny", from: "node" },
        { slug: "z-bazy", from: "node" },
      ],
    );

    expect(posts).toEqual([
      { slug: "plik", from: "file" },
      { slug: "wspolny", from: "file" },
      { slug: "z-bazy", from: "node" },
    ]);
    expect(shadowed).toEqual(["wspolny"]);
  });

  it("names no clash where there is none", () => {
    expect(
      mergeBlogSources([{ slug: "plik" }], [{ slug: "z-bazy" }]).shadowed,
    ).toEqual([]);
  });
});

describe("slugFromPath", () => {
  it("is the last segment of the post's path", () => {
    expect(slugFromPath("/blog/radni-w-spolkach")).toBe("radni-w-spolkach");
  });
});

describe("readingMinutes", () => {
  it("counts the words of the text, not of the embeds' data", () => {
    const words = (n: number) =>
      Array.from({ length: n }, () => "słowo").join(" ");
    const long = body(
      ["p", {}, words(390)],
      // A chart's props are text in the tree, and four hundred numbers in a
      // series are not four hundred words anybody reads.
      ["chart", { ":series": JSON.stringify([{ name: "a", data: [1, 2] }]) }],
      ["p", {}, words(10)],
    );
    expect(readingMinutes(long)).toBe(2);
  });

  it("never says zero", () => {
    expect(readingMinutes(body(["p", {}, "Krótko."]))).toBe(1);
  });

  it("says nothing for a post holding a group, which is browsed", () => {
    expect(
      readingMinutes(body(["p", {}, "Wstęp."], ["group", { label: "za" }])),
    ).toBeNull();
    expect(
      readingMinutes(body(["callout", {}, ["group", {}], ["p", {}, "x"]])),
    ).toBeNull();
  });
});

describe("localizeFootnotes", () => {
  // What remark-rehype writes under a post with a footnote, verbatim: an
  // English heading hidden behind a class the site does not define, and an
  // English label on every link back.
  const footnotes = body(
    ["p", {}, "Tekst", ["sup", {}, ["a", { href: "#user-content-fn-1" }, "1"]]],
    [
      "section",
      { className: ["footnotes"], dataFootnotes: "" },
      ["h2", { className: ["sr-only"], id: "footnote-label" }, "Footnotes"],
      [
        "ol",
        {},
        [
          "li",
          { id: "user-content-fn-1" },
          "Źródło. ",
          [
            "a",
            {
              href: "#user-content-fnref-1",
              ariaLabel: "Back to reference 1",
              className: ["data-footnote-backref"],
              dataFootnoteBackref: "",
            },
            "↩",
          ],
        ],
      ],
    ],
  );

  it("titles the list in Polish, where a reader can see it", () => {
    const section = localizeFootnotes(footnotes).value[1] as unknown[];
    expect(section[2]).toEqual(["h2", { id: "footnote-label" }, "Przypisy"]);
  });

  it("labels the way back in Polish", () => {
    const section = localizeFootnotes(footnotes).value[1] as unknown[];
    const backref = ((section[3] as unknown[])[2] as unknown[])[3] as [
      string,
      Record<string, unknown>,
    ];
    expect(backref[1].ariaLabel).toBe("Wróć do odwołania 1");
  });

  it("leaves the input alone", () => {
    const before = JSON.stringify(footnotes);
    localizeFootnotes(footnotes);
    expect(JSON.stringify(footnotes)).toBe(before);
  });
});

describe("parseEmbedProps", () => {
  it("decodes the JSON MDC writes for a YAML block", () => {
    const result = parseEmbedProps("stats", {
      ":items": JSON.stringify([{ label: "Osoby", value: 5086 }]),
    });
    expect(result).toEqual({
      success: true,
      data: { items: [{ label: "Osoby", value: 5086 }] },
    });
  });

  it("reads a bare attribute and a written-out false as flags", () => {
    // `::chart{horizontal}` arrives as ":horizontal": "true", and
    // `stacked=false` as the *string* "false" - which Vue would hand a boolean
    // prop as truthy.
    const result = parseEmbedProps("chart", {
      title: "Wykres",
      ":horizontal": "true",
      stacked: "false",
      ":categories": '["A","B"]',
      ":series": '[{"name":"X","data":[1,2]}]',
    });
    expect(result.success && result.data).toMatchObject({
      horizontal: true,
      stacked: false,
    });
  });

  it("takes years for categories, which YAML reads as numbers", () => {
    const result = parseEmbedProps("chart", {
      title: "Wykres",
      ":categories": "[2023, 2024]",
      ":series": '[{"name":"X","data":[1,2]}]',
    });
    expect(result.success && result.data).toMatchObject({
      categories: ["2023", "2024"],
    });
  });

  it("refuses a series whose length is not the number of categories", () => {
    const result = parseEmbedProps("chart", {
      title: "Wykres",
      ":categories": '["A","B","C"]',
      ":series": '[{"name":"X","data":[1,2]}]',
    });
    expect(result.success).toBe(false);
    expect(!result.success && result.errors.join("\n")).toMatch(/X/);
  });

  it("refuses a ninth series - the palette has eight slots", () => {
    const series = Array.from({ length: 9 }, (_, i) => ({
      name: `S${i}`,
      data: [1],
    }));
    const result = parseEmbedProps("chart", {
      title: "Wykres",
      ":categories": '["A"]',
      ":series": JSON.stringify(series),
    });
    expect(result.success).toBe(false);
  });

  it("refuses a key the embed does not take, at any depth", () => {
    // A typo, or a `unit` indented one level too far into a series item.
    const result = parseEmbedProps("chart", {
      title: "Wykres",
      ":categories": '["A"]',
      ":series": '[{"name":"X","data":[1],"unit":"osób"}]',
    });
    expect(result.success).toBe(false);
    expect(!result.success && result.errors.join("\n")).toMatch(/unit/);
  });

  it("refuses a number written as text", () => {
    const result = parseEmbedProps("stats", {
      ":items": JSON.stringify([{ label: "Osoby", value: "5 086" }]),
    });
    expect(result.success).toBe(false);
  });

  it("takes a group with nothing, or with its texts", () => {
    expect(parseEmbedProps("group", {})).toEqual({ success: true, data: {} });
    expect(
      parseEmbedProps("group", {
        title: "Posłowie",
        label: "za",
        source: "Sejm RP",
      }),
    ).toEqual({
      success: true,
      data: { title: "Posłowie", label: "za", source: "Sejm RP" },
    });
  });

  it("reads a group's label written in YAML as a year", () => {
    expect(parseEmbedProps("group", { ":label": "2023" })).toEqual({
      success: true,
      data: { label: "2023" },
    });
  });

  it("refuses a group asked for more than it takes", () => {
    // A group is the post's own members: nothing picks or limits them here,
    // and `{.szeroki}` arrives as a className.
    for (const props of [{ limit: "10" }, { className: "szeroki" }]) {
      expect(parseEmbedProps("group", props).success).toBe(false);
    }
  });
});

describe("validatePostBody", () => {
  it("passes markdown and the embeds it knows", () => {
    expect(
      validatePostBody(
        body(
          ["h2", { id: "a" }, "Śródtytuł"],
          ["p", {}, "Tekst o ", ["entity", { id: "1" }, "Janie"], "."],
          ["stats", { ":items": '[{"label":"Osoby","value":3}]' }],
          ["callout", { title: "Metodologia" }, ["p", {}, "Jak liczyliśmy."]],
        ),
      ),
    ).toEqual([]);
  });

  it("names an embed it does not know", () => {
    const problems = validatePostBody(body(["wykres", {}]));
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatch(/wykres/);
  });

  it("refuses raw html that would run or restyle the page", () => {
    // MDC passes `<style>` and `<iframe>` written in markdown through to the
    // page; its renderer escapes only `<script>` and `<base>`. A post in the
    // repository is reviewed, but the same check is what will stand between
    // an author without push access and the page.
    for (const tag of ["script", "style", "iframe"]) {
      expect(validatePostBody(body([tag, {}, "x"]))).toHaveLength(1);
    }
  });

  it("refuses a first-level heading, which the title already is", () => {
    expect(validatePostBody(body(["h1", { id: "a" }, "Tytuł"]))).toEqual([
      expect.stringMatching(/##/),
    ]);
  });

  it("reports an embed's bad props with where they are", () => {
    const problems = validatePostBody(
      body(["stats", { ":items": '[{"label":"Osoby"}]' }]),
    );
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatch(/stats/);
    expect(problems[0]).toMatch(/items\.0\.value/);
  });

  it("refuses a block embed written inside a paragraph", () => {
    // `Tekst :chart i dalej.` - the browser would close the paragraph before
    // the figure, and the page would fail to hydrate.
    expect(
      validatePostBody(body(["p", {}, "Tekst ", ["callout", {}], " i dalej."])),
    ).toEqual([
      "„callout” stoi w akapicie. Napisz go w osobnej linii, od „::callout”.",
    ]);
  });

  it("refuses a group written inside a paragraph", () => {
    expect(
      validatePostBody(body(["p", {}, "Oto lista: ", ["group", {}]])),
    ).toEqual([
      "„group” stoi w akapicie. Napisz go w osobnej linii, od „::group”.",
    ]);
    expect(validatePostBody(body(["group", {}]))).toEqual([]);
  });

  it("finds a block embed at any depth of a paragraph", () => {
    const problems = validatePostBody(
      body(["p", {}, "Tekst ", ["strong", {}, ["callout", {}]]]),
    );
    expect(problems).toEqual([expect.stringMatching(/w akapicie/)]);
  });

  it("takes a block embed on its own line, in a callout or a list", () => {
    expect(
      validatePostBody(
        body(
          ["callout", {}, ["callout", {}, ["p", {}, "x"]]],
          ["ul", {}, ["li", {}, ["callout", {}, ["p", {}, "y"]]]],
        ),
      ),
    ).toEqual([]);
  });

  it("knows every embed it validates", () => {
    expect(Object.keys(blogEmbeds).sort()).toEqual([
      "callout",
      "chart",
      "composition",
      "entity",
      "group",
      "stats",
    ]);
  });
});
