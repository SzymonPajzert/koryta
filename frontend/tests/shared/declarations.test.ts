import { describe, it, expect } from "vitest";
import {
  agreedName,
  cropPriority,
  machineSettles,
  birthDoubt,
  birthReference,
  doubtedSettlement,
  declarationIngestSchema,
  extractId,
  isPng,
  nameFitsPage,
  parseTypedDate,
  pngSize,
  READ_PRIORITY,
  readingReached,
  settleReading,
  type ReaderAnswer,
} from "../../shared/declarations";

const TODAY = new Date("2026-10-29T12:00:00Z");

/** Readers' answers from a compact list: a date or year, "?" for unreadable,
 * "-" for an empty field, "skip" for a skip. */
function answers(...values: string[]): ReaderAnswer[] {
  return values.map((value, i) => {
    const uid = `reader-${i}`;
    if (value === "?") return { uid, verdict: "unreadable" };
    if (value === "-") return { uid, verdict: "empty" };
    if (value === "skip") return { uid, verdict: "skip" };
    return { uid, verdict: "date", value };
  });
}

describe("parseTypedDate", () => {
  it.each([
    ["15.07.1979", "1979-07-15"],
    ["15 07 1979", "1979-07-15"],
    ["15-07-1979", "1979-07-15"],
    ["15/07/1979", "1979-07-15"],
    ["5.7.1979", "1979-07-05"],
    ["1979-07-15", "1979-07-15"],
    ["15 lipca 1979", "1979-07-15"],
    ["15 Lipiec 1979", "1979-07-15"],
    ["15 VII 1979", "1979-07-15"],
    ["15.vii.1979", "1979-07-15"],
    ["3 IX 1971", "1971-09-03"],
    ["1 października 1960", "1960-10-01"],
    ["1 pazdziernika 1960", "1960-10-01"],
    ["29 lutego 1980", "1980-02-29"],
    ["15071979", "1979-07-15"],
  ])("reads %s as a day", (typed, value) => {
    expect(parseTypedDate(typed, TODAY)).toEqual({ kind: "date", value });
  });

  it("reads a year typed alone as a year", () => {
    expect(parseTypedDate(" 1979 ", TODAY)).toEqual({
      kind: "year",
      value: "1979",
    });
  });

  it.each([
    ["", "empty"],
    ["15.07.79", "format"],
    ["31.02.1979", "format"],
    ["15.13.1979", "format"],
    ["lipiec", "format"],
    ["29 lutego 1981", "format"],
    ["15.07.1879", "range"],
    ["15.07.2027", "range"],
    ["30.10.2026", "range"],
  ])("refuses %j (%s)", (typed, reason) => {
    expect(parseTypedDate(typed, TODAY)).toEqual({ kind: "invalid", reason });
  });
});

