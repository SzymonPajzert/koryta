// @vitest-environment node
import { describe, it, expect } from "vitest";
import {
  refusal,
  select,
} from "../../scripts/migrate/refetch-garbled-article-titles";

/** One of the titles on Dariusz Bielski's page: as it was stored, read off an
 * ISO-8859-2 page as UTF-8, and as the page reads in its own charset. */
const STORED =
  "\uFFFDwinouj\uFFFDcie - iswinoujscie.pl » Dariusz Bielski dzi\uFFFDkuje wszystkim wyborcom";
const PAGE =
  "Świnoujście - iswinoujscie.pl » Dariusz Bielski dziękuje wszystkim wyborcom";

describe("refusal", () => {
  it("takes a title that puts Polish letters where the stored one lost them", () => {
    expect(refusal(STORED, PAGE)).toBeUndefined();
  });

  it("takes the quotes and dashes of windows-1250 too", () => {
    expect(
      refusal(
        "Radni \uFFFD b\uFFFDd\uFFFD \uFFFDremonty\uFFFD",
        "Radni – będą „remonty”",
      ),
    ).toBeUndefined();
  });

  it("leaves alone a page with no title", () => {
    expect(refusal(STORED, "")).toBe("the page has no title");
  });

  it("leaves alone a title that is still garbled", () => {
    expect(refusal(STORED, STORED)).toBe(
      "the page's title still has U+FFFD in it",
    );
  });

  it("leaves alone a page that now says something else", () => {
    // Moved, taken down, or a consent wall in front of it.
    expect(
      refusal(STORED, "Świnoujście - iswinoujscie.pl » Nie ma takiej strony"),
    ).toBe("the page's title is not the one stored");
  });

  it("leaves alone a page read in the wrong single-byte encoding", () => {
    // ISO-8859-2 read as Latin-1: ¦ for Ś, ¶ for ś, ê for ę.
    expect(
      refusal(
        STORED,
        "¦winouj¶cie - iswinoujscie.pl » Dariusz Bielski dziêkuje wszystkim wyborcom",
      ),
    ).toBe("the page's title has ¦¶ê where Polish letters were lost");
  });
});

describe("select", () => {
  const article = {
    type: "article",
    name: STORED,
    sourceURL: "https://www.iswinoujscie.pl/artykuly/1/",
  };

  it("passes over a name with nothing lost", () => {
    expect(select("a1", { ...article, name: PAGE })).toEqual({
      kind: "whole",
    });
  });

  it("sets aside a page nobody reads, or one with no address to read", () => {
    expect(select("a1", { ...article, deleted: true }).kind).toBe("set-aside");
    expect(select("a1", { ...article, merged_into: "a2" }).kind).toBe(
      "set-aside",
    );
    expect(select("a1", { ...article, sourceURL: "" }).kind).toBe("set-aside");
  });

  it("waits for a proposal under review, which would write the name back", () => {
    expect(
      select("a1", {
        ...article,
        revisions: { has_unapproved: true, total: 2 },
      }).kind,
    ).toBe("awaiting-review");
  });

  it("carries the node's data into the revision, without its bookkeeping", () => {
    const selection = select("a1", {
      ...article,
      publishedDate: "2018-10-23",
      stats: { isApproved: true },
      revision_id: "r1",
      revisions: { has_unapproved: false, total: 1 },
      published: true,
      votes: {},
      nameChunksLower: ["swinoujscie"],
      content_changed_at: "2026-10-23T10:45:10.398Z",
    });
    expect(selection).toEqual({
      kind: "candidate",
      candidate: {
        id: "a1",
        name: STORED,
        sourceURL: article.sourceURL,
        revisionData: { ...article, publishedDate: "2018-10-23" },
      },
    });
  });
});
