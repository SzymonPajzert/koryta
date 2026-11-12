import { describe, expect, it } from "vitest";
import {
  partiesAfterApproval,
  partiesAfterRemoval,
  sameParties,
} from "../../shared/pageParties";

const run = (data: Record<string, unknown> = {}) => ({
  type: "election",
  source: "page",
  target: "teryt2210",
  ...data,
});

describe("partiesAfterApproval", () => {
  it("adds the party an approved candidacy names", () => {
    expect(
      partiesAfterApproval({ parties: ["PSL"] }, [run({ party: "PO" })], false),
    ).toEqual(["PO", "PSL"]);
  });

  it("adds it where the import leaves the parties to the candidacies", () => {
    expect(
      partiesAfterApproval(
        { parties: ["PO"], partiesSource: "candidacies" },
        [run({ party: "SLD" })],
        false,
      ),
    ).toEqual(["PO", "SLD"]);
  });

  it("adds the parties a candidate declared or was backed by", () => {
    expect(
      partiesAfterApproval(
        { parties: [] },
        [run({ member_parties: ["PiS"], backing_parties: ["Konfederacja"] })],
        false,
      ),
    ).toEqual(["Konfederacja", "PiS"]);
  });

  it("lets a lone „Inne” give way to a named party", () => {
    expect(
      partiesAfterApproval({ parties: ["Inne"] }, [run({ party: "PO" })], true),
    ).toEqual(["PO"]);
  });

  it("changes nothing for a joint list, whose edge names no party", () => {
    expect(
      partiesAfterApproval(
        { parties: ["PO"] },
        [run({ committee: "KKW KOALICJA OBYWATELSKA" })],
        false,
      ),
    ).toBeNull();
  });

  it("reads Koalicja Obywatelska's list as PO's unless Nowoczesna is named", () => {
    // The pipeline stores its reading of the list, PO, on the run.
    const coalition = run({
      committee: "KKW Koalicja Obywatelska",
      party: "PO",
    });
    expect(
      partiesAfterApproval({ parties: ["PSL"] }, [coalition], false),
    ).toEqual(["PO", "PSL"]);
    expect(
      partiesAfterApproval({ parties: ["Nowoczesna"] }, [coalition], false),
    ).toBeNull();
    expect(
      partiesAfterApproval(
        { parties: [] },
        [{ ...coalition, member_parties: ["Nowoczesna"] }],
        false,
      ),
    ).toEqual(["Nowoczesna"]);
    // Another of their runs names PO.
    expect(
      partiesAfterApproval(
        { parties: ["Nowoczesna"] },
        [coalition, run({ party: "PO" })],
        false,
      ),
    ).toEqual(["Nowoczesna", "PO"]);
  });

  it("changes nothing for a party the page names already", () => {
    expect(
      partiesAfterApproval(
        { parties: ["PO", "PSL"] },
        [run({ party: "PO" })],
        false,
      ),
    ).toBeNull();
  });

  it("files „Inne” where the page would still name none", () => {
    expect(partiesAfterApproval({ parties: [] }, [run()], true)).toEqual([
      "Inne",
    ]);
    expect(partiesAfterApproval({ parties: [] }, [run()], false)).toBeNull();
  });

  it("leaves a list a person set", () => {
    expect(
      partiesAfterApproval(
        { parties: [], partiesSource: "manual" },
        [run({ party: "PO" })],
        true,
      ),
    ).toBeNull();
  });

  it("ignores a relation that is not a candidacy", () => {
    expect(
      partiesAfterApproval(
        { parties: ["PSL"] },
        [{ type: "employed", party: "PO" }],
        false,
      ),
    ).toBeNull();
  });
});

describe("partiesAfterRemoval", () => {
  const runs = [
    { id: "own", data: run({ party: "PO" }) },
    { id: "draft", data: run({ party: "PSL", published: false }) },
    { id: "namesake", data: run({ party: "PiS", target: "teryt2812" }) },
    {
      id: "namesake-psl",
      data: run({ party: "PSL", target: "teryt2812" }),
    },
  ];

  it("takes off a party only the removed run named", () => {
    expect(
      partiesAfterRemoval(
        { parties: ["PiS", "PO", "PSL"] },
        runs,
        new Set(["namesake"]),
        false,
      ),
    ).toEqual(["PO", "PSL"]);
  });

  it("keeps a party a draft run names too", () => {
    expect(
      partiesAfterRemoval(
        { parties: ["PO", "PSL"] },
        runs,
        new Set(["namesake-psl"]),
        false,
      ),
    ).toBeNull();
  });

  it("keeps a party no run names, which came from elsewhere", () => {
    expect(
      partiesAfterRemoval(
        { parties: ["Nowoczesna", "PiS"] },
        runs,
        new Set(["namesake"]),
        false,
      ),
    ).toEqual(["Nowoczesna"]);
  });

  it("takes off the parties of a joint list only the removed run stood on", () => {
    const onJointList = [
      ...runs,
      {
        id: "namesake-trzecia-droga",
        data: run({
          committee: "KKW TRZECIA DROGA PSL-PL2050 SZYMONA HOŁOWNI",
          target: "teryt2812",
        }),
      },
    ];
    expect(
      partiesAfterRemoval(
        { parties: ["PO", "PSL", "Polska 2050"] },
        onJointList,
        new Set(["namesake-trzecia-droga"]),
        false,
      ),
    ).toEqual(["PO", "PSL"]);
  });

  it("files „Inne” where the page would then name none", () => {
    expect(
      partiesAfterRemoval(
        { parties: ["PiS"] },
        runs,
        new Set(["namesake"]),
        true,
      ),
    ).toEqual(["Inne"]);
    expect(
      partiesAfterRemoval(
        { parties: ["PiS"] },
        runs,
        new Set(["namesake"]),
        false,
      ),
    ).toEqual([]);
  });

  it("leaves a list a person set", () => {
    expect(
      partiesAfterRemoval(
        { parties: ["PiS"], partiesSource: "manual" },
        runs,
        new Set(["namesake"]),
        false,
      ),
    ).toBeNull();
  });
});

describe("sameParties", () => {
  it("compares the parties, not their order", () => {
    expect(sameParties(["PO", "PSL"], ["PSL", "PO"])).toBe(true);
    expect(sameParties(["PO"], ["PO", "PSL"])).toBe(false);
    expect(sameParties([], [])).toBe(true);
  });
});