describe("settleReading", () => {
  it("waits for a second reader", () => {
    expect(settleReading(answers("1979-07-15"))).toEqual({ status: "open" });
  });

  it("settles two readers who typed the same day", () => {
    expect(settleReading(answers("1979-07-15", "1979-07-15"))).toEqual({
      status: "agreed",
      value: "1979-07-15",
      kind: "date",
      readers: 2,
    });
  });

  it("waits on a 2-1 and settles a 3-1", () => {
    const twoOne = answers("1979-07-15", "1979-07-16", "1979-07-15");
    expect(settleReading(twoOne)).toEqual({ status: "open" });
    const threeOne: ReaderAnswer[] = [
      ...twoOne,
      { uid: "fourth", verdict: "date", value: "1979-07-15" },
    ];
    expect(settleReading(threeOne)).toMatchObject({
      status: "agreed",
      value: "1979-07-15",
      readers: 3,
    });
  });

  it("counts a year typed alone towards the days in it, not against them", () => {
    expect(settleReading(answers("1979-07-15", "1979"))).toEqual({
      status: "agreed",
      value: "1979-07-15",
      kind: "date",
      readers: 2,
    });
  });

  it("settles a year when only the year is on the form", () => {
    expect(settleReading(answers("1979", "1979"))).toMatchObject({
      status: "agreed",
      value: "1979",
      kind: "year",
    });
  });

  it("counts a reader once, by their last answer", () => {
    const sameReader: ReaderAnswer[] = [
      { uid: "a", verdict: "date", value: "1979-07-15" },
      { uid: "a", verdict: "date", value: "1979-07-15" },
    ];
    expect(settleReading(sameReader)).toEqual({ status: "open" });
  });

  it("never counts a robot as a reader", () => {
    const robots: ReaderAnswer[] = [
      { uid: "pipeline-declarations", verdict: "date", value: "1979-07-15" },
      { uid: "migration:test", verdict: "date", value: "1979-07-15" },
      { uid: "a", verdict: "date", value: "1979-07-15" },
    ];
    expect(settleReading(robots)).toEqual({ status: "open" });
  });

  it("ignores skips", () => {
    expect(settleReading(answers("skip", "skip", "1979-07-15"))).toEqual({
      status: "open",
    });
  });

  it("does not let readers who could not read it outvote a date", () => {
    expect(
      settleReading(answers("?", "1979-07-15", "1979-07-15")),
    ).toMatchObject({
      status: "agreed",
      value: "1979-07-15",
    });
  });

  it("settles as unreadable once three readers say so", () => {
    expect(settleReading(answers("?", "-"))).toEqual({ status: "open" });
    expect(settleReading(answers("?", "-", "?"))).toEqual({
      status: "unreadable",
      readers: 3,
    });
  });

  // The form offers „Pomiń” alone, and three skips settle a crop as
  // unreadable.
  it("settles as unreadable once three readers who vote skip it", () => {
    expect(settleReading(answers("skip", "skip"))).toEqual({ status: "open" });
    expect(settleReading(answers("skip", "?", "skip"))).toEqual({
      status: "unreadable",
      readers: 3,
    });
    // A skip contradicts no date: two readers who agree still settle it.
    expect(
      settleReading(answers("1979-07-15", "skip", "1979-07-15")),
    ).toMatchObject({ status: "agreed", value: "1979-07-15" });
    // Nor do a stranger's skips count.
    const strangers = [0, 1, 2].map((i): ReaderAnswer => ({
      uid: `anon:${i}`,
      verdict: "skip",
      votes: false,
    }));
    expect(settleReading(strangers)).toEqual({ status: "open" });
  });

  it("hears only the answers that vote", () => {
    const strangers: ReaderAnswer[] = [
      { uid: "anon:1", verdict: "date", value: "1979-07-15", votes: false },
      { uid: "anon:2", verdict: "date", value: "1979-07-15", votes: false },
    ];
    expect(settleReading(strangers)).toEqual({ status: "open" });
    const oneVoter: ReaderAnswer[] = [
      ...strangers,
      { uid: "a", verdict: "date", value: "1979-07-15" },
    ];
    expect(settleReading(oneVoter)).toEqual({ status: "open" });
    // An answer that says nothing about its vote, as the one above, votes.
    expect(
      settleReading([
        ...oneVoter,
        { uid: "b", verdict: "date", value: "1979-07-15", votes: true },
      ]),
    ).toEqual({
      status: "agreed",
      value: "1979-07-15",
      kind: "date",
      readers: 2,
    });
  });

  it("lets answers without a vote neither outvote a date nor close a crop", () => {
    const against = ["1979-07-16", "1979-07-17", "1980"].map(
      (value, i): ReaderAnswer => ({
        uid: `anon:${i}`,
        verdict: "date",
        value,
        votes: false,
      }),
    );
    expect(
      settleReading([...against, ...answers("1979-07-15", "1979-07-15")]),
    ).toMatchObject({ status: "agreed", value: "1979-07-15" });

    const unreadable = [0, 1, 2].map((i): ReaderAnswer => ({
      uid: `anon:${i}`,
      verdict: "unreadable",
      votes: false,
    }));
    expect(settleReading(unreadable)).toEqual({ status: "open" });

    const many = [0, 1, 2, 3, 4, 5].map((i): ReaderAnswer => ({
      uid: `anon:${i}`,
      verdict: "date",
      value: `1979-07-1${i}`,
      votes: false,
    }));
    expect(settleReading(many)).toEqual({ status: "open" });
  });

  it("hands six answers nobody agrees on to an admin", () => {
    expect(
      settleReading(
        answers(
          "1979-07-15",
          "1979-07-16",
          "1978-07-15",
          "1979-07-17",
          "?",
          "1979-01-15",
        ),
      ),
    ).toEqual({ status: "disputed" });
  });
});

