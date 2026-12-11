import { describe, it, expect } from "vitest";
import {
  listedChips,
  mainPartyOf,
  mainPartyToLearn,
  paintedPartyOf,
  partyFieldsOf,
  partyTies,
  withOwnParties,
} from "../../shared/mainParty";

describe("mainPartyOf", () => {
  it("takes the stored main party while the person holds it", () => {
    expect(mainPartyOf({ parties: ["PO", "PiS"], mainParty: "PiS" })).toBe(
      "PiS",
    );
    expect(
      mainPartyOf({ parties: [], connectedParties: ["PiS"], mainParty: "PiS" }),
    ).toBe("PiS");
  });

  it("passes over one the person no longer holds", () => {
    expect(mainPartyOf({ parties: ["PO"], mainParty: "PiS" })).toBe("PO");
    expect(
      mainPartyOf({ parties: ["PO", "PSL"], mainParty: "PiS" }),
    ).toBeUndefined();
  });

  it("reads the only named party off the list", () => {
    expect(mainPartyOf({ parties: ["PiS"] })).toBe("PiS");
    expect(mainPartyOf({ parties: ["Inne", "PiS"] })).toBe("PiS");
    // Kukiz'15 has no colour, but it is a party all the same.
    expect(mainPartyOf({ parties: ["Kukiz'15"] })).toBe("Kukiz'15");
  });

  it("counts SLD and Nowa Lewica as one party", () => {
    expect(mainPartyOf({ parties: ["Nowa Lewica", "SLD"] })).toBe(
      "Nowa Lewica",
    );
    expect(mainPartyOf({ parties: ["SLD"] })).toBe("SLD");
  });

  it("leaves a choice between two named parties to somebody", () => {
    expect(mainPartyOf({ parties: ["PSL", "Polska 2050"] })).toBeUndefined();
  });

  it("takes a connected party where the person has no named one of their own", () => {
    expect(mainPartyOf({ connectedParties: ["PiS"] })).toBe("PiS");
    expect(mainPartyOf({ parties: ["Inne"], connectedParties: ["PiS"] })).toBe(
      "PiS",
    );
    // Their own named party comes first.
    expect(mainPartyOf({ parties: ["PO"], connectedParties: ["PiS"] })).toBe(
      "PO",
    );
  });

  it("falls back on „Inne”, and on nothing for nobody's", () => {
    expect(mainPartyOf({ parties: ["Inne"] })).toBe("Inne");
    expect(mainPartyOf({ parties: [] })).toBeUndefined();
    expect(mainPartyOf(undefined)).toBeUndefined();
  });

  it("reads a list stored as a numbered map", () => {
    expect(mainPartyOf({ parties: { 0: "PiS" } })).toBe("PiS");
  });
});

describe("partyTies", () => {
  it("files a party held both ways as a direct one", () => {
    expect(
      partyTies({ parties: ["PiS"], connectedParties: ["PiS", "PO"] }),
    ).toEqual({ direct: ["PiS"], connected: ["PO"] });
  });
});

describe("listedChips", () => {
  it("draws the main party alone", () => {
    expect(
      listedChips({ parties: ["PO", "PiS", "Inne"], mainParty: "PiS" }),
    ).toEqual([{ party: "PiS" }]);
  });

  it("draws every party of theirs while nobody has chosen", () => {
    expect(listedChips({ parties: ["PSL", "Polska 2050"] })).toEqual([
      { party: "PSL" },
      { party: "Polska 2050" },
    ]);
  });

  it("marks a party held through somebody else", () => {
    expect(listedChips({ connectedParties: ["PiS"] })).toEqual([
      { party: "PiS", tie: "connected" },
    ]);
  });
});

describe("paintedPartyOf", () => {
  it("paints the main party", () => {
    // `paintedParty` alone takes the first with a colour: PO.
    expect(paintedPartyOf({ parties: ["PO", "PiS"], mainParty: "PiS" })).toBe(
      "PiS",
    );
  });

  it("paints a main party without a colour as „Inne”", () => {
    expect(paintedPartyOf({ parties: ["Kukiz'15"] })).toBe("Inne");
  });
});

describe("mainPartyToLearn", () => {
  it("takes one the lists do not settle", () => {
    expect(mainPartyToLearn({ parties: ["PSL", "PiS"] }, "PSL")).toBe("PSL");
    expect(
      mainPartyToLearn({ parties: ["PSL", "PiS"], mainParty: "PiS" }, "PSL"),
    ).toBe("PSL");
  });

  it("takes nothing the lists already say", () => {
    expect(
      mainPartyToLearn({ parties: ["Inne", "PiS"] }, "PiS"),
    ).toBeUndefined();
    expect(
      mainPartyToLearn({ parties: ["PSL", "PiS"], mainParty: "PSL" }, "PSL"),
    ).toBeUndefined();
  });

  it("takes nothing the person does not hold", () => {
    expect(mainPartyToLearn({ parties: ["PO", "PiS"] }, "PSL")).toBeUndefined();
    expect(
      mainPartyToLearn({ parties: ["PO", "PiS"] }, undefined),
    ).toBeUndefined();
  });
});

describe("withOwnParties", () => {
  it("clears a main party that goes with the list", () => {
    const person = { parties: ["PO", "PSL"], mainParty: "PSL" };
    expect(withOwnParties(person, ["PO"])).toEqual({
      parties: ["PO"],
      mainParty: "",
    });
    expect(withOwnParties(person, ["PSL"])).toEqual({ parties: ["PSL"] });
  });

  it("leaves one held through somebody else, and a page without one", () => {
    expect(
      withOwnParties(
        { parties: ["PO"], mainParty: "PSL", connectedParties: ["PSL"] },
        [],
      ),
    ).toEqual({ parties: [] });
    expect(withOwnParties({ parties: ["PO"] }, [])).toEqual({ parties: [] });
  });
});

describe("partyFieldsOf", () => {
  it("passes on plain lists and no empty fields", () => {
    expect(partyFieldsOf({ parties: { 0: "PiS" } })).toEqual({
      parties: ["PiS"],
    });
    expect(
      partyFieldsOf({
        parties: ["PO"],
        mainParty: "PO",
        connectedParties: ["PiS"],
      }),
    ).toEqual({ parties: ["PO"], mainParty: "PO", connectedParties: ["PiS"] });
  });
});
