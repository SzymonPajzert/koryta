import { describe, it, expect } from "vitest";
import {
  checkEdge,
  checkPage,
  entryOf,
  movedCopy,
  newPerson,
  partiesLeft,
  planSchema,
  type PageStep,
} from "../../scripts/migrate/remove-namesake-jobs";

const link = (entry: string) => `https://rejestr.io/osoby/${entry}`;

function step(overrides: Partial<PageStep> = {}): PageStep {
  return {
    page: "page1",
    expect_link: link("11111111"),
    remove: [],
    move: [],
    new_pages: [],
    drop_parties: [],
    pin_parties: true,
    remove_mentions: [],
    remove_runs: [],
    set_elected: [],
    folds: [],
    unpublish: false,
    ...overrides,
  };
}

const person = (rejestrIo?: string) => ({
  type: "person",
  name: "Ambroży Zmyślony",
  ...(rejestrIo ? { rejestrIo } : {}),
});

describe("planSchema", () => {
  it("reads a page with nothing to move", () => {
    const plan = planSchema.parse({
      pages: [
        {
          page: "p",
          expect_link: null,
          remove: [
            { edge: "e", target: "c", entry: "33333333", reason: "Inna osoba" },
          ],
        },
      ],
    });
    expect(plan.pages[0]!.move).toEqual([]);
  });

  it("refuses a removal without its reason", () => {
    // The reason is the only record of why a job left the page; a blank one
    // would be a removal nobody can explain later.
    expect(() =>
      planSchema.parse({
        pages: [
          {
            page: "p",
            expect_link: null,
            remove: [{ edge: "e", target: "c", entry: "1", reason: "  " }],
          },
        ],
      }),
    ).toThrow();
  });
});

describe("planSchema's moves", () => {
  const job = {
    edge: "e",
    target: "c",
    entry: "44444444",
    reason: "Przeniesione",
  };

  it("takes a move to the entry's page", () => {
    expect(() =>
      planSchema.parse({
        pages: [{ page: "p", expect_link: null, move: [{ ...job, to: "p2" }] }],
      }),
    ).not.toThrow();
  });

  it("takes a move to a page it makes for the entry", () => {
    expect(() =>
      planSchema.parse({
        pages: [
          {
            page: "p",
            expect_link: null,
            move: [job],
            new_pages: [{ entry: "44444444", name: "Bogumiła Przykładna" }],
          },
        ],
      }),
    ).not.toThrow();
  });

  it("refuses a move with nowhere to go", () => {
    expect(() =>
      planSchema.parse({
        pages: [{ page: "p", expect_link: null, move: [job] }],
      }),
    ).toThrow();
  });
});

describe("planSchema's birth dates", () => {
  const page = { page: "p", expect_link: null };

  it("takes a date with the one the review saw", () => {
    expect(() =>
      planSchema.parse({
        pages: [
          {
            ...page,
            expect_birth_date: "1901-01-01",
            set_birth_date: "1902-02-02",
          },
        ],
      }),
    ).not.toThrow();
  });

  it("refuses a date without the one the review saw", () => {
    // Without it a second run could not tell a date typed in by hand since
    // from the namesake's it was written to replace.
    expect(() =>
      planSchema.parse({ pages: [{ ...page, set_birth_date: "1902-02-02" }] }),
    ).toThrow();
  });

  it("refuses a date not written the way pages store one", () => {
    expect(() =>
      planSchema.parse({
        pages: [
          { ...page, expect_birth_date: null, set_birth_date: "02.02.1902" },
        ],
      }),
    ).toThrow();
  });
});

describe("newPerson", () => {
  it("is the person a split makes: name, link and date, no parties", () => {
    // The night fills in the rest from the entry's own row once the export
    // shows a page linking it.
    expect(
      newPerson({
        entry: "44444444",
        name: "Bogumiła Przykładna",
        birthDate: "1905-05-05",
      }),
    ).toEqual({
      type: "person",
      name: "Bogumiła Przykładna",
      parties: [],
      rejestrIo: "https://rejestr.io/osoby/44444444",
      birthDate: "1905-05-05",
    });
  });

  it("leaves out a birth date it does not know", () => {
    expect(newPerson({ entry: "1", name: "X Y" })).not.toHaveProperty(
      "birthDate",
    );
  });
});

describe("entryOf", () => {
  it("compares links by their number, as the ingest does", () => {
    expect(entryOf(link("11111111"))).toBe("11111111");
    expect(entryOf("https://rejestr.io/osoby/11111111/ambrozy-zmyslony")).toBe(
      "11111111",
    );
  });

  it("says nothing for no link", () => {
    expect(entryOf(undefined)).toBeUndefined();
    expect(entryOf("")).toBeUndefined();
  });
});

