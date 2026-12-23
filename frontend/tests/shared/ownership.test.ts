import { describe, expect, it } from "vitest";
import {
  isFormerOwner,
  isSmallStake,
  ownedUntil,
} from "../../shared/ownership";

const owns = (fields: Record<string, unknown> = {}) => ({
  type: "owns",
  ...fields,
});

describe("isSmallStake", () => {
  it.each([
    [0.0000148105, true],
    [10, true],
    [10.01, false],
    [100, false],
    // Nobody states it, so the relation reads as it always did.
    [undefined, false],
  ])("reads a stake of %s as small: %s", (share, small) => {
    expect(isSmallStake(owns({ share }))).toBe(small);
  });

  it("is about ownership only", () => {
    expect(isSmallStake({ type: "seat", share: 5 })).toBe(false);
  });
});

describe("a former owner", () => {
  it("is one whose relation has an end", () => {
    expect(isFormerOwner(owns({ end_date: "2022-10-19" }))).toBe(true);
    expect(isFormerOwner(owns())).toBe(false);
    // What an edit form leaves in a date nobody filled in.
    expect(isFormerOwner(owns({ end_date: "" }))).toBe(false);
    // A post that ended is somebody's past job.
    expect(isFormerOwner({ type: "employed", end_date: "2022-10-19" })).toBe(
      false,
    );
  });

  it("is named with the year alone", () => {
    expect(ownedUntil(owns({ end_date: "2022-10-19" }))).toBe("w KRS do 2022");
    expect(ownedUntil(owns())).toBeUndefined();
  });
});
