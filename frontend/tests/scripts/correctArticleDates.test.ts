// @vitest-environment node
import { describe, it, expect, vi } from "vitest";
import { Timestamp } from "@google-cloud/firestore";
import {
  fromMap,
  judge,
  parseList,
  type Listed,
} from "../../scripts/migrate/correct-article-dates";

// Under test firebase-admin's lazy exports read as undefined.
vi.mock("firebase-admin/firestore", () => import("@google-cloud/firestore"));

const ADDED = "2026-08-29T22:18:45.642Z";
const PAGE = "2021-02-05T00:00:00.000Z";

const listed: Listed = {
  id: "a1",
  url: "https://example.pl/a",
  was: ADDED,
  date: PAGE,
};

const stamp = (iso: string) => Timestamp.fromDate(new Date(iso));

/** A date as `sanitizeFirestoreData` stored it. */
const apart = (iso: string) => {
  const { seconds, nanoseconds } = stamp(iso);
  return { _seconds: seconds, _nanoseconds: nanoseconds };
};

describe("fromMap", () => {
  it("gives a date taken apart its moment back", () => {
    const date = fromMap(apart(ADDED));
    expect(date).toBeInstanceOf(Timestamp);
    expect(date?.toDate().toISOString()).toBe(ADDED);
  });

  it("leaves every other value alone", () => {
    for (const value of [undefined, null, stamp(ADDED), ADDED, 1, {}]) {
      expect(fromMap(value)).toBeUndefined();
    }
  });
});

describe("parseList", () => {
  it("reads the articles by id", () => {
    const undated = { ...listed, id: "a2", was: null };
    const list = parseList(JSON.stringify([listed, undated]));
    expect([...list]).toEqual([
      ["a1", listed],
      ["a2", undated],
    ]);
  });

  it("refuses a list it cannot read whole", () => {
    const listing = (change: object) =>
      JSON.stringify([listed, { ...listed, id: "a2", ...change }]);
    for (const text of [
      "[",
      "{}",
      listing({ id: "a1" }),
      listing({ id: "" }),
      listing({ url: undefined }),
      listing({ was: undefined }),
      listing({ was: "wczoraj" }),
      listing({ date: null }),
      listing({ date: "2999-01-01T00:00:00.000Z" }),
    ]) {
      expect(() => parseList(text), text).toThrow();
    }
  });
});

describe("judge", () => {
  const article = {
    type: "article",
    sourceURL: listed.url,
    publishedDate: stamp(ADDED),
    revisions: { has_unapproved: false, total: 1 },
  };

  it("dates an article that shows the day it was added", () => {
    expect(judge(listed, article)).toBe("take");
    expect(judge(listed, { ...article, publishedDate: apart(ADDED) })).toBe(
      "take",
    );
  });

  it("dates an article that shows no date", () => {
    const { publishedDate: _, ...undated } = article;
    expect(judge({ ...listed, was: null }, undated)).toBe("take");
  });

  it("has nothing to do for an article dated so already", () => {
    const dated = { ...article, publishedDate: stamp(PAGE) };
    expect(judge(listed, dated)).toBe("done");
    expect(judge({ ...listed, was: null }, dated)).toBe("done");
  });

  it("leaves alone an article that shows another date by now", () => {
    const why = { leftAlone: "its date has changed" };
    const other = { ...article, publishedDate: stamp("2020-01-01T00:00:00Z") };
    expect(judge(listed, other)).toEqual(why);
    expect(judge({ ...listed, was: null }, other)).toEqual(why);
    expect(judge(listed, { ...article, publishedDate: "wczoraj" })).toEqual(
      why,
    );
    const { publishedDate: _, ...undated } = article;
    expect(judge(listed, undated)).toEqual(why);
  });

  it("leaves alone an article at another address by now", () => {
    expect(
      judge(listed, { ...article, sourceURL: "https://example.pl/b" }),
    ).toEqual({ leftAlone: "its address has changed" });
  });

  it("leaves alone an article with a proposal waiting", () => {
    expect(
      judge(listed, { ...article, revisions: { has_unapproved: true } }),
    ).toEqual({ leftAlone: "a proposal waits for review" });
  });

  it("leaves alone an article removed or merged away", () => {
    const why = { leftAlone: "no longer an article" };
    expect(judge(listed, undefined)).toEqual(why);
    expect(judge(listed, { ...article, deleted: true })).toEqual(why);
    expect(judge(listed, { ...article, merged_into: "a2" })).toEqual(why);
  });
});
