// @vitest-environment node
/** The task tools over the copy of the list that a machine's sessions share,
 * against a stand-in for the ops database: it answers the REST calls they make
 * and counts the documents Firestore would bill. */
import * as fs from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { RestValue } from "../../scripts/mcp/firestore-reader";
import {
  connectTasks,
  decodeTask,
  encodeTask,
  restTaskStore,
  type TaskStoreOptions,
} from "../../scripts/mcp/ops-store";
import { taskAdd, taskUpdate } from "../../scripts/mcp/tasks";
import type { Task } from "../../shared/tasks";

vi.mock("node:fs", async (original) => ({ ...(await original<object>()) }));

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

const task = (id: string, fields: Partial<Task> = {}): Task => ({
  id,
  title: `Task ${id}`,
  body: "",
  kind: "action",
  who: "owner",
  status: "open",
  dependsOn: [],
  tags: [],
  links: [],
  branches: [],
  createdAt: "2026-09-28T08:00:00.000Z",
  updatedAt: "2026-09-28T08:00:00.000Z",
  createdBy: "agent",
  log: [],
  ...fields,
});

type Fields = Record<string, RestValue>;
type Stored = { name: string; fields: Fields; version: number };
type Filter = { field: { fieldPath: string }; op: string; value: RestValue };
type Write = {
  update: Stored;
  updateMask?: { fieldPaths: string[] };
  currentDocument: { exists: boolean };
};
type Call = {
  structuredQuery?: { where?: { fieldFilter: Filter } };
  documents?: string[];
  writes?: Write[];
  transaction?: string;
  readTime?: string;
};

const TASKS = "projects/koryta-pl/databases/agent-tasks/documents/tasks/";

/** Whether a document passes a filter: as in Firestore, never on a value of
 * another type. Times sort as text, the way they are written here. */
function passes({ fields }: Stored, filter?: Filter): boolean {
  if (!filter) return true;
  const stored = filter.field.fieldPath
    .split(".")
    .reduce<RestValue | undefined>(
      (value, key) => value?.mapValue?.fields?.[key],
      { mapValue: { fields } },
    );
  if (filter.op === "ARRAY_CONTAINS") {
    const wanted = filter.value.stringValue;
    return !!stored?.arrayValue?.values?.some((v) => v.stringValue === wanted);
  }
  const [type, wanted] = Object.entries(filter.value)[0]!;
  const value = stored?.[type as "stringValue"];
  return value !== undefined && value >= wanted!;
}

