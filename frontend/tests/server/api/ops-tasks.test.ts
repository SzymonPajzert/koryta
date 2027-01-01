import { describe, it, expect, vi, beforeEach } from "vitest";
import listHandler from "../../../server/api/ops/tasks/list.get";
import readHandler from "../../../server/api/ops/tasks/read.get";
import wordsHandler from "../../../server/api/ops/tasks/words.get";
import createHandler from "../../../server/api/ops/tasks/create.post";
import updateHandler from "../../../server/api/ops/tasks/update.post";
import { requireOwner } from "../../../server/utils/auth";

const { mockGetFirestore, docs, Timestamp } = vi.hoisted(() => {
  (globalThis as Record<string, unknown>).createError = (opts: {
    statusCode: number;
    message?: string;
  }) => Object.assign(new Error(opts.message), opts);
  /** Enough of Firestore's Timestamp for the routes to tell one apart. */
  class Timestamp {
    constructor(readonly millis: number) {}
    static fromDate(date: Date) {
      return new Timestamp(date.getTime());
    }
    toDate() {
      return new Date(this.millis);
    }
  }
  return {
    Timestamp,
    mockGetFirestore: vi.fn(),
    /** The `tasks` collection, by document id. */
    docs: new Map<string, Record<string, unknown>>(),
  };
});

vi.mock("h3", async (importOriginal) => {
  const actual = await importOriginal<typeof import("h3")>();
  return {
    ...actual,
    defineEventHandler: (fn: unknown) => fn,
    readValidatedBody: async (
      event: { body: unknown },
      parser: (b: unknown) => unknown,
    ) => parser(event.body),
    getValidatedQuery: async (
      event: { query: unknown },
      parser: (q: unknown) => unknown,
    ) => parser(event.query),
  };
});

vi.mock("~~/server/utils/auth", () => ({
  requireOwner: vi.fn(),
}));

vi.mock("firebase-admin/firestore", () => ({
  Timestamp,
  getFirestore: mockGetFirestore,
}));

/** The part of Firestore the routes use, over `docs`: reading the whole
 * collection, or one field of it, and one document; and a transaction that
 * reads it and creates or sets one document. Writes land when the transaction
 * function returns, as they do. */
function fakeDb() {
  const document = (id: string, data?: Record<string, unknown>) => ({
    id,
    data: () => data,
  });
  const snapshot = (only?: string) => ({
    docs: [...docs].map(([id, data]) =>
      document(id, only ? { [only]: data[only] } : data),
    ),
  });
  const collection = {
    get: async () => snapshot(),
    select: (field: string) => ({ get: async () => snapshot(field) }),
    doc: (id: string) => ({ id, get: async () => document(id, docs.get(id)) }),
  };
  return {
    collection: vi.fn(() => collection),
    runTransaction: vi.fn(async (fn: (tx: unknown) => Promise<unknown>) => {
      const writes: [string, Record<string, unknown>, boolean][] = [];
      const result = await fn({
        get: async () => snapshot(),
        create: (ref: { id: string }, data: Record<string, unknown>) =>
          writes.push([ref.id, data, true]),
        set: (ref: { id: string }, data: Record<string, unknown>) =>
          writes.push([ref.id, data, false]),
      });
      for (const [id, data, create] of writes) {
        if (create && docs.has(id)) throw new Error("ALREADY_EXISTS");
        docs.set(id, data);
      }
      return result;
    }),
  };
}

const call = (handler: unknown, body?: unknown, query?: unknown) =>
  (handler as (event: unknown) => Promise<Record<string, unknown>>)({
    body,
    query,
  });

const at = (iso: string) => Timestamp.fromDate(new Date(iso));

function stored(id: string, fields: Record<string, unknown> = {}) {
  docs.set(id, {
    title: `Task ${id}`,
    body: "",
    kind: "action",
    who: "owner",
    status: "open",
    dependsOn: [],
    tags: [],
    links: [],
    branches: [],
    createdAt: at("2026-09-28T08:00:00Z"),
    updatedAt: at("2026-09-28T08:00:00Z"),
    createdBy: "agent:bridge-cse_01",
    log: [],
    ...fields,
  });
}