describe("birthDoubt", () => {
  const FILED = "2024-02-29";
  it.each([
    ["2006-03-01", "too_young", 17], // 17 years and 364 days
    ["2006-02-28", null, 18],
    ["1924-02-29", null, 100],
    ["1923-02-28", "too_old", 101],
    ["2024-02-23", "filing_date", 0], // Sokółka, 2026-11-28
    ["2023-03-01", "filing_date", 0],
    ["2010", "too_young", 14],
    ["2006", null, 0],
    ["1922", "too_old", 101],
    ["1923", null, 0],
  ] as const)("%s as of the filing day: %s", (value, reason, age) => {
    expect(birthDoubt(value, FILED)).toEqual(reason ? { reason, age } : null);
  });

  it("has nothing to hold a date against without a reference", () => {
    expect(birthDoubt("2024-02-23", null)).toBeNull();
    expect(birthDoubt("2024-02-23", "2024")).toBeNull();
  });

  it("holds a crop against its filing day, else its first election day", () => {
    expect(birthReference({ filedOn: "2024-02-29", units: [] })).toBe(
      "2024-02-29",
    );
    expect(
      birthReference({
        units: [
          { year: 2024, office: "Rada powiatu" },
          { year: 2018, office: "Rada powiatu" },
        ],
      }),
    ).toBe("2018-10-21");
    expect(birthReference({ units: [{ office: "Rada gminy" }] })).toBeNull();
  });

  it("puts an agreed date that cannot be a birth date in dispute", () => {
    const agreed = {
      status: "agreed",
      value: "2024-02-23",
      kind: "date",
      readers: 2,
    } as const;
    expect(doubtedSettlement(agreed, "2024-02-29")).toEqual({
      settlement: { status: "disputed" },
      doubt: { reason: "filing_date", age: 0, value: "2024-02-23" },
    });
    expect(doubtedSettlement(agreed, null)).toEqual({
      settlement: agreed,
      doubt: null,
    });
    expect(
      doubtedSettlement({ status: "open" }, "2024-02-29").settlement,
    ).toEqual({ status: "open" });
  });

  it("keeps the job's doubtful date from settling", () => {
    const high = { birthDate: "2024-02-23", confidence: "high" } as const;
    expect(machineSettles(high)).toBe("2024-02-23");
    expect(machineSettles(high, [], "2024-02-29")).toBeNull();
    expect(machineSettles({ ...high, doubt: "filing_date" })).toBeNull();
  });
});

