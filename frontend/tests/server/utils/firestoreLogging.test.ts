import { AsyncLocalStorage } from "node:async_hooks";
import { IncomingMessage, ServerResponse } from "node:http";
import { Socket } from "node:net";
import { Readable } from "node:stream";
import { Firestore } from "@google-cloud/firestore";
import { createApp, createRouter, eventHandler, toNodeListener } from "h3";
import { describe, it, expect, vi, beforeAll, beforeEach } from "vitest";
import plugin from "../../../server/plugins/firestore-logging";

const { info } = vi.hoisted(() => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  globalThis.defineNitroPlugin = (fn: any) => fn;
  return { info: vi.fn() };
});
vi.mock("firebase-functions/logger", () => ({ logger: { info } }));
vi.mock("firebase-admin/firestore", () => ({ getFirestore: () => db }));

/** The request being answered, which Nitro's `useEvent` reads the same way. */
const request = new AsyncLocalStorage<string>();
vi.stubGlobal("useEvent", () => {
  const originalUrl = request.getStore();
  if (!originalUrl) throw new Error("no request");
  // h3 decodes the path, and a question mark in it then starts the query.
  const path = originalUrl.replace(/^[^?]*/, decodeURIComponent);
  const matchedRoute = { path: path.split("?")[0] };
  return { path, node: { req: { originalUrl } }, context: { matchedRoute } };
});

const at = { seconds: 0, nanos: 0 };
let answer: () => Iterable<string>;

/** What the server sends: to a query the documents of `answer`, one at a time,
 * and a last message with none. */
function* sends(
  method: string,
  asked: { parent: string; newTransaction?: object; documents?: string[] },
) {
  if (asked.newTransaction) yield { transaction: Buffer.from("t") };
  if (method === "batchGetDocuments") {
    for (const missing of asked.documents!) yield { missing, readTime: at };
  } else if (method === "runAggregationQuery") {
    const aggregateFields = { aggregate_0: { integerValue: "2500" } };
    yield { result: { aggregateFields }, readTime: at };
  } else {
    for (const id of answer()) {
      const name = `${asked.parent}/nodes/${id}`;
      yield {
        document: { name, fields: {}, createTime: at, updateTime: at },
        readTime: at,
      };
    }
    yield { readTime: at };
  }
}

/** The SDK itself, with `sends` in place of the server. */
const database = (databaseId: string) =>
  Object.assign(new Firestore({ projectId: "demo", databaseId }), {
    initializeIfNeeded: async () => {},
    requestStream: async (
      method: string,
      _bidirectional: boolean,
      asked: Parameters<typeof sends>[1],
    ) => Object.assign(Readable.from(sends(method, asked)), { end() {} }),
    request: async (_method: string, { writes }: { writes: object[] }) => ({
      writeResults: writes.map(() => ({ updateTime: at })),
      status: writes.map(() => ({ code: 0 })),
      commitTime: at,
    }),
  });
const db = database("koryta-pl");

const people = (of: Firestore = db) =>
  of.collection("nodes").where("type", "==", "person");

/** What was logged, once it came to so many lines. */
async function logged(lines = 1) {
  await vi.waitFor(() =>
    expect(info.mock.calls.length).toBeGreaterThanOrEqual(lines),
  );
  return info.mock.calls.map(([, entry]) => entry as Record<string, unknown>);
}

/** An app wired as Nitro wires the site's: `useEvent` has the innermost
 * request, and a page asks the API in process, the error page too. */
const h3App = createApp({
  onError: async (_error, { node }) => {
    await ask("/api/nodes/of-the-error-page");
    node.res.end();
  },
});
const listener = toNodeListener(h3App);
async function ask(url: string, headers: Record<string, string> = {}) {
  const req = Object.assign(new IncomingMessage(new Socket()), {
    url,
    headers,
  });
  await listener(req, new ServerResponse(req));
}
h3App.use(
  createRouter()
    .get(
      "/osoba/:id",
      eventHandler(async ({ context }) => {
        await ask(`/api/nodes/${context.params!.id}?latest=true`);
        return "";
      }),
    )
    .get(
      "/api/nodes/:id",
      eventHandler(async () => {
        for await (const doc of people().stream()) void doc;
        return "";
      }),
    ),
);
const { handler } = h3App;
h3App.handler = (event) => request.run(event.path, () => handler(event));