describe("/api/ops/tasks", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    docs.clear();
    vi.mocked(requireOwner).mockResolvedValue({ uid: "owner" } as never);
    mockGetFirestore.mockImplementation(() => fakeDb());
  });

  it("refuses anybody but the owner before reading anything", async () => {
    vi.mocked(requireOwner).mockRejectedValue(
      Object.assign(new Error("no"), { statusCode: 403 }),
    );
    for (const [handler, body] of [
      [listHandler, undefined],
      [readHandler, undefined],
      [wordsHandler, undefined],
      [createHandler, { title: "x" }],
      [updateHandler, { id: "x", patch: { status: "done" } }],
    ] as const) {
      await expect(call(handler, body)).rejects.toMatchObject({
        statusCode: 403,
      });
    }
    expect(mockGetFirestore).not.toHaveBeenCalled();
  });

  it("lists the tasks from the agent-tasks database, times as ISO strings", async () => {
    stored("merge-x");
    const { tasks } = await call(listHandler);
    expect(mockGetFirestore).toHaveBeenCalledWith("agent-tasks");
    expect(tasks).toEqual([
      expect.objectContaining({
        id: "merge-x",
        createdAt: "2026-09-28T08:00:00.000Z",
      }),
    ]);
  });

  it("lists them without their texts and histories", async () => {
    stored("merge-x", {
      body: "The whole story.",
      log: [{ at: at("2026-09-28T09:00:00Z"), by: "owner", text: "Hi." }],
    });
    const { tasks } = await call(listHandler);
    const [listed] = tasks as Record<string, unknown>[];
    expect(listed).toMatchObject({ id: "merge-x", title: "Task merge-x" });
    expect(listed).not.toHaveProperty("body");
    expect(listed).not.toHaveProperty("log");
  });

  it("gives one task whole, its history's times as ISO strings", async () => {
    stored("other");
    stored("merge-x", {
      body: "The whole story.",
      log: [{ at: at("2026-09-28T09:00:00Z"), by: "owner", text: "Hi." }],
    });
    const { task } = await call(readHandler, undefined, { id: "merge-x" });
    expect(task).toMatchObject({
      id: "merge-x",
      title: "Task merge-x",
      body: "The whole story.",
      log: [{ at: "2026-09-28T09:00:00.000Z", by: "owner", text: "Hi." }],
    });
  });

  it("answers 404 for reading a task that is not there", async () => {
    await expect(
      call(readHandler, undefined, { id: "nope" }),
    ).rejects.toMatchObject({
      statusCode: 404,
      message: expect.stringMatching(/nope/),
    });
  });

  it("gives the search the words of every text, folded, each once", async () => {
    stored("leak", {
      body: "Spółka wodociągowa: wodociągi, wodociągi!",
      status: "done",
    });
    stored("bare", { body: undefined });
    const { words } = await call(wordsHandler);
    expect(words).toEqual({
      leak: "spolka wodociagowa wodociagi",
      bare: "",
    });
  });

  it("adds a task as the owner, under an id made from its title", async () => {
    stored("merge-x");
    const { task } = await call(createHandler, {
      title: "Deploy the rules",
      dependsOn: ["merge-x"],
    });
    expect(task).toMatchObject({
      id: "deploy-the-rules",
      createdBy: "owner",
      dependsOn: ["merge-x"],
    });
    const doc = docs.get("deploy-the-rules")!;
    expect(doc.createdAt).toBeInstanceOf(Timestamp);
    expect(doc.id).toBeUndefined();
  });

  it("refuses a dependency on a task that does not exist", async () => {
    await expect(
      call(createHandler, { title: "Later", dependsOn: ["nope"] }),
    ).rejects.toMatchObject({
      statusCode: 400,
      message: expect.stringMatching(/nope/),
    });
    expect(docs.size).toBe(0);
  });

  it("closes a task, stamping when", async () => {
    stored("merge-x");
    const { task } = await call(updateHandler, {
      id: "merge-x",
      patch: { status: "done" },
    });
    expect(task).toMatchObject({
      status: "done",
      closedAt: expect.any(String),
    });
    expect(docs.get("merge-x")!.closedAt).toBeInstanceOf(Timestamp);
    expect((docs.get("merge-x")!.log as unknown[]).length).toBe(1);
  });

  it("refuses a dependency that would close a loop, and leaves the task", async () => {
    stored("a");
    stored("b", { dependsOn: ["a"] });
    await expect(
      call(updateHandler, { id: "a", patch: { addDependsOn: ["b"] } }),
    ).rejects.toMatchObject({
      statusCode: 400,
      message: expect.stringMatching(/a → b → a/),
    });
    expect(docs.get("a")!.dependsOn).toEqual([]);
  });

  it("picks an answer, and closes the decision with the last task after it", async () => {
    const options = [
      { key: "A", title: "Move them" },
      { key: "B", title: "Take them over" },
    ];
    stored("decide", { kind: "decision", options, question: "How?" });
    stored("merge-a", { dependsOn: ["decide"] });
    const picked = await call(updateHandler, {
      id: "decide",
      patch: { pick: "A" },
    });
    expect(picked.task).toMatchObject({
      status: "doing",
      picked: { key: "A", by: "owner", at: expect.any(String) },
    });
    expect(picked.also).toEqual([]);
    // Stored as a Timestamp, like the history's times, and read back.
    const pick = docs.get("decide")!.picked as { at: unknown };
    expect(pick.at).toBeInstanceOf(Timestamp);
    const { tasks } = await call(listHandler);
    const listed = (tasks as { id: string; picked?: { at: string } }[]).find(
      (t) => t.id === "decide",
    );
    expect(listed!.picked!.at).toBe(
      (picked.task as { picked: { at: string } }).picked.at,
    );

    const closed = await call(updateHandler, {
      id: "merge-a",
      patch: { status: "done" },
    });
    expect(closed.also).toMatchObject([{ id: "decide", status: "done" }]);
    expect(docs.get("decide")!.status).toBe("done");
  });

  it("refuses a merge with no branch", async () => {
    await expect(
      call(createHandler, { title: "Merge it", kind: "merge" }),
    ).rejects.toMatchObject({
      statusCode: 400,
      message: expect.stringMatching(/gałęzi/),
    });
    expect(docs.size).toBe(0);
  });

  it("answers 404 for a task that is not there", async () => {
    await expect(
      call(updateHandler, { id: "nope", patch: { note: "x" } }),
    ).rejects.toMatchObject({ statusCode: 404 });
  });

  it("sets a priority as the owner, and takes it away again", async () => {
    stored("leak", {
      priority: "high",
      prioritySetBy: "agent:bridge-cse_01",
    });
    // Lowering an agent's level, raising it, any of it: the owner may.
    const { task } = await call(updateHandler, {
      id: "leak",
      patch: { priority: "urgent" },
    });
    expect(task).toMatchObject({ priority: "urgent", prioritySetBy: "owner" });
    expect(docs.get("leak")).toMatchObject({
      priority: "urgent",
      prioritySetBy: "owner",
    });

    await call(updateHandler, { id: "leak", patch: { priority: "normal" } });
    expect(docs.get("leak")!.priority).toBeUndefined();
    expect(docs.get("leak")!.prioritySetBy).toBeUndefined();
    expect(
      (docs.get("leak")!.log as { text: string }[]).map((e) => e.text),
    ).toEqual(["Priorytet: ważny → pilny.", "Priorytet: pilny → zwykły."]);
  });

  it("lists a priority an older writer dropped, from the history", async () => {
    // Written back by code from before priorities: no field, the history kept.
    stored("leak", {
      log: [
        {
          at: at("2026-09-28T09:00:00Z"),
          by: "owner",
          text: "Priorytet: zwykły → pilny.",
        },
      ],
    });
    const { tasks } = await call(listHandler);
    expect(tasks).toEqual([
      expect.objectContaining({ priority: "urgent", prioritySetBy: "owner" }),
    ]);
  });
});
