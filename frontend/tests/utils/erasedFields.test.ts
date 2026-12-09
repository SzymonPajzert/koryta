import { describe, it, expect } from "vitest";
import { erasedFieldsOf } from "../../app/utils/erasedFields";
import { failedWith } from "../serverRefusals";

const erased = [
  { field: "birthDate", label: "data urodzenia", from: "1962-05-14", to: "" },
];

describe("erasedFieldsOf", () => {
  it("reads the fields out of the answer the server gives", async () => {
    const refusal = await failedWith(
      409,
      "Zatwierdzenie usunie z wpisu: data urodzenia.",
      { erased },
    );

    expect(erasedFieldsOf(refusal)).toEqual(erased);
  });

  it("is null for any other refusal", async () => {
    // The live revision cannot be rejected: a 409 with nothing to confirm.
    expect(erasedFieldsOf(await failedWith(409, "Zajęte."))).toBeNull();
    expect(
      erasedFieldsOf(await failedWith(409, "Zajęte.", { erased: [] })),
    ).toBeNull();
    expect(
      erasedFieldsOf(await failedWith(400, "Nie da się.", { erased })),
    ).toBeNull();
  });

  it("is null for what no server answered", () => {
    expect(erasedFieldsOf(new Error("offline"))).toBeNull();
    expect(erasedFieldsOf(null)).toBeNull();
  });
});
