import { describe, expect, it } from "vitest";
import {
  countedRuns,
  jointListOnly,
  normaliseCommittee,
  partiesOfRuns,
} from "../../scripts/migrate/narrow-joint-list-parties";

const TRZECIA_DROGA = "KKW TRZECIA DROGA PSL-PL2050 SZYMONA HOŁOWNI";
const PO_PIS = "Koalicyjny KW Platforma Obywatelska - Prawo i Sprawiedliwość";
const KO = "KKW KOALICJA OBYWATELSKA";

/** A stored candidacy of the made-up Jan Testowy. */
function run(fields: Record<string, unknown>) {
  return {
    source: "testowy",
    target: "teryt1465",
    start_date: "2024-01-01",
    position: "Rada miasta",
    ...fields,
  };
}

describe("normaliseCommittee", () => {
  it("settles case and spacing, as the pipeline's does", () => {
    expect(
      normaliseCommittee("  KKW  Trzecia DROGA psl-pl2050 Szymona Hołowni "),
    ).toBe("kkw trzecia droga psl-pl2050 szymona hołowni");
  });
});

describe("jointListOnly", () => {
  it("takes off the partner the backing on the run does not name", () => {
    const runs = [
      run({ committee: TRZECIA_DROGA, backing_parties: ["Polska 2050"] }),
    ];
    expect(jointListOnly(["PSL", "Polska 2050"], runs)).toEqual({
      drop: ["PSL"],
      keepsAPartner: true,
    });
  });

  it("keeps the partner the person's own list names", () => {
    const runs = [
      run({ committee: TRZECIA_DROGA }),
      run({
        committee: "Komitet Wyborczy Polskie Stronnictwo Ludowe",
        party: "PSL",
        start_date: "2018-01-01",
      }),
    ];
    expect(jointListOnly(["PSL", "Polska 2050"], runs).drop).toEqual([
      "Polska 2050",
    ]);
  });

  it("leaves both where nothing names a partner", () => {
    const runs = [run({ committee: TRZECIA_DROGA })];
    expect(jointListOnly(["PSL", "Polska 2050"], runs).drop).toEqual([]);
  });

  it("takes PiS off a PO councillor who stood on the 2002 joint list", () => {
    const runs = [
      run({ committee: PO_PIS, start_date: "2002-01-01", position: "Sejmik" }),
      run({
        committee: "Komitet Wyborczy Platforma Obywatelska RP",
        party: "PO",
      }),
    ];
    expect(jointListOnly(["PO", "PiS", "Inne"], runs).drop).toEqual(["PiS"]);
  });

  it("reads Koalicja Obywatelska as PO unless the record names Nowoczesna", () => {
    // The pipeline stores its reading of the list, PO, on the row.
    const plain = [run({ committee: KO, party: "PO" })];
    expect(jointListOnly(["PO"], plain).drop).toEqual([]);
    const member = [
      run({ committee: KO, party: "PO", member_parties: ["Nowoczesna"] }),
    ];
    expect(jointListOnly(["Nowoczesna", "PO"], member)).toEqual({
      drop: ["PO"],
      keepsAPartner: true,
    });
  });

  it("does not read a joint list's own party field", () => {
    const runs = [run({ committee: TRZECIA_DROGA, party: "Polska 2050" })];
    expect(jointListOnly(["PSL", "Polska 2050"], runs).drop).toEqual([]);
  });

  it("says when the page lacks the partner its record names", () => {
    const runs = [
      run({ committee: KO, party: "PO", member_parties: ["Nowoczesna"] }),
    ];
    expect(jointListOnly(["PO"], runs)).toEqual({
      drop: ["PO"],
      keepsAPartner: false,
    });
  });

  it("never takes off a party no run gives", () => {
    const runs = [
      run({ committee: TRZECIA_DROGA, backing_parties: ["Polska 2050"] }),
    ];
    expect(jointListOnly(["Polska 2050", "Razem"], runs).drop).toEqual([]);
  });

  it("reads statements stored as numbered-key maps", () => {
    const runs = [
      run({ committee: TRZECIA_DROGA, member_parties: { 0: "PSL" } }),
    ];
    expect(jointListOnly(["PSL", "Polska 2050"], runs).drop).toEqual([
      "Polska 2050",
    ]);
  });
});

describe("partiesOfRuns", () => {
  it("gives every partner before the rule, and the named one after it", () => {
    const { before, after } = partiesOfRuns([
      run({ committee: TRZECIA_DROGA, member_parties: ["PSL"] }),
    ]);
    expect([...before].sort()).toEqual(["PSL", "Polska 2050"]);
    expect([...after]).toEqual(["PSL"]);
  });
});

describe("countedRuns", () => {
  it("leaves out runs that put the person in two places in one election", () => {
    const here = run({ committee: TRZECIA_DROGA, target: "teryt1208" });
    const psl = run({
      committee: "Komitet Wyborczy Polskie Stronnictwo Ludowe",
      party: "PSL",
      target: "teryt1208",
      start_date: "2010-01-01",
    });
    const elsewhere = run({
      committee: "Komitet Wyborczy Sojusz Lewicy Demokratycznej",
      party: "SLD",
      target: "teryt3206",
      start_date: "2010-01-01",
    });
    const counted = countedRuns([here, psl, elsewhere]);
    expect(counted).toEqual([here]);
    // So the namesake's PSL list does not settle which partner the page is.
    expect(jointListOnly(["PSL", "Polska 2050", "SLD"], counted).drop).toEqual(
      [],
    );
  });
});