describe("checkPage", () => {
  it("goes ahead on the page the review saw", () => {
    expect(checkPage(person(link("11111111")), step())).toEqual({
      ok: true,
      linkToWrite: undefined,
    });
  });

  it("writes the reviewed link", () => {
    expect(
      checkPage(person(link("11111111")), step({ set_link: link("22222222") })),
    ).toEqual({ ok: true, linkToWrite: link("22222222") });
  });

  it("does not write a link the page already carries", () => {
    // A second run, or the same fix made by hand in between.
    expect(
      checkPage(person(link("22222222")), step({ set_link: link("22222222") })),
    ).toEqual({ ok: true, linkToWrite: undefined });
  });

  it("gives a page with no link the one it was reviewed for", () => {
    expect(
      checkPage(
        person(),
        step({ expect_link: null, set_link: link("55555555") }),
      ),
    ).toEqual({ ok: true, linkToWrite: link("55555555") });
  });

  it("refuses a page whose link changed since the review", () => {
    // Somebody - a night, an admin - has decided whose page it is since, so
    // the list of whose jobs to take off is not about this page any more.
    const verdict = checkPage(person(link("1")), step());
    expect(verdict.ok).toBe(false);
  });

  it("refuses a page an unlinked review now finds linked", () => {
    expect(
      checkPage(person(link("33333333")), step({ expect_link: null })).ok,
    ).toBe(false);
  });

  it("refuses a page merged or removed since", () => {
    expect(
      checkPage({ ...person(link("11111111")), merged_into: "other" }, step())
        .ok,
    ).toBe(false);
    expect(
      checkPage({ ...person(link("11111111")), deleted: true }, step()).ok,
    ).toBe(false);
    expect(checkPage(undefined, step()).ok).toBe(false);
  });
});

describe("checkPage's birth dates", () => {
  // A night gave the page 11111111's date while it still linked 11111111;
  // the page is 22222222's, born 1902-02-02.
  const dated = (birthDate: string, rejestrIo = link("11111111")) => ({
    ...person(rejestrIo),
    birthDate,
  });
  const fix = step({
    set_link: link("22222222"),
    expect_birth_date: "1901-01-01",
    set_birth_date: "1902-02-02",
  });

  it("writes the entry's date with its link", () => {
    expect(checkPage(dated("1901-01-01"), fix)).toEqual({
      ok: true,
      linkToWrite: link("22222222"),
      birthDateToWrite: "1902-02-02",
    });
  });

  it("writes a date on a page whose link stays", () => {
    // The link is right, the date is the namesake's.
    expect(
      checkPage(
        dated("1903-03-03"),
        step({ expect_birth_date: "1903-03-03", set_birth_date: "1904-04-04" }),
      ),
    ).toEqual({
      ok: true,
      linkToWrite: undefined,
      birthDateToWrite: "1904-04-04",
    });
  });

  it("dates a page the review found undated", () => {
    expect(
      checkPage(
        person(link("11111111")),
        step({ expect_birth_date: null, set_birth_date: "1902-02-02" }),
      ),
    ).toEqual({
      ok: true,
      linkToWrite: undefined,
      birthDateToWrite: "1902-02-02",
    });
  });

  it("does not write a date the page already stores", () => {
    // A second run, or the date typed in by hand in between.
    expect(checkPage(dated("1902-02-02", link("22222222")), fix)).toEqual({
      ok: true,
      linkToWrite: undefined,
      birthDateToWrite: undefined,
    });
  });

  it("refuses a page whose date changed since the review", () => {
    // Somebody typed another date since: theirs to reconcile, not this list's.
    const verdict = checkPage(dated("1970-01-01"), fix);
    expect(verdict.ok).toBe(false);
  });

  it("leaves the date alone where the plan names none", () => {
    expect(checkPage(dated("1901-01-01"), step())).toEqual({
      ok: true,
      linkToWrite: undefined,
      birthDateToWrite: undefined,
    });
  });
});

describe("planSchema's press-list lines", () => {
  it("reads a page with none of them as leaving all of it alone", () => {
    const plan = planSchema.parse({
      pages: [{ page: "p", expect_link: null }],
    });
    expect(plan.pages[0]).toMatchObject({
      drop_parties: [],
      remove_mentions: [],
      unpublish: false,
    });
    expect(plan.pages[0]!.set_content).toBeUndefined();
  });

  it("takes a description with the one the review saw", () => {
    expect(() =>
      planSchema.parse({
        pages: [
          {
            page: "p",
            expect_link: null,
            expect_content: "informatyk w Zakładach Wzorcowych",
            set_content: "",
          },
        ],
      }),
    ).not.toThrow();
  });

  it("refuses a description without the one the review saw", () => {
    // Without it a run could not tell the copied line from a text somebody
    // wrote since, and would take that off instead.
    expect(() =>
      planSchema.parse({
        pages: [{ page: "p", expect_link: null, set_content: "" }],
      }),
    ).toThrow();
  });

  it("refuses a mention removal without its reason", () => {
    expect(() =>
      planSchema.parse({
        pages: [
          {
            page: "p",
            expect_link: null,
            remove_mentions: [{ edge: "e", target: "list", reason: " " }],
          },
        ],
      }),
    ).toThrow();
  });
});