function opsDatabase(initial: Task[] = []) {
  let docs = new Map<string, Stored>();
  let version = 0;
  let clock = Date.parse("2027-01-02T10:00:00Z");
  let billed = 0;
  let meanwhile: (() => void) | undefined;
  let refuseQueries = false;
  /** The documents at each moment an answer has named. */
  const moments = new Map<string, Map<string, Stored>>();
  /** What each open transaction has read, as checks that it still holds. */
  const open = new Map<string, (() => boolean)[]>();

  const store = (name: string, fields: Fields) => {
    docs = new Map(docs).set(name, { name, fields, version: ++version });
  };
  const put = (t: Task) => store(TASKS + t.id, encodeTask(t));
  initial.forEach(put);

  function look(pick: () => Stored[], transaction?: string): Stored[] {
    const print = () =>
      pick()
        .map((doc) => `${doc.name}@${doc.version}`)
        .join();
    const before = print();
    if (transaction) open.get(transaction)!.push(() => print() === before);
    const found = pick();
    billed += Math.max(1, found.length);
    return found;
  }

  function answer(
    method: string,
    call: Call,
  ): { status?: number; body: unknown } {
    const refuse = (status: string, code = 409) => ({
      status: code,
      body: { error: { status, message: status } },
    });
    if (method === "beginTransaction") {
      const transaction = `tx${++version}`;
      open.set(transaction, []);
      return { body: { transaction } };
    }
    if (method === "rollback") return { body: {} };
    if (method === "batchGet") {
      const pick = () =>
        call.documents!.flatMap((name) => docs.get(name) ?? []);
      return {
        body: look(pick, call.transaction).map((found) => ({ found })),
      };
    }
    if (method === "commit") {
      meanwhile?.();
      meanwhile = undefined;
      const holds = (open.get(call.transaction!) ?? []).every((still) =>
        still(),
      );
      if (!holds) return refuse("ABORTED");
      for (const { update, currentDocument } of call.writes!) {
        if (docs.has(update.name) === currentDocument.exists) continue;
        return refuse(currentDocument.exists ? "NOT_FOUND" : "ALREADY_EXISTS");
      }
      for (const { update, updateMask } of call.writes!) {
        // With a mask the fields it does not name stay as they are.
        const stored = updateMask ? docs.get(update.name)!.fields : {};
        const kept = Object.entries(stored).filter(
          ([field]) => !updateMask!.fieldPaths.includes(field),
        );
        store(update.name, { ...Object.fromEntries(kept), ...update.fields });
      }
      return { body: {} };
    }
    // A moment to read at is one an earlier answer gave.
    if (call.readTime && !moments.has(call.readTime)) {
      return refuse("INVALID_ARGUMENT", 400);
    }
    const readTime =
      call.readTime ?? new Date(++clock).toISOString().replace("Z", "123Z");
    if (!call.readTime) moments.set(readTime, docs);
    const then = () => [...moments.get(readTime)!.values()];
    if (method === "runAggregationQuery") {
      billed += Math.max(1, Math.ceil(then().length / 1000));
      const tasks = { integerValue: String(then().length) };
      return { body: [{ result: { aggregateFields: { tasks } }, readTime }] };
    }
    const filter = call.structuredQuery!.where?.fieldFilter;
    if (filter && refuseQueries) return refuse("FAILED_PRECONDITION", 400);
    const current = () =>
      (call.transaction ? [...docs.values()] : then()).filter((doc) =>
        passes(doc, filter),
      );
    return {
      body: [
        ...look(current, call.transaction).map((document) => ({
          document,
          readTime,
        })),
        { readTime, done: true },
      ],
    };
  }

  return {
    fetch: (async (url: string, init: RequestInit) => {
      const call = JSON.parse(String(init.body)) as Call;
      const { status = 200, body } = answer(url.split(":").at(-1)!, call);
      return new Response(JSON.stringify(body), { status });
    }) as unknown as typeof globalThis.fetch,
    put,
    remove(id: string) {
      docs = new Map(docs);
      docs.delete(TASKS + id);
    },
    tasks: () => [...docs.values()].map(decodeTask),
    get: (id: string) => decodeTask(docs.get(TASKS + id)!),
    now: () => clock,
    iso: (ago = 0) => new Date(clock - ago).toISOString(),
    pass: (ms: number) => (clock += ms),
    /** What was billed since it was last asked. */
    billed() {
      const since = billed;
      billed = 0;
      return since;
    },
    /** A change that lands between the next transaction's read and commit. */
    meanwhile: (change: () => void) => (meanwhile = change),
    refuseQueries: () => (refuseQueries = true),
  };
}

let dir: string;
let copyFile: string;
beforeEach(() => {
  dir = fs.mkdtempSync(join(tmpdir(), "task-copy-"));
  copyFile = join(dir, "cache", "tasks.json");
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  fs.rmSync(dir, { recursive: true, force: true });
});

type Database = ReturnType<typeof opsDatabase>;

/** A session of this machine, which reads on every call unless told not to. */
const session = (db: Database, options: Partial<TaskStoreOptions> = {}) =>
  restTaskStore({
    origin: "https://firestore.test",
    token: async () => "t0k3n",
    source: "the test database",
    fetch: db.fetch,
    clock: db.now,
    ttl: 0,
    copyFile,
    ...options,
  });

const sorted = (tasks: Task[]) =>
  [...tasks].sort((a, b) => a.id.localeCompare(b.id));

const many = (count: number) =>
  Array.from({ length: count }, (_, i) => task(`t${i}`));