describe("firestoreLogging", () => {
  beforeAll(() => (plugin as unknown as (nitro: unknown) => void)({ h3App }));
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
  ])("bills a %s that finds nothing for one read", async (func, run) => {
    answer = () => [];

    await run();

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

  it("logs what a BulkWriter wrote", async () => {
    const writer = db.bulkWriter();
    void writer.set(db.collection("nodes").doc("a"), { type: "person" });
    void writer.delete(db.collection("nodes").doc("b"));
    await writer.close();

    expect(await logged()).toEqual([
      expect.objectContaining({
        func: "batch.commit",
        kind: "write",
        collection: "nodes",
        size: 2,
      }),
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

  it("names the page being drawn, of several at once", async () => {
    const ids = ["jan", "anna", "piotr", "ewa"];
    await Promise.all(ids.map((id) => ask(`/osoba/${id}?utm_source=mail`)));

    const lines = await logged(ids.length);
    expect(
      Object.fromEntries(
        lines.map(({ path, page, eventPath }) => [path, { page, eventPath }]),
      ),
    ).toEqual(
      Object.fromEntries(
        ids.map((id) => [
          `/api/nodes/${id}?latest=true`,
          // `eventPath` is the metric's label, where each page would be a
          // series of its own.
          { page: `/osoba/${id}`, eventPath: `/api/nodes/${id}` },
        ]),
      ),
    );
  });

  it("names the route itself where the browser asked it", async () => {
    await ask("/api/nodes/jan?latest=true");

    expect(await logged()).toEqual([
      expect.objectContaining({ page: "/api/nodes/jan", signedIn: false }),
    ]);
  });

  it("names the page that failed while its error page is drawn", async () => {
    await ask("/nie-ma?utm_source=mail", { authorization: "Bearer t" });

    expect(await logged()).toEqual([
      expect.objectContaining({
        path: "/api/nodes/of-the-error-page",
        page: "/nie-ma",
        signedIn: true,
      }),
    ]);
  });

  it("names a page by what stands before an encoded question mark, too", async () => {
    await ask("/api/nodes/jan%3Fq=kowalski");

    expect(await logged()).toEqual([
      expect.objectContaining({ page: "/api/nodes/jan" }),
    ]);
  });

  it("says that a sign-in token came, and nothing of whose", async () => {
    await ask("/api/nodes/jan", { authorization: "Bearer jan-s-token" });

    expect(await logged()).toEqual([
      expect.objectContaining({ signedIn: true }),
    ]);
    expect(JSON.stringify(info.mock.calls)).not.toContain("jan-s-token");
  });

  it("names no page where no request came in", async () => {
    await people().get();

    const [line] = await logged();
    expect(line).not.toHaveProperty("page");
    expect(line).not.toHaveProperty("signedIn");
  });

  const ops = database("agent-tasks");
  const task = ops.collection("tasks").doc("a");
  it.each<[string, () => unknown]>([
    ["query.get", () => people(ops).get()],
    [
      "query.stream",
      async () => {
        for await (const doc of people(ops).stream()) void doc;
      },
    ],
    ["aggregate.get", () => people(ops).count().get()],
    ["doc.get", () => task.get()],
    ["getAll", () => ops.getAll(task, ops.collection("tasks").doc("b"))],
    [
      "tx.query.get",
      () => ops.runTransaction((tx) => tx.get(people(ops)), { readOnly: true }),
    ],
    [
      "tx.doc.get",
      () => ops.runTransaction((tx) => tx.get(task), { readOnly: true }),
    ],
    [
      "tx.getAll",
      () => ops.runTransaction((tx) => tx.getAll(task), { readOnly: true }),
    ],
    ["batch.commit", () => task.set({ status: "done" })],
  ])("says which database %s was of", async (func, run) => {
    await run();

    expect(await logged()).toEqual([
      expect.objectContaining({ func, database: "agent-tasks" }),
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

  it.each([
    ["/api/search%3Fq=jan%20kowalski", "/api/search%3Fq=[Filtered]"],
    [
      "/api/revisions/queue?author=kowalski&excludeAuthor=kowalski&limit=5",
      "/api/revisions/queue?author=[Filtered]&excludeAuthor=[Filtered]&limit=5",
    ],
    [
      "/api/mail/unsubscribe?u=kowalski&t=kowalski&k=callsToAction",
      "/api/mail/unsubscribe?u=[Filtered]&t=[Filtered]&k=callsToAction",
    ],
  ])("logs %s as %s", async (address, path) => {
    await request.run(address, () => people().get());

    expect(await logged()).toEqual([expect.objectContaining({ path })]);
    expect(JSON.stringify(info.mock.calls)).not.toContain("kowalski");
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
