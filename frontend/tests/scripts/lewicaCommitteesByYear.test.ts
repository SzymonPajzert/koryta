import { describe, it, expect } from "vitest";
import {
  parseReviewedList,
  planPage,
  relabelled,
} from "../../scripts/migrate/lewica-committees-by-year";

/** A candidacy as the night stores it. */
function run(
  committee: string,
  year: string,
  party: string | undefined,
  fields: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    source: "kowalski",
    target: "region",
    type: "election",
    name: "kandydatura",
    position: "Sejmik",
    start_date: `${year}-01-01`,
    committee,
    ...(party ? { party } : {}),
    ...fields,
  };
}

describe("relabelled", () => {
  it("gives a 2024 KKW Lewica run Nowa Lewica, in whatever case PKW wrote it", () => {
    expect(relabelled(run("KKW LEWICA", "2024", "SLD"))).toEqual({
      party: "Nowa Lewica",
    });
    expect(relabelled(run("Kkw  Lewica", "2024", "SLD"))).toEqual({
      party: "Nowa Lewica",
    });
  });

  it("takes Nowa Lewica off a 2010 run of the other Lewica list", () => {
    expect(
      relabelled(
        run("KOALICYJNY KOMITET WYBORCZY LEWICA", "2010", "Nowa Lewica"),
      ),
    ).toEqual({ party: null });
  });

  it("leaves the 2024 European list and every other run as they are", () => {
    for (const edge of [
      run("KOALICYJNY KOMITET WYBORCZY LEWICA", "2024", "Nowa Lewica"),
      run("KKW LEWICA", "2024", "Nowa Lewica"),
      run("KKW LEWICA", "2024", undefined),
      run("KOMITET WYBORCZY SOJUSZ LEWICY DEMOKRATYCZNEJ", "2010", "SLD"),
      { ...run("KKW LEWICA", "2024", "SLD"), type: "employed" },
    ]) {
      expect(relabelled(edge)).toBeUndefined();
    }
  });
});

describe("parseReviewedList", () => {
  it("reads the first two columns and ignores the reviewer's", () => {
    const list = parseReviewedList(
      [
        "group,id,link,parties_now",
        'sld-2024,abc123,https://autopush.koryta.pl/osoba/abc123,"PO, SLD"',
        '"nowa-lewica-2010","def_456",,Nowa Lewica',
        "",
      ].join("\n"),
    );
    expect([...list]).toEqual([
      ["abc123", "sld-2024"],
      ["def_456", "nowa-lewica-2010"],
    ]);
  });

  it("refuses a line it cannot read rather than skip the page", () => {
    expect(() => parseReviewedList("id,group\nabc,sld-2024")).toThrow();
    expect(() => parseReviewedList("group,id\nsld,abc")).toThrow(/line 2/);
    expect(() => parseReviewedList("group,id\nsld-2024,a/b")).toThrow(/line 2/);
  });
});

describe("planPage", () => {
  const kkw = run("KKW LEWICA", "2024", "Nowa Lewica");

  it("swaps SLD for Nowa Lewica on a page that took it from the 2024 list", () => {
    expect(planPage("sld-2024", { parties: ["PO", "SLD"] }, [kkw])).toEqual({
      parties: ["Nowa Lewica", "PO"],
    });
  });

  it("does not add Nowa Lewica where the 2024 run was taken off", () => {
    expect(
      planPage("sld-2024", { parties: ["PiS", "SLD"] }, [
        { ...kkw, deleted: true },
      ]),
    ).toEqual({ parties: ["PiS"] });
  });

  it("takes Nowa Lewica off a page that took it from the 2010 list", () => {
    expect(
      planPage("nowa-lewica-2010", { parties: ["Nowa Lewica", "Inne"] }, [
        run("KOALICYJNY KOMITET WYBORCZY LEWICA", "2010", undefined),
      ]),
    ).toEqual({ parties: ["Inne"] });
  });

  it("leaves a page another of whose runs says the party", () => {
    const sld = run(
      "KOMITET WYBORCZY SOJUSZ LEWICY DEMOKRATYCZNEJ",
      "2010",
      "SLD",
    );
    const member = run("KWW ZGODA", "2018", undefined, {
      member_parties: ["SLD"],
    });
    for (const other of [sld, member]) {
      expect(planPage("sld-2024", { parties: ["SLD"] }, [kkw, other])).toEqual({
        leftAlone: "another run says SLD",
      });
    }
    expect(
      planPage("nowa-lewica-2010", { parties: ["Nowa Lewica"] }, [kkw]),
    ).toEqual({ leftAlone: "another run says Nowa Lewica" });
  });

  it("leaves a list a person set, and a published page left with none", () => {
    expect(
      planPage("sld-2024", { parties: ["SLD"], partiesSource: "manual" }, [
        kkw,
      ]),
    ).toEqual({ leftAlone: "a person set its parties" });
    expect(
      planPage(
        "nowa-lewica-2010",
        { parties: ["Nowa Lewica"], published: true },
        [],
      ),
    ).toEqual({ leftAlone: "a published page would name no party" });
  });

  it("has nothing to do on a page that holds the party no more", () => {
    expect(planPage("sld-2024", { parties: ["Nowa Lewica"] }, [kkw])).toBe(
      undefined,
    );
  });

  it("reads a list stored as a numbered map", () => {
    expect(planPage("sld-2024", { parties: { 0: "SLD" } }, [kkw])).toEqual({
      parties: ["Nowa Lewica"],
    });
  });
});