describe("the copy of the list", () => {
  it("leaves a new session only what has changed to read", async () => {
    const db = opsDatabase(many(1200));
    await session(db).list();
    expect(db.billed()).toBe(1200);

    db.pass(HOUR);
    db.put(task("t7", { title: "Renamed", updatedAt: db.iso() }));
    db.put(task("t8", { title: "Renamed too", updatedAt: db.iso() }));
    db.pass(HOUR);
    expect(sorted(await session(db).list())).toEqual(sorted(db.tasks()));
    // The two tasks, no merge checked, and the count of 1,200.
    expect(db.billed()).toBe(2 + 1 + 2);
    // The next one finds the two in the copy.
    await session(db).list();
    expect(db.billed()).toBe(1 + 1 + 2);
  });

  /** `t` as the check of main writes it, dated when that began. */
  const check = (db: Database, t: Task, ago = 0): Task => ({
    ...t,
    mergeCheck: {
      state: "open",
      branches: [],
      checkedAt: db.iso(ago),
      main: "8a5f46d5",
    },
  });

  it("has what the check of main wrote, which moves no date", async () => {
    const db = opsDatabase([
      task("merge-a", { kind: "merge", branches: ["a"] }),
    ]);
    await session(db).list();
    db.pass(2 * HOUR);
    db.put(check(db, db.get("merge-a")));
    const [listed] = await session(db).list();
    expect(listed!.mergeCheck).toMatchObject({ main: "8a5f46d5" });
  });

  it("keeps what this code does not know for a session that does", async () => {
    const newer = { ...task("t0"), board: { round: "r1" } };
    await session(opsDatabase([newer])).list();
    const copy = JSON.parse(fs.readFileSync(copyFile, "utf8"));
    expect(copy.docs[0].data.board).toEqual({ round: "r1" });
  });

  it("loses a task that was deleted", async () => {
    const db = opsDatabase(many(3));
    await session(db).list();
    db.remove("t1");
    const listed = await session(db).list();
    expect(listed.map((t) => t.id)).toEqual(["t0", "t2"]);
  });

  it("has a change stored after the read and dated before it", async () => {
    const merge = task("merge-a", { kind: "merge", branches: ["a"] });
    const db = opsDatabase([...many(3), merge]);
    await session(db).list();
    db.pass(MINUTE);
    const judged = db.iso(16 * MINUTE);
    db.put(task("t1", { title: "Judged before", updatedAt: judged }));
    db.put(check(db, merge, 16 * MINUTE));
    expect(sorted(await session(db).list())).toEqual(sorted(db.tasks()));
  });

  it("is read whole once a day, however often it is brought up to date", async () => {
    const db = opsDatabase(many(300));
    await session(db).list();
    // By hand, without its date: only a whole read can show it.
    db.put(task("t1", { title: "Changed by hand" }));
    db.billed();
    for (let hour = 1; hour < 24; hour++) {
      db.pass(HOUR);
      await session(db).list();
    }
    expect(db.billed()).toBeLessThan(300);
    db.pass(HOUR);
    expect(sorted(await session(db).list())).toEqual(sorted(db.tasks()));
  });

  it.each([1, 2, 3, 4, 5, 6])(
    "is the list as stored, whoever changes it (%i)",
    async (seed) => {
      let state = seed;
      /** A number below `n`, the same in every run. */
      const below = (n: number) => {
        state = (state * 48_271) % 2_147_483_647;
        return state % n;
      };
      const db = opsDatabase([
        ...many(30),
        ...["a", "b", "c"].map((b) =>
          task(`merge-${b}`, { kind: "merge", branches: [b] }),
        ),
      ]);
      const sessions = [session(db), session(db), session(db)];
      const any = <T>(list: readonly T[]) => list[below(list.length)]!;
      const now = () => db.iso();
      const writers: ((step: number) => unknown)[] = [
        // The page, or a session on older code: the whole document, its date
        // up to a quarter of an hour behind.
        (step) =>
          db.put({
            ...any(db.tasks()),
            title: `Changed ${step}`,
            updatedAt: db.iso(below(15 * MINUTE)),
          }),
        (step) => db.put(task(`new-${step}`, { updatedAt: now() })),
        // Filed with its own, old date.
        (step) => db.put(task(`import-${step}`)),
        // The check of main, which takes up to a quarter of an hour.
        () => {
          const took = below(15 * MINUTE);
          db.tasks()
            .filter((t) => t.kind === "merge")
            .forEach((t) => db.put(check(db, t, took)));
        },
        () => db.remove(any(db.tasks()).id),
        (step) =>
          taskAdd(any(sessions), { title: `Filed ${step}` }, "agent", now),
        (step) =>
          taskUpdate(
            any(sessions),
            { id: any(db.tasks()).id, patch: { note: `Seen ${step}.` } },
            "agent",
            now,
          ),
      ];
      for (let step = 0; step < 100; step++) {
        await any(writers)(step);
        db.pass(below(10 * MINUTE));
        expect(sorted(await any(sessions).list())).toEqual(sorted(db.tasks()));
      }
    },
  );

  type Copy = { wholeAt: number; readTime: string; docs: { id: string }[] };
  const edited = (edit: (copy: Copy) => unknown) => (text: string) => {
    const copy = JSON.parse(text) as Copy;
    edit(copy);
    return JSON.stringify(copy);
  };
  const ghost = { id: "gone", data: {} };
  it.each([
    ["is empty", () => ""],
    ["is cut short", (text: string) => text.slice(0, text.length / 2)],
    ["has another shape", () => '{"tasks":[]}'],
    ["has a task by name alone", edited((c) => (c.docs[5] = { id: "t5" }))],
    ["misses a task", edited((c) => c.docs.pop())],
    ["has a task that is gone", edited((c) => c.docs.push(ghost))],
    ["does not say when it was read", edited((c) => (c.readTime = "today"))],
    ["is from after now", edited((c) => (c.readTime = "2031-01-01T00:00:00Z"))],
    ["was last read whole a day ago", edited((c) => (c.wholeAt -= 24 * HOUR))],
    ["was read whole after now", edited((c) => (c.wholeAt += HOUR))],
  ])("is no copy when it %s", async (_what, damage) => {
    const db = opsDatabase(many(40));
    await session(db).list();
    fs.writeFileSync(copyFile, damage(fs.readFileSync(copyFile, "utf8")));
    // Changed by hand, without its date: only a whole read can show it.
    db.put(task("t3", { title: "Changed by hand" }));
    db.pass(MINUTE);
    expect(sorted(await session(db).list())).toEqual(sorted(db.tasks()));

    // And the next session has a copy to start from again.
    db.billed();
    expect(sorted(await session(db).list())).toEqual(sorted(db.tasks()));
    expect(db.billed()).toBeLessThan(5);
  });

  it("keeps the last copy when a new one is cut short", async () => {
    const db = opsDatabase(many(40));
    await session(db).list();
    const write = fs.writeFileSync;
    vi.spyOn(fs, "writeFileSync").mockImplementation((file, text, options) => {
      write(file, String(text).slice(0, 50), options);
      throw new Error("No space left on device");
    });
    db.put(task("t1", { title: "Changed", updatedAt: db.iso() }));
    expect(sorted(await session(db).list())).toEqual(sorted(db.tasks()));
    db.billed();
    expect(sorted(await session(db).list())).toEqual(sorted(db.tasks()));
    expect(db.billed()).toBeLessThan(5);
  });

  it("is not needed: without a place for it every read is whole", async () => {
    const db = opsDatabase(many(20));
    fs.writeFileSync(join(dir, "cache"), "a file, and no folder");
    for (const _ of [1, 2]) {
      expect(await session(db).list()).toHaveLength(20);
      expect(db.billed()).toBe(20);
    }
  });

  it("reads everything when it cannot ask what changed", async () => {
    const db = opsDatabase(many(20));
    await session(db).list();
    db.refuseQueries();
    db.put(task("t1", { title: "Changed", updatedAt: db.iso() }));
    expect(sorted(await session(db).list())).toEqual(sorted(db.tasks()));
  });

  it("is this user's alone, and never the emulator's list", async () => {
    vi.stubEnv("HOME", dir);
    const db = opsDatabase(many(2));
    const connection = {
      origin: "https://firestore.test",
      token: async () => "t0k3n",
      source: "the test database",
      fetch: db.fetch,
    };
    const file = join(dir, ".cache/koryta/agent-tasks.json");
    const emulator = { FIRESTORE_EMULATOR_HOST: "127.0.0.1:8080" };
    await connectTasks(emulator, connection).list();
    expect(fs.existsSync(file)).toBe(false);
    await connectTasks({}, connection).list();
    expect(fs.statSync(file).mode & 0o777).toBe(0o600);
  });
});

