import { describe, it, expect } from "vitest";
import {
  TARGETS,
  describeStep,
  planTarget,
  remaining,
  type AliasTarget,
} from "../../scripts/migrate/set-company-aliases";
import { generateChunksLower } from "~~/shared/search";

const GIEK = "PGE GÓRNICTWO I ENERGETYKA KONWENCJONALNA (Bełchatów)";
const giekTarget: AliasTarget = {
  krs: "0000032334",
  aliases: ["PGE GiEK", "GiEK"],
};

/** A company page as the site stores it: indexed by its name alone. */
function page(
  id: string,
  name: string,
  extra: Record<string, unknown> = {},
): { id: string; data: Record<string, unknown> } {
  return {
    id,
    data: {
      type: "place",
      name,
      krsNumber: "0000032334",
      published: true,
      revision_id: { path: `revisions/${id}-r1` },
      nameChunksLower: generateChunksLower(name, "place"),
      ...extra,
    },
  };
}

describe("planTarget", () => {
  it("gives the one live page of a KRS number its names, and their index", () => {
    const step = planTarget(giekTarget, [page("giek", GIEK)]);

    expect(step).toMatchObject({
      node: { id: "giek", name: GIEK, hasRevision: true },
      aliases: ["PGE GiEK", "GiEK"],
    });
    expect(step.chunks).toEqual(
      generateChunksLower(GIEK, "place", ["PGE GiEK", "GiEK"]),
    );
    expect(describeStep(step)).toBe(
      `  KRS 0000032334  PGE GiEK, GiEK  ->  giek  ${JSON.stringify(GIEK)}: ` +
        "writes PGE GiEK, GiEK, re-indexes",
    );
  });

  it("has nothing left to do once it has run", () => {
    // Its write as the trigger leaves it: the names, and the index with them.
    const done = page("giek", GIEK, {
      aliases: ["PGE GiEK", "GiEK"],
      nameChunksLower: generateChunksLower(GIEK, "place", ["PGE GiEK", "GiEK"]),
    });

    const step = planTarget(giekTarget, [done]);

    expect(step.aliases).toBeUndefined();
    expect(step.chunks).toBeUndefined();
    expect(remaining([step])).toEqual({ aliases: 0, index: 0 });
  });

  it("leaves a page its own list, even an emptied one", () => {
    // Somebody took „GiEK” off, or never wanted it: the field is theirs.
    const own = page("giek", GIEK, {
      aliases: ["PGE GiEK"],
      nameChunksLower: generateChunksLower(GIEK, "place", ["PGE GiEK"]),
    });
    const emptied = page("giek", GIEK, { aliases: [] });

    expect(planTarget(giekTarget, [own])).toMatchObject({
      note: "carries its own list: PGE GiEK",
    });
    expect(planTarget(giekTarget, [own]).aliases).toBeUndefined();
    expect(planTarget(giekTarget, [emptied]).aliases).toBeUndefined();
    expect(remaining([planTarget(giekTarget, [emptied])])).toEqual({
      aliases: 0,
      index: 0,
    });
  });

  it("re-indexes a page whose names a trigger from before left out", () => {
    // What a deployed onNodeWritten that predates the names writes back.
    const stale = page("giek", GIEK, { aliases: ["PGE GiEK", "GiEK"] });

    const step = planTarget(giekTarget, [stale]);

    expect(step.aliases).toBeUndefined();
    expect(step.chunks).toEqual(
      generateChunksLower(GIEK, "place", ["PGE GiEK", "GiEK"]),
    );
    expect(remaining([step])).toEqual({ aliases: 0, index: 1 });
  });

  it("passes over a removed page and anything that is not a company", () => {
    const step = planTarget(giekTarget, [
      page("old", GIEK, { deleted: true, merged_into: "giek" }),
      page("giek", GIEK),
      { id: "person", data: { type: "person", name: "Jan Nowak" } },
    ]);

    expect(step.node?.id).toBe("giek");
    expect(step.note).toBeUndefined();
  });

  it("takes the published page of a KRS number two live pages carry", () => {
    // The 11-28 export holds PZU Życie twice: a draft and the live page.
    const step = planTarget({ krs: "0000030211", aliases: ["PZU Życie"] }, [
      page("draft", "POWSZECHNY ZAKŁAD UBEZPIECZEŃ NA ŻYCIE", {
        published: false,
        revision_id: undefined,
      }),
      page("live", "POWSZECHNY ZAKŁAD UBEZPIECZEŃ NA ŻYCIE (Warszawa)"),
    ]);

    expect(step.node?.id).toBe("live");
    expect(step.aliases).toEqual(["PZU Życie"]);
    expect(step.note).toBe(
      "2 live pages, the published one; the others: draft",
    );
  });

  it("misses where it cannot tell which page, or finds none", () => {
    const twoLive = planTarget(giekTarget, [page("a", GIEK), page("b", GIEK)]);
    const none = planTarget(giekTarget, []);

    expect(twoLive.node).toBeUndefined();
    expect(none.node).toBeUndefined();
    expect(describeStep(none)).toBe(
      "  MISS KRS 0000032334  PGE GiEK, GiEK: no live company page",
    );
    expect(remaining([twoLive, none])).toEqual({ aliases: 0, index: 0 });
  });

  it("names a page by its id where the institution has no KRS number", () => {
    const kowr = TARGETS.find((target) => "nodeId" in target)!;
    const step = planTarget(kowr, [
      page("etKUYxK5UkYlmPrysKX6", "Krajowy Ośrodek Wsparcia Rolnictwa", {
        krsNumber: undefined,
      }),
    ]);

    expect(step).toMatchObject({
      node: { id: "etKUYxK5UkYlmPrysKX6" },
      aliases: ["KOWR"],
    });
    expect(describeStep(step)).toContain("node etKUYxK5UkYlmPrysKX6  KOWR  ->");
  });
});

describe("TARGETS", () => {
  it("writes each name as it is usually written, once", () => {
    for (const target of TARGETS) {
      expect(target.aliases.length).toBeGreaterThan(0);
      expect(new Set(target.aliases.map((a) => a.toLowerCase())).size).toBe(
        target.aliases.length,
      );
    }
    expect(TARGETS.flatMap((target) => target.aliases)).toContain("PGE GiEK");
  });

  it("names each company once, by a ten digit KRS number or a node id", () => {
    const keys = TARGETS.map((target) =>
      "krs" in target ? target.krs : target.nodeId,
    );
    expect(new Set(keys).size).toBe(keys.length);
    for (const target of TARGETS) {
      if ("krs" in target) expect(target.krs).toMatch(/^\d{10}$/);
    }
  });
});
