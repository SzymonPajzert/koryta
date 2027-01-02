import { AsyncLocalStorage } from "node:async_hooks";
import { Readable } from "node:stream";
import { Firestore } from "@google-cloud/firestore";
import { describe, it, expect, vi, beforeAll, beforeEach } from "vitest";
import { instrumentFirestore } from "../../../server/utils/firestoreLogging";

const { info } = vi.hoisted(() => ({ info: vi.fn() }));
vi.mock("firebase-functions/logger", () => ({ logger: { info } }));

/** The request being answered, which Nitro's `useEvent` reads the same way. */
const request = new AsyncLocalStorage<string>();
vi.stubGlobal("useEvent", () => {
  const path = request.getStore();
  if (!path) throw new Error("no request");
  return { path, context: { matchedRoute: { path: path.split("?")[0] } } };
});

const at = { seconds: 0, nanos: 0 };

/** The SDK itself, with `answer` in place of the server: what it sends, a
 * document at a time, and a last message with none. */
let answer: () => Iterable<string>;
const db = new Firestore({ projectId: "demo" });
Object.assign(db, {
  initializeIfNeeded: async () => {},
  requestStream: async (
    _method: string,
    _bidirectional: boolean,
    { newTransaction }: { newTransaction?: object },
  ) =>
    Readable.from(
      (function* () {
        if (newTransaction) yield { transaction: Buffer.from("t") };
        for (const id of answer()) {
          const name = `projects/demo/databases/(default)/documents/nodes/${id}`;
          yield {
            document: { name, fields: {}, createTime: at, updateTime: at },
            readTime: at,
          };
        }
        yield { readTime: at };
      })(),
    ),
});

const people = () => db.collection("nodes").where("type", "==", "person");

/** What was logged, once anything was. */
async function logged() {
  await vi.waitFor(() => expect(info).toHaveBeenCalled());
  return info.mock.calls.map(([, entry]) => entry as Record<string, unknown>);
}

describe("firestoreLogging", () => {
  beforeAll(() => void instrumentFirestore(db));
  beforeEach(() => {
    info.mockClear();
    answer = () => ["a", "b", "c"];
  });

  it("logs a streamed query once, with the documents it yielded", async () => {
    const ids: string[] = [];
    for await (const doc of people().stream()) {
      ids.push((doc as unknown as { id: string }).id);
    }

    expect(ids).toEqual(["a", "b", "c"]);
    expect(await logged()).toEqual([
      expect.objectContaining({
        func: "query.stream",
        kind: "read",
        collection: "nodes",
        args: "type",
        size: 3,
        billed: 3,
      }),
    ]);
  });

  it("logs one that breaks off with what came before, and still throws", async () => {
    answer = function* () {
      yield "a";
      throw Object.assign(new Error("denied"), { code: 7 });
    };

    await expect(async () => {
      for await (const doc of people().stream()) void doc;
    }).rejects.toThrow("denied");
    expect(await logged()).toEqual([expect.objectContaining({ size: 1 })]);
  });

  it.each([
    ["query.get", () => people().get()],
    [
      "query.stream",
      async () => {
        for await (const doc of people().stream()) void doc;
      },
    ],
    [
      "tx.query.get",
      () => db.runTransaction((tx) => tx.get(people()), { readOnly: true }),
    ],
  ])("bills a %s that finds nothing for one read", async (func, ask) => {
    answer = () => [];

    await ask();

    expect(await logged()).toEqual([
      expect.objectContaining({ func, size: 0, billed: 1 }),
    ]);
  });

  it("bills an offset for the documents it skipped", async () => {
    await people().offset(10).limit(5).get();

    expect(await logged()).toEqual([
      expect.objectContaining({ size: 3, billed: 13 }),
    ]);
  });

  it("names the request that asked, not the one running at the end", async () => {
    const stream = request.run("/api/stats/computeNodes", () =>
      people().stream(),
    );
    await request.run("/api/nodes", async () => {
      for await (const doc of stream) void doc;
    });

    expect(await logged()).toEqual([
      expect.objectContaining({ eventPath: "/api/stats/computeNodes" }),
    ]);
  });

  it("keeps what a reader searched for out of the line", async () => {
    await request.run("/api/search?q=kowalski&limit=5", async () => {
      for await (const doc of people().stream()) void doc;
    });

    await logged();
    const line = JSON.stringify(info.mock.calls);
    expect(line).toContain("/api/search?q=[Filtered]&limit=5");
    expect(line).not.toContain("kowalski");
  });

  it("labels the metric with the route alone, and keeps its query beside", async () => {
    await request.run("/api/nodes?type=person&place=abc", async () => {
      for await (const doc of people().stream()) void doc;
    });

    expect(await logged()).toEqual([
      expect.objectContaining({
        path: "/api/nodes?type=person&place=abc",
        route: "/api/nodes?type=person&place=id",
        eventPath: "/api/nodes",
      }),
    ]);
  });

  it("leaves the documents nobody has read yet on the server", async () => {
    let sent = 0;
    answer = function* () {
      for (; sent < 1000; sent++) yield `doc${sent}`;
    };

    const stream = people().stream() as Readable;
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(sent).toBeGreaterThan(0);
    expect(sent).toBeLessThan(200);

    stream.destroy();
    expect(await logged()).toHaveLength(1);
  });
});
