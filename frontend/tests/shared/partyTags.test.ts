import { describe, expect, it } from "vitest";
import {
  isOwnParty,
  partyFieldsFor,
  partyTags,
  statedPartyFields,
} from "../../shared/partyTags";

describe("partyTags", () => {
  it("puts the main party first, then the person's own, then the pale ones", () => {
    expect(
      partyTags(
        {
          parties: ["PiS", "Polska 2050", "PSL"],
          mainParty: "PSL",
          connectedParties: ["PO"],
        },
        ["Polska 2050"],
      ),
    ).toEqual([
      { party: "PSL" },
      { party: "PiS" },
      { party: "Polska 2050", tie: "backing" },
      { party: "PO", tie: "connected" },
    ]);
  });

  it("leads with a connected party where it is the main one", () => {
    expect(partyTags({ parties: ["Inne"], connectedParties: ["PO"] })).toEqual([
      { party: "PO", tie: "connected" },
      { party: "Inne" },
    ]);
  });

  it("draws a backed party in full once somebody has confirmed it", () => {
    const person = { parties: ["PSL"], confirmedParties: ["PSL"] };

    expect(partyTags(person, ["PSL"])).toEqual([{ party: "PSL" }]);
    expect(isOwnParty(person, "PSL", ["PSL"])).toBe(true);
    // A confirmation outlives nothing: the party has to be the person's.
    expect(
      isOwnParty({ parties: ["PO"], confirmedParties: ["PSL"] }, "PSL", []),
    ).toBe(false);
  });

  it("is nothing for somebody with no party", () => {
    expect(partyTags({})).toEqual([]);
    expect(partyTags(undefined)).toEqual([]);
  });
});

describe("partyFieldsFor", () => {
  it("makes a party of the person's only a tie, and back", () => {
    const person = { parties: ["PO", "Polska 2050"] };
    const tied = partyFieldsFor(person, {
      full: ["PO"],
      pale: ["Polska 2050"],
    });
    expect(tied).toMatchObject({
      parties: ["PO"],
      connectedParties: ["Polska 2050"],
      confirmedParties: [],
    });

    expect(
      partyFieldsFor(tied, { full: ["PO", "Polska 2050"], pale: [] }),
    ).toMatchObject({
      parties: ["PO", "Polska 2050"],
      connectedParties: [],
    });
  });

  it("leaves a party PKW draws pale among the person's own", () => {
    // It still counts as theirs, as on 2026-11-11.
    expect(
      partyFieldsFor(
        { parties: ["PO", "PSL"] },
        { full: ["PO"], pale: ["PSL"] },
        ["PSL"],
      ),
    ).toMatchObject({ parties: ["PO", "PSL"], connectedParties: [] });
  });

  it("confirms a party PKW only backs, and takes the confirmation back", () => {
    const person = { parties: ["PO", "PSL"] };
    const confirmed = partyFieldsFor(
      person,
      { full: ["PO", "PSL"], pale: [] },
      ["PSL"],
    );
    expect(confirmed).toMatchObject({
      parties: ["PO", "PSL"],
      confirmedParties: ["PSL"],
    });

    expect(
      partyFieldsFor(confirmed, { full: ["PO"], pale: ["PSL"] }, ["PSL"]),
    ).toMatchObject({
      parties: ["PO", "PSL"],
      connectedParties: [],
      confirmedParties: [],
    });
  });

  it("clears the main party with the tag, and keeps it on either list", () => {
    const person = { parties: ["PO", "PiS"], mainParty: "PiS" };

    expect(partyFieldsFor(person, { full: ["PO"], pale: [] }).mainParty).toBe(
      "",
    );
    expect(
      partyFieldsFor(person, { full: ["PO"], pale: ["PiS"] }).mainParty,
    ).toBe("PiS");
  });
});

describe("statedPartyFields", () => {
  const fields = {
    parties: ["Nowoczesna"],
    connectedParties: ["PO"],
    confirmedParties: [],
    mainParty: "",
  };

  it("says again what a proposal still waiting said", () => {
    // The tie was proposed a moment ago; now a party is added.
    expect(
      statedPartyFields({ parties: [], connectedParties: ["PO"] }, fields),
    ).toEqual({ parties: ["Nowoczesna"], connectedParties: ["PO"] });
  });

  it("clears what the page stores, and says nothing of what it never did", () => {
    expect(
      statedPartyFields(
        { parties: ["PO"], mainParty: "PO" },
        { ...fields, connectedParties: [] },
      ),
    ).toEqual({ parties: ["Nowoczesna"], mainParty: "" });
  });
});