describe("checkPage's descriptions and parties", () => {
  // The upload of 2026-03-26 gave the page the line and the party of a
  // namesake on a press list.
  const line =
    "informatyk w Zakładach Wzorcowych; członek zarządu koła PO, " +
    "kandydat PO w wyborach samorządowych";
  const listed = (content: string, parties: string[], pinned = false) => ({
    ...person(link("66666666")),
    content,
    parties,
    ...(pinned ? { partiesSource: "manual" } : {}),
  });
  const fix = step({
    expect_link: link("66666666"),
    expect_content: line,
    set_content: "",
    drop_parties: ["PO"],
  });

  it("takes the line and the list's party off, pinning what is left", () => {
    expect(checkPage(listed(line, ["PO", "PSL"]), fix)).toEqual({
      ok: true,
      linkToWrite: undefined,
      birthDateToWrite: undefined,
      contentToWrite: "",
      partiesToWrite: ["PSL"],
    });
  });

  it("writes nothing on a second run", () => {
    expect(checkPage(listed("", ["PSL"], true), fix)).toEqual({
      ok: true,
      linkToWrite: undefined,
      birthDateToWrite: undefined,
      contentToWrite: undefined,
      partiesToWrite: undefined,
    });
  });

  it("refuses a page whose description changed since the review", () => {
    // Somebody wrote this one: it is theirs, not the list's.
    expect(checkPage(listed("radny Zmyślonej", ["PO"]), fix).ok).toBe(false);
  });

  it("leaves the description alone where the plan names none", () => {
    const verdict = checkPage(
      listed(line, ["PO"]),
      step({ expect_link: link("66666666") }),
    );
    expect(verdict).toMatchObject({ ok: true, contentToWrite: undefined });
  });
});

describe("partiesLeft", () => {
  it("drops the plan's parties and keeps the order the ingest writes", () => {
    expect(partiesLeft({ parties: ["Inne", "PO", "PSL"] }, ["PO"])).toEqual([
      "PSL",
      "Inne",
    ]);
  });

  it("pins a list that has lost the party already", () => {
    // The night's union would otherwise bring it back from a namesake's
    // candidacy matched to this page.
    expect(partiesLeft({ parties: ["PSL"] }, ["PO"])).toEqual(["PSL"]);
  });

  it("has nothing to write once the party is off and the list pinned", () => {
    expect(
      partiesLeft({ parties: ["PSL"], partiesSource: "manual" }, ["PO"]),
    ).toBeUndefined();
  });

  it("has nothing to write where the plan drops none", () => {
    expect(partiesLeft({ parties: ["PO"] }, [])).toBeUndefined();
  });
});

describe("checkEdge", () => {
  const job = {
    type: "employed",
    source: "page1",
    target: "company1",
    name: "Rada Nadzorcza",
    start_date: "2001-01-01",
  };
  const upload = [{ update_automatic: true, update_user: "uploader" }];

  it("takes the mention of a list when asked for mentions", () => {
    const mention = { type: "mentions", source: "page1", target: "list1" };
    expect(checkEdge(mention, "page1", "list1", upload, "mentions")).toEqual({
      act: true,
    });
    expect(checkEdge(mention, "page1", "list1", upload).act).toBe(false);
    expect(checkEdge(job, "page1", "company1", upload, "mentions").act).toBe(
      false,
    );
  });

  it("takes a job an upload wrote", () => {
    expect(checkEdge(job, "page1", "company1", upload)).toEqual({ act: true });
  });

  it("counts a job already removed as done, not as a failure", () => {
    expect(
      checkEdge({ ...job, deleted: true }, "page1", "company1", upload),
    ).toMatchObject({ act: false, done: true });
  });

  it("leaves a job somebody wrote or edited by hand", () => {
    // A reviewer's own edit is a judgement this list cannot outrank.
    expect(
      checkEdge(job, "page1", "company1", [
        ...upload,
        { update_automatic: false, update_user: "reviewer" },
      ]),
    ).toMatchObject({ act: false, done: false });
  });

  it("does not count its own earlier writes as a person's", () => {
    expect(
      checkEdge(job, "page1", "company1", [
        ...upload,
        {
          update_automatic: false,
          update_user: "migration:remove-namesake-jobs",
        },
      ]),
    ).toEqual({ act: true });
  });

  it("leaves a job that moved to another page or company", () => {
    expect(checkEdge(job, "page2", "company1", upload).act).toBe(false);
    expect(checkEdge(job, "page1", "company2", upload).act).toBe(false);
  });

  it("only takes jobs", () => {
    expect(
      checkEdge({ ...job, type: "election" }, "page1", "company1", upload).act,
    ).toBe(false);
  });

  it("reports a relation that is gone", () => {
    expect(checkEdge(undefined, "page1", "company1", upload)).toMatchObject({
      act: false,
      done: false,
    });
  });
});

describe("movedCopy", () => {
  it("keeps what the job says and gives it the other page", () => {
    expect(
      movedCopy(
        {
          type: "employed",
          source: "page1",
          target: "company1",
          name: "Zarząd",
          start_date: "2002-02-02",
          end_date: "2003-03-03",
          published: true,
          revision_id: "r1",
          stats: { a: 1 },
        },
        "page2",
      ),
    ).toEqual({
      type: "employed",
      source: "page2",
      target: "company1",
      name: "Zarząd",
      start_date: "2002-02-02",
      end_date: "2003-03-03",
    });
  });
});
