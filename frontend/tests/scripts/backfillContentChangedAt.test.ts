import { describe, it, expect } from "vitest";
import { isBehind } from "../../scripts/migrate/archive/backfill-content-changed-at";

const CHANGED = "2026-12-01T10:00:00.000Z";
const BEFORE = "2026-10-24T14:08:20.000Z";

const newestRevision = (latest_time: string, has_unapproved = false) => ({
  latest_id: "rev",
  latest_time,
  total: 2,
  has_unapproved,
});

describe("isBehind", () => {
  it.each([
    ["its stored date is the change's", { content_changed_at: CHANGED }],
    [
      "an import changed it and left the stored date",
      { content_changed_at: BEFORE, revisions: newestRevision(CHANGED) },
    ],
    [
      "it was approved minutes after it was proposed",
      { revisions: newestRevision("2026-12-01T09:55:00.000Z") },
    ],
  ])("leaves a page where %s", (_what, page) => {
    expect(isBehind(page, CHANGED)).toBe(false);
  });

  it.each([
    ["nothing dates it", {}],
    [
      "nobody stamped a change to its relations",
      { content_changed_at: BEFORE, revisions: newestRevision(BEFORE) },
    ],
    [
      "it was approved days after it was proposed",
      { revisions: newestRevision("2026-11-27T10:00:00.000Z") },
    ],
    [
      "a waiting proposal hides the date of an import",
      {
        content_changed_at: BEFORE,
        revisions: newestRevision("2026-12-02T10:00:00.000Z", true),
      },
    ],
  ])("finds a page where %s", (_what, page) => {
    expect(isBehind(page, CHANGED)).toBe(true);
  });
});
