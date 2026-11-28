import { describe, it, expect, vi } from "vitest";
import {
  readSearchEntryCounts,
  searchEntryCounter,
  writeSearchEntryCounts,
} from "../../../server/utils/searchEntryStats";

/** The stats computeNodes writes on a published person. */
const published = (targetNodeIds: string[] = []) => ({
  isApproved: true,
  edges: { approved: { targetNodeIds } },
});

describe("searchEntryCounter", () => {
  it("counts published people by the parties stored on them", () => {
    const counter = searchEntryCounter({});
    counter.add({ parties: ["PiS"] }, published());
    // Stored the old way, as a map: still a PiS person to the table.
    counter.add({ parties: { "0": "PiS" } }, published());
    counter.add({ parties: ["PO", "Inne"] }, published());
    // A draft is no row of a logged out reader's table.
    counter.add({ parties: ["PiS"] }, { isApproved: false });
    // No entry on the menu to count it under.
    counter.add({ parties: ["Ruch Narodowy"] }, published());

    const { parties } = counter.counts();
    expect(parties).toMatchObject({ PiS: 2, PO: 1, Inne: 1, PSL: 0 });
    expect(parties).not.toHaveProperty("Ruch Narodowy");
  });

  it("counts a person once in each category their published ties reach", () => {
    const counter = searchEntryCounter({
      szpital: { categories: ["szpitale", "skarb-panstwa"] },
      // Stored the old way, as a map.
      szpital2: { categories: { "0": "szpitale" } },
      kolej: { categories: ["koleje"] },
      // Merged into another company, and left out of the table's filter.
      scalona: { categories: ["koleje"], deleted: true },
    });
    // Two hospitals, one person.
    counter.add({}, published(["szpital", "szpital2"]));
    counter.add({}, published(["kolej", "teryt1261"]));
    counter.add({}, published(["scalona"]));
    counter.add({}, { ...published(["kolej"]), isApproved: false });

    expect(counter.counts().categories).toMatchObject({
      szpitale: 1,
      "skarb-panstwa": 1,
      koleje: 1,
      energetyka: 0,
    });
  });
});

describe("the stored counts", () => {
  const store = () => {
    const doc = { get: vi.fn(), set: vi.fn() };
    const db = {
      collection: vi.fn(() => ({ doc: vi.fn(() => doc) })),
    } as unknown as FirebaseFirestore.Firestore;
    return { db, doc };
  };

  it("are read back as they were written", async () => {
    const { db, doc } = store();
    const counts = { parties: { PiS: 2 }, categories: { szpitale: 1 } };

    await writeSearchEntryCounts(db, counts, new Date("2026-11-29T03:00:00Z"));
    const written = doc.set.mock.calls[0]![0];
    expect(written).toEqual({
      type: "search_entry_people",
      ...counts,
      computedAt: "2026-11-29T03:00:00.000Z",
    });

    doc.get.mockResolvedValue({ data: () => written });
    expect(await readSearchEntryCounts(db)).toEqual(counts);
  });

  it("read as none before the first recount has stored any", async () => {
    const { db, doc } = store();
    doc.get.mockResolvedValue({ data: () => undefined });

    expect(await readSearchEntryCounts(db)).toBeNull();
  });
});