describe("machineSettles", () => {
  it("settles a high-confidence full date and nothing else", () => {
    expect(
      machineSettles({ birthDate: "1979-07-15", confidence: "high" }),
    ).toBe("1979-07-15");
    expect(
      machineSettles({ birthDate: "1979", confidence: "high" }),
    ).toBeNull();
    expect(
      machineSettles({ birthDate: "1979-07-15", confidence: "medium" }),
    ).toBeNull();
    expect(machineSettles(undefined)).toBeNull();
  });

  const ocr = {
    birthDate: "1979-07-15",
    confidence: "medium",
    method: "ocr",
    inPkwWindow: "yes",
  } as const;

  it("settles a clean OCR date that is already a page's birth date", () => {
    expect(machineSettles(ocr, ["1979-07-15"])).toBe("1979-07-15");
    expect(machineSettles(ocr, [undefined, " 1979-07-15 "])).toBe("1979-07-15");
  });

  it("leaves an OCR date no page has to readers", () => {
    expect(machineSettles(ocr)).toBeNull();
    expect(machineSettles(ocr, ["1979-07-16"])).toBeNull();
    expect(machineSettles(ocr, [undefined, null, ""])).toBeNull();
  });

  it("settles by the page's date only a clean OCR read inside the PKW window", () => {
    const pages = ["1979-07-15"];
    expect(machineSettles({ ...ocr, inPkwWindow: "no" }, pages)).toBeNull();
    expect(machineSettles({ ...ocr, confidence: "low" }, pages)).toBeNull();
    expect(machineSettles({ ...ocr, method: "handwriting" }, pages)).toBeNull();
    // A typed date outside the window comes as "medium" too.
    expect(
      machineSettles(
        { ...ocr, method: "text_layer", inPkwWindow: "no" },
        pages,
      ),
    ).toBeNull();
    expect(machineSettles({ ...ocr, birthDate: "1979" }, ["1979"])).toBeNull();
  });
});

describe("cropPriority", () => {
  const page = (fields = {}) => ({
    tier: 0 as const,
    read: false,
    birthDate: "1979-07-15",
    ...fields,
  });

  it("takes the lowest of the crop's pages", () => {
    expect(cropPriority([page({ tier: 2 }), page({ tier: 0 })], null)).toBe(0);
    expect(cropPriority([], null)).toBe(3);
  });

  it("puts a page a reading has reached last", () => {
    expect(cropPriority([page({ read: true })], null)).toBe(READ_PRIORITY);
    // Another of the crop's people still waits for one.
    expect(cropPriority([page({ read: true }), page({ tier: 2 })], null)).toBe(
      2,
    );
  });

  it("puts a crop half a tier back where the job read a full date the page contradicts", () => {
    expect(cropPriority([page()], "1981-02-03")).toBe(0.5);
    expect(cropPriority([page()], "1979-07-15")).toBe(0);
    expect(
      cropPriority([page({ birthDate: " 1979-07-15 " })], "1979-07-15"),
    ).toBe(0);
    // No date on the page, a year alone, nothing read.
    expect(
      cropPriority([page({ tier: 1, birthDate: undefined })], "1981-02-03"),
    ).toBe(1);
    expect(cropPriority([page()], "1981")).toBe(0);
    expect(cropPriority([page()], undefined)).toBe(0);
    // Read is read, whatever the job saw.
    expect(cropPriority([page({ read: true })], "1981-02-03")).toBe(
      READ_PRIORITY,
    );
  });
});

describe("readingReached", () => {
  const settled = (fields = {}) => ({
    status: "agreed",
    agreed: { value: "1979-07-15", kind: "date" },
    pageOutcomes: { kowalska: "queued" },
    ...fields,
  });

  it("is a full date settled and compared with the page, whatever it found", () => {
    expect(readingReached([settled()], "kowalska")).toBe(true);
    for (const outcome of ["different", "no_date", "held", "confirmed"]) {
      expect(
        readingReached(
          [settled({ pageOutcomes: { kowalska: outcome } })],
          "kowalska",
        ),
      ).toBe(true);
    }
  });

  it("is never a year alone, a crop still read or taken back, nor another page's", () => {
    expect(
      readingReached(
        [settled({ agreed: { value: "1979", kind: "year" } })],
        "kowalska",
      ),
    ).toBe(false);
    for (const status of ["open", "disputed", "unreadable", "withdrawn"]) {
      expect(readingReached([settled({ status })], "kowalska")).toBe(false);
    }
    expect(readingReached([settled({ pageOutcomes: null })], "kowalska")).toBe(
      false,
    );
    expect(readingReached([settled()], "nowak")).toBe(false);
    expect(readingReached([], "kowalska")).toBe(false);
  });
});

