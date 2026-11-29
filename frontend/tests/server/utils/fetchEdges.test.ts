import { describe, it, expect, vi, beforeEach } from "vitest";
import { getFirestore } from "firebase-admin/firestore";
import { fetchEdges } from "../../../server/utils/fetch";

vi.hoisted(() => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  globalThis.createError = (err: any) => err;
  // server/utils/fetch.ts wraps a Nitro auto-import at module load.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  globalThis.defineCachedFunction = (fn: any) => fn;
});

vi.mock("firebase-admin/firestore", () => ({
  getFirestore: vi.fn(),
  Filter: { where: vi.fn(), or: vi.fn() },
}));

/** The edges collection holding `stored`, as `fetchEdges` reads it. */
function storing(stored: Record<string, unknown>[]) {
  vi.mocked(getFirestore).mockReturnValue({
    collection: () => ({
      get: async () => ({
        docs: stored.map((data, index) => ({
          id: `edge-${index}`,
          data: () => ({ ...data }),
        })),
      }),
    }),
  } as unknown as ReturnType<typeof getFirestore>);
}

const candidacy = {
  source: "person",
  target: "teryt1417",
  type: "election",
  position: "Rada powiatu",
  start_date: "2024-01-01",
  elected: true,
};

describe("a candidacy as the pages read it", () => {
  beforeEach(() => {
    vi.mocked(getFirestore).mockReset();
  });

  it("ends on its election's day", async () => {
    storing([candidacy]);

    const [edge] = await fetchEdges();

    expect(edge).toMatchObject({
      start_date: "2024-04-07",
      end_date: "2024-04-07",
    });
  });

  it("ends on the day the mandate it won ended", async () => {
    storing([
      {
        ...candidacy,
        end_date: "2024-06-04",
        end_reason: "zrzeczenie się mandatu",
      },
    ]);

    const [edge] = await fetchEdges();

    expect(edge).toMatchObject({
      start_date: "2024-04-07",
      end_date: "2024-06-04",
      end_reason: "zrzeczenie się mandatu",
    });
  });

  it("reads an end the edit form saved on the vote day as that day", async () => {
    storing([
      { ...candidacy, end_date: "2024-04-07" },
      {
        ...candidacy,
        position: "Sejm",
        start_date: "2023-10-15",
        end_date: "2023-10-15",
      },
    ]);

    const edges = await fetchEdges();

    expect(
      edges.map(({ start_date, end_date }) => [start_date, end_date]),
    ).toEqual([
      ["2024-04-07", "2024-04-07"],
      ["2023-10-15", "2023-10-15"],
    ]);
  });

  it("leaves a job's end as it was stored", async () => {
    storing([
      {
        source: "person",
        target: "company",
        type: "employed",
        start_date: "2020-01-01",
      },
    ]);

    const [edge] = await fetchEdges();

    expect(edge).toMatchObject({ start_date: "2020-01-01" });
    expect(edge!.end_date).toBeUndefined();
  });
});