describe("a change beside other sessions", () => {
  const add = (db: Database, store = session(db), title = "Deploy the rules") =>
    taskAdd(store, { title }, "agent", () => db.iso());

  it("judges a new task by those filed since, reading no others", async () => {
    const db = opsDatabase(many(300));
    const mine = session(db, { ttl: MINUTE });
    await mine.list();
    db.billed();
    db.put(task("rules", { title: "Deploy rules", updatedAt: db.iso() }));
    expect(await add(db, mine)).toMatch(/^Not added.*\n- rules/);
    expect(db.billed()).toBe(1);
  });

  it("adds a thing once when two sessions file it at the same moment", async () => {
    const db = opsDatabase(many(300));
    await session(db).list();
    db.billed();
    const answers = await Promise.all([
      add(db, session(db), "Upload the company names"),
      add(db, session(db), "Upload all company names"),
    ]);
    expect(answers.filter((a) => a.startsWith("Added"))).toHaveLength(1);
    expect(answers.filter((a) => a.startsWith("Not added"))).toHaveLength(1);
    // Losing to the other one is no reason to read everything.
    expect(db.billed()).toBeLessThan(20);
  });

  it("finds an id that is taken without the copy knowing", async () => {
    const db = opsDatabase([task("gone"), ...many(5)]);
    await session(db).list();
    // As many tasks as the copy has, and none of them changed by its date.
    db.remove("gone");
    db.put(task("deploy-the-rules", { status: "done" }));
    expect(await add(db)).toContain("Added deploy-the-rules-2:");
  });

  it("answers with its own task before the next read", async () => {
    const db = opsDatabase(many(3));
    const mine = session(db, { ttl: MINUTE });
    await add(db, mine);
    db.billed();
    const ids = (await mine.list()).map((t) => t.id);
    expect(ids).toContain("deploy-the-rules");
    expect(db.billed()).toBe(0);
  });

  it("closes no loop when two sessions draw opposite arrows at once", async () => {
    const db = opsDatabase([task("a"), task("b"), ...many(300)]);
    await session(db).list();
    db.billed();
    const arrow = (id: string, dep: string) =>
      taskUpdate(
        session(db),
        { id, patch: { addDependsOn: [dep] } },
        "agent",
        () => db.iso(),
      );
    const [one, two] = await Promise.allSettled([
      arrow("a", "b"),
      arrow("b", "a"),
    ]);
    expect([one.status, two.status].sort()).toEqual(["fulfilled", "rejected"]);
    const refused = [one, two].find((r) => r.status === "rejected");
    expect(String(refused!.reason)).toMatch(/pętlę/);
    expect([...db.get("a").dependsOn, ...db.get("b").dependsOn]).toHaveLength(
      1,
    );
    expect(db.billed()).toBeLessThan(25);
  });

  it("writes over no change that the copy has not seen", async () => {
    const db = opsDatabase(many(3));
    const mine = session(db, { ttl: MINUTE });
    await mine.list();
    // By the owner, a moment before; the list still shows the old title.
    db.put({
      ...db.get("t1"),
      title: "The owner's words",
      updatedAt: db.iso(),
    });
    db.meanwhile(() => db.put({ ...db.get("t1"), body: "And his text" }));
    await taskUpdate(
      mine,
      { id: "t1", patch: { note: "Looked.", addDependsOn: ["t2"] } },
      "agent",
      () => db.iso(),
    );
    expect(db.get("t1")).toMatchObject({
      title: "The owner's words",
      body: "And his text",
      dependsOn: ["t2"],
    });
  });
});
