// @vitest-environment node
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { QA_ITEMS } from "../../shared/qa";
import * as entries from "../../shared/qa/items";
import { QA_ORDER_BEFORE_SPLIT } from "../../shared/qa/orderBeforeSplit";
import {
  INDEX_FILE,
  entryIds,
  exportName,
  renderIndex,
} from "../../scripts/qa/entries";

describe("shared/qa/items", () => {
  it("lists every file, as `npm run qa:index` writes it", () => {
    expect(readFileSync(INDEX_FILE, "utf8")).toBe(renderIndex(entryIds()));
  });

  it("names each file after the id of its entry", () => {
    const byName = entries as Record<string, { id: string }>;
    for (const id of entryIds()) {
      expect(byName[exportName(id)]?.id, `${id}.ts`).toBe(id);
    }
    expect(QA_ITEMS).toHaveLength(entryIds().length);
  });

  it("leaves nothing of an entry as `npm run qa:new` writes it, empty", () => {
    for (const { id, title, description, steps } of QA_ITEMS) {
      expect(steps.length, id).toBeGreaterThan(0);
      for (const text of [title, description, ...steps]) {
        expect(text.trim(), id).not.toBe("");
      }
    }
  });

  // `historyDates` in server/utils/qaReleases.ts reads koryta.pl's rollouts
  // from before the release record off this order, so none of these entries
  // may go missing or move, and nothing newer may sit among them.
  it("keeps the single array's entries last, in its order", () => {
    const ids = QA_ITEMS.map((item) => item.id);
    expect(ids.slice(ids.length - QA_ORDER_BEFORE_SPLIT.length)).toEqual(
      QA_ORDER_BEFORE_SPLIT,
    );
  });

  it("puts the entries added since above them, by id", () => {
    const added = QA_ITEMS.slice(
      0,
      QA_ITEMS.length - QA_ORDER_BEFORE_SPLIT.length,
    ).map((item) => item.id);
    expect(added).toEqual([...added].sort());
  });
});
