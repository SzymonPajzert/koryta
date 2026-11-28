import { describe, it, expect } from "vitest";
import {
  checkVerdict,
  plan,
} from "../../scripts/migrate/reindex-polish-letters";
import { generateChunksLower, townChunk } from "~~/shared/search";

/** A node as stored before 2026-11-28: its index the chunks as written, the
 * first `written` of the index `generateChunksLower` gives it now, which puts
 * the plain spelling after them. */
function stored(
  id: string,
  name: string,
  type: string,
  written: number,
  extra: Record<string, unknown> = {},
) {
  const chunks = generateChunksLower(name, type);
  return {
    id,
    data: { type, name, nameChunksLower: chunks.slice(0, written), ...extra },
  };
}

describe("plan", () => {
  it("re-indexes a name with Polish letters stored as written alone", () => {
    const [one, ...rest] = plan([stored("p", "Łucja Kot", "person", 13)]);

    expect(rest).toEqual([]);
    expect(one).toMatchObject({ id: "p", type: "person", polishLetters: true });
    expect(one!.chunks).toEqual(generateChunksLower("Łucja Kot", "person"));
    expect(one!.chunks).toContain("lucja kot");
  });

  it("re-indexes a company's town and a region the same way", () => {
    // The empty chunk, „ład łódź” and its 7 shorter prefixes, then the
    // town's 4 marked ones.
    const [company, region] = plan([
      stored("c", "ŁAD (Łódź)", "place", 13),
      stored("r", "Łódź", "region", 5),
    ]);

    expect(company).toMatchObject({ id: "c", polishLetters: true });
    expect(company!.chunks).toContain(townChunk("lodz"));
    expect(company!.chunks).toContain("lad lodz");
    expect(region).toMatchObject({ id: "r", polishLetters: true });
    expect(region!.chunks).toContain("lodz");
  });

  it("leaves alone a name without Polish letters, and one indexed since", () => {
    // 18,276 of the 2026-11-28 export carry no such letter, and keep the
    // index they have.
    expect(
      plan([
        stored("a", "Anna Nowak", "person", Infinity),
        stored("o", "ORLEN (Plock)", "place", Infinity),
        stored("l", "Łucja Kot", "person", Infinity),
      ]),
    ).toEqual([]);
  });

  it("re-indexes a company for the Polish letters of another of its names", () => {
    const name = "POWSZECHNY ZAKLAD UBEZPIECZEN NA ZYCIE (Warszawa)";
    const aliases = ["PZU Życie"];
    const written = generateChunksLower(name, "place", aliases).filter(
      (chunk) => !chunk.startsWith("pzu z"),
    );

    expect(
      plan([
        {
          id: "z",
          data: { type: "place", name, aliases, nameChunksLower: written },
        },
      ]),
    ).toMatchObject([
      {
        id: "z",
        polishLetters: true,
        chunks: generateChunksLower(name, "place", aliases),
      },
    ]);
  });

  it("counts what is out of date for another reason apart", () => {
    expect(
      plan([
        {
          id: "pec",
          data: {
            type: "place",
            name: "PEC SPOLKA Z OGRANICZONA \nODPOWIEDZIALNOSCIA",
            nameChunksLower: ["", "pec", "\nodpowiedzialnoscia"],
          },
        },
      ]),
    ).toMatchObject([{ id: "pec", polishLetters: false }]);
  });

  it("does not look at what search does not read, or at a node with no name", () => {
    expect(
      plan([
        stored("art", "Łódź w budżecie", "article", 3),
        stored("topic", "Wodociągi (Myślibórz)", "topic", 3),
        { id: "noname", data: { type: "person" } },
        { id: "empty", data: { type: "person", name: "" } },
        { id: "odd", data: { type: "person", name: 7 } },
      ]),
    ).toEqual([]);
  });

  it("finds nothing left once its own rewrites are stored", () => {
    // What the re-run after --commit has to report.
    const nodes = [
      stored("p", "Łucja Kot", "person", 13),
      stored("c", "ŁAD (Łódź)", "place", 13),
    ];
    for (const one of plan(nodes)) {
      nodes.find((node) => node.id === one.id)!.data.nameChunksLower =
        one.chunks;
    }
    expect(plan(nodes)).toEqual([]);
  });
});

describe("checkVerdict", () => {
  const expected = generateChunksLower("Łucja Kot", "person");
  const stale = expected.slice(0, -1);

  it("goes on once the trigger has completed the index", () => {
    expect(checkVerdict(expected, stale, expected)).toBe("done");
  });

  it("waits while the node still holds what was written", () => {
    expect(checkVerdict(stale, stale, expected)).toBe("waiting");
  });

  it("stops at an index the trigger worked out by another rule", () => {
    // What the trigger deployed before 2026-11-28 writes for the name.
    expect(checkVerdict(expected.slice(0, 13), stale, expected)).toBe("old");
  });
});
