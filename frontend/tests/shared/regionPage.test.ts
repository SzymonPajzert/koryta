import { describe, it, expect } from "vitest";
import { regionHasContent } from "../../shared/regionPage";

const targets = (...targetNodeIds: string[]) => ({
  stats: { edges: { approved: { targetNodeIds } } },
});

describe("regionHasContent", () => {
  it("is true with a published person or a company", () => {
    expect(regionHasContent({ stats: { people: 1 } })).toBe(true);
    expect(regionHasContent(targets("teryt2215042", "aB3kF9"))).toBe(true);
  });

  it("is false for a region only other regions are tied to", () => {
    // A powiat names its gminy and its województwo's marker among its targets.
    expect(regionHasContent(targets("teryt2215042", "woj:22"))).toBe(false);
    expect(regionHasContent({ stats: { people: 0 } })).toBe(false);
  });

  it("is false for one the site has just created", () => {
    expect(regionHasContent({})).toBe(false);
    expect(regionHasContent({ stats: {} })).toBe(false);
  });
});
