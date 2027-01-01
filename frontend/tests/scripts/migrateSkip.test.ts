import { describe, expect, it } from "vitest";
import { skippedIds } from "../../scripts/migrate/skip";

describe("skippedIds", () => {
  it("takes the ids of every --skip", () => {
    const argv = ["--prod", "--skip", "a1,a2", "--skip", "a3", "--commit"];
    expect([...skippedIds(argv)]).toEqual(["a1", "a2", "a3"]);
    expect(skippedIds(["--prod"]).size).toBe(0);
  });
});
