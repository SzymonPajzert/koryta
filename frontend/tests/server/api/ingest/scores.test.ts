import { beforeEach, describe, expect, it, vi } from "vitest";
import handler from "../../../../server/api/ingest/scores.post";
import type { ScoresIngestResult } from "../../../../server/api/ingest/scores.post";

type Data = Record<string, unknown>;

const { body, user, pages, votes, votesRead } = vi.hoisted(() => {
  const globals = globalThis as Record<string, unknown>;
  globals.createError = (error: unknown) => error;
  globals.defineEventHandler = (fn: unknown) => fn;
  const body = { sent: undefined as unknown };
  globals.readValidatedBody = async (
    _event: unknown,
    parse: (raw: unknown) => unknown,
  ) => parse(body.sent);
  return {
    body,
    user: { uid: "pipeline-people-import", datascience: true },
    /** `stats.votes` of each page there is, by its id. */
    pages: new Map<string, Record<string, unknown> | undefined>(),
    votes: [] as Record<string, unknown>[],
    /** The pages whose votes were asked for. */
    votesRead: [] as string[],
  };
});

vi.mock("firebase-admin/app", () => ({ getApp: () => ({}) }));
// `requireDatascience` is left real; only the token lookup is faked.
vi.mock("../../../../server/utils/auth", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../../server/utils/auth")>()),
  getUser: vi.fn(async () => user),
}));
vi.mock("firebase-admin/firestore", () => {
  const tx = {
    getAll: async (page: { id: string }) => [
      {
        exists: pages.has(page.id),
        get: (path: string) =>
          path
            .split(".")
            .reduce<unknown>(
              (value, key) => (value as Data | undefined)?.[key],
              { stats: { votes: pages.get(page.id) } },
            ),
      },
    ],
    get: async (query: { nodeId: string }) => {
      votesRead.push(query.nodeId);
      return {
        docs: votes
          .filter((vote) => vote.nodeId === query.nodeId)
          .map((vote) => ({ data: () => vote })),
      };
    },
    update: (page: { id: string }, data: Data) =>
      pages.set(page.id, data["stats.votes"] as Data),
  };
  return {
    getFirestore: () => ({
      collection: () => ({
        doc: (id: string) => ({ id }),
        where: (_field: string, _op: string, nodeId: string) => ({ nodeId }),
      }),
      runTransaction: (run: (t: typeof tx) => unknown) => run(tx),
    }),
  };
});

async function send(
  model: string,
  scores: Record<string, number | null>,
): Promise<ScoresIngestResult> {
  body.sent = {
    model,
    scores: Object.entries(scores).map(([nodeId, score]) => ({
      nodeId,
      score,
    })),
  };
  return (handler as unknown as (event: unknown) => Promise<never>)({});
}

beforeEach(() => {
  pages.clear();
  votes.length = 0;
  votesRead.length = 0;
  user.datascience = true;
});

describe("POST /api/ingest/scores", () => {
  it("puts a model's score on the page, beside the other models'", async () => {
    // A page created since the last recount has no aggregate at all.
    pages.set("new", undefined);
    pages.set("scored", {
      interesting: 5,
      quality: 0,
      humanVoted: false,
      models: { "pipeline-pagerank": 5 },
    });

    const result = await send("pipeline-publishable", { new: 3, scored: 2 });

    expect(result).toEqual({
      written: 2,
      retracted: 0,
      unchanged: 0,
      missing: [],
    });
    expect(pages.get("new")).toEqual({
      interesting: 3,
      quality: 0,
      humanVoted: false,
      models: { "pipeline-publishable": 3 },
    });
    // The publication chance is the models' part of the total.
    expect(pages.get("scored")).toEqual({
      interesting: 2,
      quality: 0,
      humanVoted: false,
      models: { "pipeline-pagerank": 5, "pipeline-publishable": 2 },
    });
    expect(votesRead).toEqual([]);
  });

  it("counts the votes people cast on the page into its total", async () => {
    pages.set("voted", {
      interesting: 3 + 1,
      quality: 0,
      humanVoted: true,
      humanCount: 1,
      models: { pipeline: 1 },
    });
    votes.push({
      nodeId: "voted",
      userUid: "aB3xYz",
      categoryVotes: { interesting: 3 },
      updatedAt: "2026-12-23T10:00:00.000Z",
    });

    await send("pipeline", { voted: 4 });

    expect(pages.get("voted")).toEqual({
      interesting: 3 + 4,
      quality: 0,
      humanVoted: true,
      humanCount: 1,
      lastVotedAt: "2026-12-23T10:00:00.000Z",
      models: { pipeline: 4 },
    });
  });

  it("takes a score off, and the models with the last of them", async () => {
    pages.set("page", {
      interesting: 4,
      quality: 0,
      humanVoted: false,
      models: { pipeline: 1, "pipeline-turnover": 4 },
    });

    expect(await send("pipeline-turnover", { page: null })).toMatchObject({
      written: 0,
      retracted: 1,
    });
    expect(pages.get("page")).toMatchObject({
      interesting: 1,
      models: { pipeline: 1 },
    });

    await send("pipeline", { page: null });
    expect(pages.get("page")).toEqual({
      interesting: 0,
      quality: 0,
      humanVoted: false,
    });
  });

  it("says which pages it left as they were, and which are not there", async () => {
    const same = { interesting: 2, models: { pipeline: 2 } };
    const bare = { interesting: 0 };
    pages.set("same", same);
    pages.set("bare", bare);

    expect(await send("pipeline", { same: 2, bare: null, gone: 3 })).toEqual({
      written: 0,
      retracted: 0,
      unchanged: 2,
      missing: ["gone"],
    });
    expect(pages.get("same")).toBe(same);
    expect(pages.get("bare")).toBe(bare);
  });

  it("refuses anybody outside the datascience group", async () => {
    user.datascience = false;
    pages.set("page", undefined);

    await expect(send("pipeline", { page: 3 })).rejects.toMatchObject({
      statusCode: 403,
    });
    expect(pages.get("page")).toBeUndefined();
  });

  it("refuses a uid that reads as a person's, and a score off the scale", async () => {
    pages.set("page", undefined);

    await expect(send("aB3xYz", { page: 3 })).rejects.toThrow("scoring model");
    await expect(send("pipeline", { page: 6 })).rejects.toThrow();
    await expect(send("pipeline", { page: 0 })).rejects.toThrow();
    await expect(send("pipeline", { "a/b": 3 })).rejects.toThrow();
    expect(pages.get("page")).toBeUndefined();
  });
});