describe("agreedName", () => {
  it("agrees on a name two readers spelled alike once folded", () => {
    const named: ReaderAnswer[] = [
      { uid: "a", verdict: "date", value: "1966-05-21", name: "Ewa Przykład" },
      { uid: "b", verdict: "date", value: "1966-05-21", name: "ewa przyklad" },
      { uid: "c", verdict: "date", value: "1966-05-21", name: "Ewa Przyklat" },
    ];
    expect(agreedName(named)).toBe("Ewa Przykład");
  });

  it("has no name with one reader", () => {
    expect(
      agreedName([
        { uid: "a", verdict: "date", value: "1979", name: "Jan Nowak" },
      ]),
    ).toBeNull();
  });

  it("takes no name from an answer without a vote", () => {
    expect(
      agreedName([
        { uid: "a", verdict: "date", value: "1979", name: "Jan Nowak" },
        {
          uid: "anon:1",
          verdict: "date",
          value: "1979",
          name: "Jan Nowak",
          votes: false,
        },
      ]),
    ).toBeNull();
  });
});

describe("nameFitsPage", () => {
  it("takes a maiden name and middle names on the form", () => {
    expect(nameFitsPage("Ewa Anna Przykład Szkicowa", "Ewa Przykład")).toBe(
      true,
    );
  });

  it("takes a double surname split on the page", () => {
    expect(nameFitsPage("Anna Nowak-Kowalska", "Anna Nowak-Kowalska")).toBe(
      true,
    );
  });

  it("refuses another first name or surname", () => {
    expect(nameFitsPage("Marek Przykład", "Ewa Przykład")).toBe(false);
    expect(nameFitsPage("Ewa Szkicowa", "Ewa Przykład")).toBe(false);
  });
});

describe("the upload", () => {
  const candidacy = {
    key: "f23a52f46489f75f",
    kids: ["fx0001Atrapa00000000"],
    teryt: "021704",
    level: "gmina",
    office: "Rada gminy",
    year: 2024,
    status: "found",
    reason: "named",
  };
  const extract = {
    sha256: "a".repeat(64),
    page: 0,
    url: "https://bip.strzelin.pl/download/1",
    candidacies: ["f23a52f46489f75f"],
    outcome: "crop",
    images: { date: "iVBORw0KGgo=" },
  };

  it("accepts the contract's example", () => {
    const parsed = declarationIngestSchema.parse({
      tag: "bip-cut-v1",
      candidacies: [candidacy],
      extracts: [extract],
    });
    expect(parsed.extracts[0]!.page).toBe(0);
  });

  it("refuses a crop without images and a register date in the reading", () => {
    expect(() =>
      declarationIngestSchema.parse({
        tag: "t",
        extracts: [{ ...extract, images: undefined }],
      }),
    ).toThrow();
    expect(() =>
      declarationIngestSchema.parse({
        tag: "t",
        extracts: [{ ...extract, machine: { birthDate: "15.07.1979" } }],
      }),
    ).toThrow();
  });

  it("refuses more crops than a request may carry", () => {
    expect(() =>
      declarationIngestSchema.parse({
        tag: "t",
        extracts: Array.from({ length: 26 }, () => extract),
      }),
    ).toThrow();
  });

  it("names one extract per file and page", () => {
    expect(extractId("ab".repeat(32), 3)).toBe(`${"ab".repeat(32)}-p3`);
  });
});

describe("isPng / pngSize", () => {
  it("reads a PNG's signature and size", () => {
    const png = Uint8Array.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48,
      0x44, 0x52, 0, 0, 0x03, 0xe7, 0, 0, 0, 0x65,
    ]);
    expect(isPng(png)).toBe(true);
    expect(pngSize(png)).toEqual({ width: 999, height: 101 });
    expect(isPng(Uint8Array.from([0xff, 0xd8, 0xff, 0xe0]))).toBe(false);
  });
});
