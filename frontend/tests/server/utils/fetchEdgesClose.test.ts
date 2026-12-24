import { beforeEach, describe, expect, it, vi } from "vitest";
import { fetchEdgesClose } from "~~/server/utils/fetch";
import { getLocalGraph } from "~~/server/utils/localGraph";

const { asked } = vi.hoisted(() => {
  const nitro = globalThis as Record<string, unknown>;
  // server/utils/fetch.ts wraps a Nitro auto-import at module load.
  nitro.defineCachedFunction = (fn: unknown) => fn;
  nitro.createError = (err: unknown) => err;
  /** The ids each query for relations named. */
  return { asked: [] as string[][] };
});

/** Regions that own four hundred companies each, and nothing else. */
vi.mock("firebase-admin/firestore", () => {
  const owned = (region: string) =>
    Array.from({ length: 400 }, (_, i) => ({
      id: `${region}-${i}`,
      data: () => ({
        source: region,
        target: `${region}-c${i}`,
        type: "owns",
        published: true,
      }),
    }));
  const page = (id: string) => ({
    id,
    exists: true,
    data: () => ({
      name: id,
      type: id.includes("-") ? "place" : "region",
      published: true,
    }),
  });
  return {
    Filter: {},
    getFirestore: () => ({
      collection: () => ({
        doc: (id: string) => id,
        where: (end: string, _in: string, ids: string[]) => ({
          get: async () => {
            asked.push(ids);
            return { docs: end === "source" ? ids.flatMap(owned) : [] };
          },
        }),
      }),
      getAll: async (...ids: string[]) => ids.map(page),
    }),
  };
});

const regions = (count: number) =>
  Array.from({ length: count }, (_, i) => `r${i}`);

beforeEach(() => {
  asked.length = 0;
});

describe("fetchEdgesClose", () => {
  it("stops between two thirties once it holds more than it may", async () => {
    // Two queries for every thirty.
    expect(await fetchEdgesClose(regions(90))).toHaveLength(36_000);
    expect(asked).toHaveLength(6);

    asked.length = 0;
    await expect(fetchEdgesClose(regions(90), 20_000)).rejects.toMatchObject({
      statusCode: 400,
    });
    expect(asked).toHaveLength(4);
  });

  it("reads ten thousand for one request to the graph, and no more", async () => {
    const graphOf = ([first, ...others]: string[]) =>
      getLocalGraph(first!, false, 1, [], others);

    expect((await graphOf(regions(25))).edges).toHaveLength(10_000);

    asked.length = 0;
    await expect(graphOf(regions(90))).rejects.toMatchObject({
      statusCode: 400,
    });
    expect(asked).toHaveLength(2);
  });
});
