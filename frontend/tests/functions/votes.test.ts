import { beforeEach, describe, expect, it, vi } from "vitest";
import { onVoteWritten } from "../../functions/src/votes";

type Data = Record<string, unknown>;

/** Every document there is, by path. */
const documents = new Map<string, Data>();
/** What the trigger asked Firestore for, and what it wrote. */
const reads: string[] = [];
const writes: [string, Data][] = [];

const at = (data: Data | undefined, path: string): unknown =>
  path
    .split(".")
    .reduce<unknown>((value, key) => (value as Data | undefined)?.[key], data);

const db = {
  collection: (name: string) => ({
    doc: (id: string) => ({ path: `${name}/${id}` }),
    where: (field: string, _op: string, value: unknown) => ({
      path: `${name}?${field}=${value}`,
      docs: () =>
        [...documents]
          .filter(([path]) => path.startsWith(`${name}/`))
          .map(([, data]) => data)
          .filter((data) => at(data, field) === value)
          .map((data) => ({ data: () => data })),
    }),
  }),
  runTransaction: (body: (tx: unknown) => Promise<void>) =>
    body({
      get: async (asked: { path: string; docs?: () => unknown[] }) => {
        reads.push(asked.path);
        if (asked.docs) return { docs: asked.docs() };
        return {
          get: (field: string) => at(documents.get(asked.path), field),
        };
      },
      update: (ref: { path: string }, data: Data) =>
        writes.push([ref.path, data]),
    }),
};

vi.mock("firebase-functions/v2/firestore", () => ({
  // The handler itself, so a test can hand it an event.
  onDocumentWritten: (_options: unknown, handler: unknown) => handler,
}));
vi.mock("firebase-functions/logger", () => ({
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
}));
vi.mock("firebase-admin/app", () => ({
  getApps: () => [{}],
  initializeApp: vi.fn(),
}));
vi.mock("firebase-admin/firestore", () => ({ getFirestore: () => db }));

/** Fires the trigger for a write of `vote`, or for its deletion. */
async function fire(vote: Data, deleted = false) {
  const snapshot = (exists: boolean) => ({ exists, data: () => vote });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  await (onVoteWritten as any)({
    data: { before: snapshot(deleted), after: snapshot(!deleted) },
    params: { voteId: `${vote.nodeId}_${vote.userUid}` },
  });
}

const models = { "pipeline-publishable": 4, "pipeline-pagerank": 5 };

beforeEach(() => {
  documents.clear();
  reads.length = 0;
  writes.length = 0;
  documents.set("nodes/person", {
    stats: { votes: { interesting: 4, humanVoted: false, models } },
  });
});

describe("onVoteWritten", () => {
  it("counts a person's vote with the scores only the page holds", async () => {
    // No document of a model's is left to read them from.
    const vote = {
      nodeId: "person",
      userUid: "aB3xYz",
      categoryVotes: { interesting: 3 },
      updatedAt: "2026-12-23T10:00:00.000Z",
    };
    documents.set("votes/person_aB3xYz", vote);

    await fire(vote);

    expect(writes).toEqual([
      [
        "nodes/person",
        {
          "stats.votes": {
            interesting: 3 + 4,
            quality: 0,
            humanVoted: true,
            humanCount: 1,
            lastVotedAt: "2026-12-23T10:00:00.000Z",
            models,
          },
        },
      ],
    ]);
  });

  it("passes over a model's document, written or deleted", async () => {
    // The deletion is the one that matters: counted, it would take the scores
    // off every page whose documents the migration removes.
    const score = {
      nodeId: "person",
      userUid: "pipeline-pagerank",
      categoryVotes: { interesting: 1 },
    };

    await fire(score);
    await fire(score, true);

    expect(reads).toEqual([]);
    expect(writes).toEqual([]);
  });

  it("counts the votes on an extracted fact onto the fact", async () => {
    const vote = {
      extractionId: "fact",
      userUid: "aB3xYz",
      categoryVotes: { correct: -1 },
    };
    documents.set("extractions/fact", {
      stats: { votes: { humanVoted: false } },
    });
    documents.set("votes/fact_aB3xYz", vote);

    await fire(vote);

    expect(writes).toEqual([
      [
        "extractions/fact",
        {
          "stats.votes": {
            interesting: 0,
            quality: 0,
            correct: -1,
            humanVoted: true,
            humanCount: 1,
          },
        },
      ],
    ]);
  });
});
