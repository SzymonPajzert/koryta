import { describe, it, expect } from "vitest";
import {
  newName,
  personInCase,
  readNames,
} from "../../scripts/migrate/title-case-names";

const names = readNames(
  [
    "Emitting 3 company payloads",
    '{"krs": "0000000001", "name": "Tramwaje Miejskie (Testowo)"}',
    '{"krs": "0000000002", "name": "ELZET (Testowo)"}',
    '{"krs": "0000000003", "name": "Huta Szkła w likwidacji (Testowo)"}',
    '{"krs": "0000000004", "name": null}',
  ].join("\n"),
);

const place = (krs: string, name: string, extra = {}) => ({
  type: "place",
  krsNumber: krs,
  name,
  ...extra,
});

describe("readNames", () => {
  it("reads the records and passes over what the pipeline prints", () => {
    expect([...names.keys()]).toEqual([
      "0000000001",
      "0000000002",
      "0000000003",
    ]);
  });
});

describe("newName, for an institution", () => {
  it("is the pipelines' spelling of the same words", () => {
    expect(
      newName(place("0000000001", "TRAMWAJE MIEJSKIE (Testowo)"), names),
    ).toBe("Tramwaje Miejskie (Testowo)");
  });

  it("finds a KRS number stored without its zeros", () => {
    expect(newName(place("1", "TRAMWAJE MIEJSKIE (Testowo)"), names)).toBe(
      "Tramwaje Miejskie (Testowo)",
    );
  });

  it("is nothing for a name a person typed", () => {
    const typed = { nameSource: "manual" };
    expect(
      newName(place("0000000001", "TRAMWAJE MIEJSKIE (Testowo)", typed), names),
    ).toBeUndefined();
  });

  it.each([
    // The register renamed it: the night's import's to send.
    ["0000000003", "HUTA SZKŁA (Testowo)"],
    // The pipelines leave it in capitals too.
    ["0000000002", "ELZET (Testowo)"],
    // Already so, and one the file does not have.
    ["0000000001", "Tramwaje Miejskie (Testowo)"],
    ["0000000009", "PKS TESTOWO"],
  ])("leaves %s %s as it is", (krs, name) => {
    expect(newName(place(krs, name), names)).toBeUndefined();
  });
});

describe("personInCase", () => {
  it.each([
    ["ANNA NOWAK", "Anna Nowak"],
    ["ŁUCJA ŻÓŁĆ-ŚLIWA", "Łucja Żółć-Śliwa"],
    ["Anna NOWAK-ŻAK", "Anna Nowak-Żak"],
    ["anna nowak-żak", "Anna Nowak-Żak"],
    ["JAN O'NOWAK", "Jan O'Nowak"],
    ["Anna Nowak", "Anna Nowak"],
    ["Jan A. Nowak", "Jan A. Nowak"],
    ["Jan van der Nowak", "Jan van der Nowak"],
  ])("%s is %s", (name, cased) => {
    expect(personInCase(name)).toBe(cased);
  });

  it("is what a person's page is renamed to, file or no file", () => {
    const page = { type: "person", name: "ANNA NOWAK" };
    expect(newName(page, new Map())).toBe("Anna Nowak");
    expect(
      newName({ type: "person", name: "Anna Nowak" }, names),
    ).toBeUndefined();
  });
});
