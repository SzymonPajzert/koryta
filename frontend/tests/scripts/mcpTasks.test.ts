// @vitest-environment node
import { describe, it, expect, vi } from "vitest";
import {
  connectTasks,
  decodeTask,
  encodeTask,
  listTtl,
  restTaskStore,
  type TaskStore,
  type TaskStoreOptions,
  type TaskWrites,
} from "../../scripts/mcp/ops-store";
import {
  agentActor,
  taskAdd,
  taskGet,
  taskIdFrom,
  taskUpdate,
  tasksList,
} from "../../scripts/mcp/tasks";
import type { Task } from "../../shared/tasks";

const T0 = "2026-09-28T08:00:00.000Z";
const T1 = "2026-09-28T09:00:00.000Z";
const now = () => T1;

function task(id: string, fields: Partial<Task> = {}): Task {
  return {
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
    createdAt: T0,
    updatedAt: T0,
    createdBy: "agent",
    log: [],
    ...fields,
  };
}

/** A store in memory that commits a transaction the way Firestore does: only
 * when nothing it read has changed since, and otherwise runs it again on a
 * fresh read. `interfereOnce` lands another writer's change between a
 * transaction's read and its commit; `transactions` counts each kind. */
function memoryStore(initial: Task[] = []) {
  const docs = new Map<string, { task: Task; version: number }>(
    initial.map((t) => [t.id, { task: t, version: 0 }]),
  );
  let version = 0;
  let interfere: (() => void) | undefined;
  const transactions = { wholeList: 0, byIds: 0 };
  const put = (t: Task) => docs.set(t.id, { task: t, version: ++version });
  const all = () => [...docs.values()].map((d) => structuredClone(d.task));

  /** `work` records the version of each task it reads in `seen`. */
  async function transact<T>(
    work: (
      seen: Map<string, number | undefined>,
      writes: TaskWrites,
    ) => Promise<T>,
    wholeList: boolean,
  ): Promise<T> {
    for (let tries = 0; tries < 5; tries++) {
      const seen = new Map<string, number | undefined>();
      const queued: Task[] = [];
      const result = await work(seen, {
        create: (t) => queued.push(t),
        replace: (t) => queued.push(t),
      });
      interfere?.();
      interfere = undefined;
      const changed =
        (wholeList && docs.size !== seen.size) ||
        [...seen].some(([id, v]) => docs.get(id)?.version !== v);
      if (changed) continue;
      queued.forEach(put);
      return result;
    }
    throw new Error("kept changing");
  }

  const store: TaskStore = {
    source: "memory",
    list: async () => all(),
    async create(t) {
      if (docs.has(t.id)) return false;
      put(t);
      return true;
    },
    transaction(work) {
      transactions.wholeList++;
      return transact(async (seen, writes) => {
        for (const [id, d] of docs) seen.set(id, d.version);
        return work(all(), writes);
      }, true);
    },
    transactionToAdd: (work) => store.transaction(work),
    transactionByIds(work) {
      transactions.byIds++;
      return transact(async (seen, writes) => {
        const read = async (ids: readonly string[]) =>
          ids.flatMap((id) => {
            const d = docs.get(id);
            seen.set(id, d?.version);
            return d ? [structuredClone(d.task)] : [];
          });
        const waitingOn = (ids: readonly string[]) =>
          read(
            all()
              .filter((t) => t.dependsOn.some((dep) => ids.includes(dep)))
              .map((t) => t.id),
          );
        return work(read, writes, waitingOn);
      }, false);
    },
  };
  return {
    store,
    docs,
    transactions,
    interfereOnce: (fn: () => void) => (interfere = fn),
    bump: (id: string, fields: Partial<Task>) =>
      put({ ...docs.get(id)!.task, ...fields }),
    put,
  };
}

describe("tasksList", () => {
  it("lists tasks on the page's lists, with what they wait on", async () => {
    const { store } = memoryStore([
      task("merge-x", { title: "Merge x", branches: ["x"] }),
      task("deploy-x", { title: "Deploy x", dependsOn: ["merge-x"] }),
      task("fix-y", { who: "agent", kind: "task", tags: ["frontend"] }),
      task("idea", { kind: "idea" }),
      task("gone", { status: "done" }),
    ]);
    const text = await tasksList(store);
    expect(text).toContain(
      "Open: goals 0, ready for the owner 1, ready for an agent 1, blocked 1, ideas 1, parked 0. Closed: 1.",
    );
    expect(text).toContain(
      "- merge-x · action/owner · Merge x - then: deploy-x",
    );
    expect(text).toContain(
      "- deploy-x · action/owner · Deploy x - waits on: merge-x",
    );
    expect(text).not.toContain("gone");

    const filtered = await tasksList(store, { view: "all", tag: "frontend" });
    expect(filtered).toContain("fix-y");
    expect(filtered).not.toContain("merge-x");
    expect(filtered).toContain("Showing only tag frontend.");
  });
});

describe("goals", () => {
  const goalStore = () =>
    memoryStore([
      task("merge-x", { status: "done" }),
      task("deploy-x", { dependsOn: ["merge-x"] }),
      task("elsewhere"),
      task("x-live", {
        title: "X live",
        kind: "goal",
        dependsOn: ["deploy-x"],
      }),
    ]).store;

  it("lists a goal on its own list, with how far it has got", async () => {
    const text = await tasksList(goalStore());
    expect(text).toContain("## Goals - where the tasks lead: 1");
    expect(text).toContain(
      "- x-live · goal/owner · X live - 1 of 2 tasks leading to it closed - waits on: deploy-x",
    );
  });

  it("narrows the list to a goal and what leads to it", async () => {
    const text = await tasksList(goalStore(), {
      view: "all",
      goal: "https://koryta.pl/admin/zadania#t-x-live",
    });
    expect(text).toContain("deploy-x");
    expect(text).toContain("merge-x");
    expect(text).not.toContain("elsewhere");
    expect(text).toContain("Showing only goal x-live and what leads to it.");
  });

  it("gives a goal's progress with the whole goal", async () => {
    const answer = JSON.parse(await taskGet(goalStore(), ["x-live"]));
    expect(answer.tasks[0].goalProgress).toEqual({ closed: 1, total: 2 });
  });
});

describe("taskGet", () => {
  it("answers whole tasks by id or link", async () => {
    const { store } = memoryStore([task("a"), task("b", { dependsOn: ["a"] })]);
    const answer = JSON.parse(
      await taskGet(store, ["https://koryta.pl/admin/zadania#t-b", "nope"]),
    );
    expect(answer.tasks).toHaveLength(1);
    expect(answer.tasks[0]).toMatchObject({
      id: "b",
      readiness: "blocked",
      link: "https://koryta.pl/admin/zadania#t-b",
      waitsOn: [{ id: "a", readiness: "ready" }],
    });
    expect(answer.notFound).toEqual(["nope"]);
  });
});

describe("taskAdd", () => {
  it("adds a task under an id made from its title", async () => {
    const { store, docs } = memoryStore([task("merge-x")]);
    const text = await taskAdd(
      store,
      {
        title: "Deploy the indexes after the merge",
        dependsOn: ["merge-x"],
        kind: "action",
      },
      "agent:bridge-cse_01Abc",
      now,
    );
    expect(text).toContain(
      "Added deploy-the-indexes-after-the-merge: https://koryta.pl/admin/zadania#t-deploy-the-indexes-after-the-merge",
    );
    expect(docs.get("deploy-the-indexes-after-the-merge")!.task).toMatchObject({
      dependsOn: ["merge-x"],
      createdBy: "agent:bridge-cse_01Abc",
      source: "session bridge-cse_01Abc",
      createdAt: T1,
    });
  });

  it("shows a look-alike instead of adding it, unless forced", async () => {
    const { store, docs } = memoryStore([
      task("upload-names", {
        title: "Upload nameless-company names to prod",
      }),
    ]);
    const refused = await taskAdd(
      store,
      { title: "Upload the nameless company names" },
      "agent",
      now,
    );
    expect(refused).toMatch(/^Not added/);
    expect(refused).toContain("upload-names");
    expect(docs.size).toBe(1);

    await taskAdd(
      store,
      { title: "Upload the nameless company names", force: true },
      "agent",
      now,
    );
    expect(docs.size).toBe(2);
  });

  it("refuses a dependency on a task that does not exist", async () => {
    const { store } = memoryStore();
    await expect(
      taskAdd(store, { title: "Later", dependsOn: ["nope"] }, "agent", now),
    ).rejects.toThrow(/nope/);
  });

  it("takes the next number when another agent took the id first", async () => {
    const { store, docs, interfereOnce, put } = memoryStore();
    interfereOnce(() => put(task("same-title", { title: "Same title" })));
    const text = await taskAdd(
      store,
      { title: "Same title", force: true },
      "agent",
      now,
    );
    expect(text).toContain("Added same-title-2");
    expect([...docs.keys()]).toEqual(["same-title", "same-title-2"]);
  });
});

describe("taskUpdate", () => {
  it("closes a task and says what that unblocked", async () => {
    const { store, docs, transactions } = memoryStore([
      task("merge-x"),
      task("deploy-x", { dependsOn: ["merge-x"] }),
    ]);
    const text = await taskUpdate(
      store,
      { id: "merge-x", patch: { status: "done", note: "Merged as abc123." } },
      "agent",
      now,
    );
    expect(text).toContain("history: Status: otwarte → zrobione.");
    expect(text).toContain("history: Merged as abc123.");
    expect(text).toContain("Now ready, since this closed:");
    expect(text).toContain("- deploy-x");
    expect(docs.get("merge-x")!.task.closedAt).toBe(T1);
    // Judged on its own document: the rest of the answer is the list's.
    expect(transactions).toEqual({ wholeList: 0, byIds: 1 });
  });

  it("writes on what it reads afresh, not on the list it answers from", async () => {
    const { store, docs, bump } = memoryStore([
      task("a"),
      task("b", { dependsOn: ["a"] }),
    ]);
    const listed = await store.list();
    store.list = async () => listed;
    bump("a", { title: "Renamed since the list was read" });
    const text = await taskUpdate(
      store,
      { id: "a", patch: { status: "done" } },
      "agent",
      now,
    );
    expect(docs.get("a")!.task).toMatchObject({
      title: "Renamed since the list was read",
      status: "done",
    });
    expect(text).toContain("Now ready, since this closed:\n- b");
  });

  it("refuses a dependency that would close a loop", async () => {
    const { store, transactions } = memoryStore([
      task("a"),
      task("b", { dependsOn: ["a"] }),
    ]);
    await expect(
      taskUpdate(
        store,
        { id: "a", patch: { addDependsOn: ["b"] } },
        "agent",
        now,
      ),
    ).rejects.toThrow(/a → b → a/);
    expect(transactions).toEqual({ wholeList: 0, byIds: 1 });
  });

  it("finds the loop through a dependency newer than the list", async () => {
    const { store, docs, bump } = memoryStore([
      task("a"),
      task("b", { dependsOn: ["a"] }),
      task("c"),
      task("d"),
    ]);
    const listed = await store.list();
    store.list = async () => listed;
    bump("a", { dependsOn: ["d"] });
    bump("d", { dependsOn: ["c"] });
    await expect(
      taskUpdate(
        store,
        { id: "c", patch: { addDependsOn: ["b"] } },
        "agent",
        now,
      ),
    ).rejects.toThrow(/c → b → a → d → c/);
    expect(docs.get("c")!.task.dependsOn).toEqual([]);
  });

  it("waits on a task filed since the list was read", async () => {
    const { store, docs, put } = memoryStore([task("a")]);
    const listed = await store.list();
    store.list = async () => listed;
    put(task("new"));
    const text = await taskUpdate(
      store,
      { id: "a", patch: { addDependsOn: ["new"] } },
      "agent",
      now,
    );
    expect(docs.get("a")!.task.dependsOn).toEqual(["new"]);
    expect(text).toContain("- a · action/owner · Task a - waits on: new");
  });

  it("redoes the change on top of an edit that landed first", async () => {
    const { store, docs, interfereOnce, bump } = memoryStore([task("a")]);
    interfereOnce(() => bump("a", { title: "Renamed meanwhile" }));
    await taskUpdate(
      store,
      { id: "#t-a", patch: { note: "Checked." } },
      "agent",
      now,
    );
    const stored = docs.get("a")!.task;
    expect(stored.title).toBe("Renamed meanwhile");
    expect(stored.log.map((e) => e.text)).toEqual(["Checked."]);
  });

  it("refuses the second of two arrows that together close a loop", async () => {
    const { store, docs, interfereOnce, bump } = memoryStore([
      task("a"),
      task("b"),
    ]);
    // Another agent makes b wait on a while this one makes a wait on b.
    interfereOnce(() => bump("b", { dependsOn: ["a"] }));
    await expect(
      taskUpdate(
        store,
        { id: "a", patch: { addDependsOn: ["b"] } },
        "agent",
        now,
      ),
    ).rejects.toThrow(/a → b → a/);
    expect(docs.get("a")!.task.dependsOn).toEqual([]);
  });

  it("says so when there is no such task", async () => {
    const { store } = memoryStore();
    await expect(
      taskUpdate(store, { id: "nope", patch: { note: "x" } }, "agent", now),
    ).rejects.toThrow("There is no task nope.");
    await expect(
      taskUpdate(
        store,
        { id: "nope", patch: { addDependsOn: ["x"] } },
        "agent",
        now,
      ),
    ).rejects.toThrow("There is no task nope.");
  });
});

describe("priority", () => {
  const priorityStore = () =>
    memoryStore([
      task("merge-fix"),
      task("leak-fix", {
        title: "Stop the leak",
        priority: "urgent",
        prioritySetBy: "owner",
        dependsOn: ["merge-fix"],
      }),
      task("decide"),
      task("build", { dependsOn: ["decide"] }),
      task("live", {
        title: "Live",
        kind: "goal",
        priority: "high",
        prioritySetBy: "owner",
        dependsOn: ["build"],
      }),
      task("plain", { createdAt: "2026-09-01T00:00:00.000Z" }),
    ]);

  it("lists the most pressing first, marked, and names the urgent ones", async () => {
    const text = await tasksList(priorityStore().store);
    expect(text).toContain(
      "Urgent: leak-fix, and 1 task they wait on. High: 3, 2 of them because a high task or goal waits on them.",
    );
    expect(text).toContain("- merge-fix !urgent (for leak-fix) · action/owner");
    expect(text).toContain("- leak-fix !urgent · action/owner · Stop the leak");
    expect(text).toContain("- live !high · goal/owner · Live");
    // The ready list: the head of the urgent chain, then what leads to the
    // high goal, then the oldest of the rest.
    const ready = text.split("## Ready - for the owner")[1]!.split("##")[0]!;
    expect(ready.match(/^- \S+/gm)).toEqual([
      "- merge-fix",
      "- decide",
      "- plain",
    ]);
  });

  it("narrows the list to what is urgent, or high and urgent", async () => {
    const { store } = priorityStore();
    const urgent = await tasksList(store, { view: "all", priority: "urgent" });
    expect(urgent).toContain("Showing only urgent tasks.");
    expect(urgent.match(/^- \S+/gm)).toEqual(["- merge-fix", "- leak-fix"]);
    const high = await tasksList(store, { view: "all", priority: "high" });
    expect(high.match(/^- \S+/gm)?.sort()).toEqual([
      "- build",
      "- decide",
      "- leak-fix",
      "- live",
      "- merge-fix",
    ]);
  });

  it("says where a task's level comes from", async () => {
    const answer = JSON.parse(
      await taskGet(priorityStore().store, ["decide", "leak-fix"]),
    );
    expect(answer.tasks[0].inheritedPriority).toEqual({
      priority: "high",
      from: [
        { id: "live", title: "Live", status: "open", readiness: "blocked" },
      ],
    });
    expect(answer.tasks[1]).toMatchObject({
      priority: "urgent",
      prioritySetBy: "owner",
    });
    expect(answer.tasks[1].inheritedPriority).toBeUndefined();
  });

  it("raises a level with the evidence, and says what that lifted", async () => {
    const { store, docs } = priorityStore();
    await expect(
      taskUpdate(
        store,
        { id: "plain", patch: { priority: "urgent" } },
        "agent:bridge-cse_01",
        now,
      ),
    ).rejects.toThrow(/needs the evidence in `note`/);

    const text = await taskUpdate(
      store,
      {
        id: "build",
        patch: { priority: "urgent", note: "Writes wrong data every night." },
      },
      "agent:bridge-cse_01",
      now,
    );
    expect(text).toContain("history: Priorytet: zwykły → pilny.");
    expect(text).toContain("This also moved the priority of:");
    expect(text).toContain("- decide !urgent (for build)");
    expect(docs.get("build")!.task).toMatchObject({
      priority: "urgent",
      prioritySetBy: "agent:bridge-cse_01",
    });
  });

  it("lets an agent raise the owner's level, never lower it", async () => {
    const { store, docs } = priorityStore();
    await expect(
      taskUpdate(
        store,
        { id: "live", patch: { priority: "normal", note: "Not that soon." } },
        "agent",
        now,
      ),
    ).rejects.toThrow(
      "The owner set live to high. An agent may raise a priority, but not lower one the owner set",
    );
    expect(docs.get("live")!.task.priority).toBe("high");

    await taskUpdate(
      store,
      { id: "live", patch: { priority: "urgent", note: "Deadline Friday." } },
      "agent",
      now,
    );
    // Now the agent's level, which an agent may take back down.
    const text = await taskUpdate(
      store,
      { id: "live", patch: { priority: "high" } },
      "agent",
      now,
    );
    expect(text).toContain("history: Priorytet: pilny → ważny.");
    // And the owner may do anything.
    await taskUpdate(
      store,
      { id: "leak-fix", patch: { priority: null } },
      "owner",
      now,
    );
    expect(docs.get("leak-fix")!.task.priority).toBeUndefined();
  });

  it("adds a task with a level only with the reason in its body", async () => {
    const { store, docs } = memoryStore([task("upload")]);
    await expect(
      taskAdd(
        store,
        { title: "Delete the artifacts", priority: "urgent", force: true },
        "agent",
        now,
      ),
    ).rejects.toThrow(/needs the evidence in `body`/);
    const text = await taskAdd(
      store,
      {
        title: "Delete the artifacts",
        body: "Personal data on a public repo for 14 days.",
        priority: "urgent",
        id: "delete-artifacts",
      },
      "agent:bridge-cse_01",
      now,
    );
    expect(text).toContain("- delete-artifacts !urgent · task/owner");
    expect(docs.get("delete-artifacts")!.task.log).toEqual([
      { at: T1, by: "agent:bridge-cse_01", text: "Priorytet: pilny." },
    ]);
  });
});

describe("decisions and merges", () => {
  const options = [
    { key: "A", title: "Move them" },
    { key: "B", title: "Take them over" },
  ];

  it("files a decision with its question and options, and lists them", async () => {
    const { store, docs } = memoryStore();
    const text = await taskAdd(
      store,
      {
        title: "Decide how a sign-in claims readings",
        id: "decide-claims",
        kind: "decision",
        question: "How should a sign-in claim the readings?",
        options,
        recommended: "B",
      },
      "agent",
      now,
    );
    expect(text).toContain("decision/owner [options A, B; recommended B]");
    expect(docs.get("decide-claims")!.task).toMatchObject({
      question: "How should a sign-in claim the readings?",
      options,
      recommended: "B",
    });
  });

  it("refuses a merge without its branch", async () => {
    const { store, docs } = memoryStore();
    await expect(
      taskAdd(store, { title: "Merge it", kind: "merge" }, "agent", now),
    ).rejects.toThrow(/gałęzi/);
    expect(docs.size).toBe(0);
  });

  it("closes an answered decision with the last task that follows from it", async () => {
    const { store, docs } = memoryStore([
      task("decide", {
        kind: "decision",
        status: "doing",
        options,
        picked: { key: "A", at: T0, by: "owner" },
      }),
      task("merge-a", {
        kind: "merge",
        branches: ["a"],
        dependsOn: ["decide"],
      }),
    ]);
    const text = await taskUpdate(
      store,
      { id: "merge-a", patch: { status: "done" } },
      "agent",
      now,
    );
    expect(text).toContain("Closed with it");
    expect(text).toContain("- decide");
    expect(docs.get("decide")!.task.status).toBe("done");
    // Listed apart while it was open: the answer, not the options.
    const list = await tasksList(
      memoryStore([
        task("decide", {
          kind: "decision",
          status: "doing",
          options,
          picked: { key: "A", at: T0, by: "owner" },
        }),
      ]).store,
    );
    expect(list).toContain("## Decided");
    expect(list).toContain("[picked A]");
  });

  it("closes a decision answered since the list was read", async () => {
    const { store, docs, bump } = memoryStore([
      task("decide", { kind: "decision", options }),
      task("merge-a", {
        kind: "merge",
        branches: ["a"],
        dependsOn: ["decide"],
      }),
      task("merge-b", {
        kind: "merge",
        branches: ["b"],
        dependsOn: ["decide"],
      }),
    ]);
    const listed = await store.list();
    store.list = async () => listed;
    bump("decide", {
      status: "doing",
      picked: { key: "A", at: T0, by: "owner" },
    });

    const first = await taskUpdate(
      store,
      { id: "merge-a", patch: { status: "done" } },
      "agent",
      now,
    );
    expect(first).not.toContain("Closed with it");
    expect(docs.get("decide")!.task.status).toBe("doing");

    const last = await taskUpdate(
      store,
      { id: "merge-b", patch: { status: "done" } },
      "agent",
      now,
    );
    expect(last).toContain("Closed with it");
    expect(docs.get("decide")!.task.status).toBe("done");
  });

  const picked = {
    kind: "decision",
    status: "doing",
    options,
    picked: { key: "A", at: T0, by: "owner" },
  } as const;
  const closing = (store: TaskStore, id: string) =>
    taskUpdate(store, { id, patch: { status: "done" } }, "agent", now);

  it("closes a decision whose last two follow-ups close at once", async () => {
    const { store, docs, interfereOnce, bump } = memoryStore([
      task("decide", picked),
      task("one", { dependsOn: ["decide"] }),
      task("two", { dependsOn: ["decide"] }),
    ]);
    interfereOnce(() => bump("two", { status: "done" }));
    expect(await closing(store, "one")).toContain("Closed with it");
    expect(docs.get("decide")!.task.status).toBe("done");
  });

  it("keeps a decision open for a follow-up filed since the list was read", async () => {
    const { store, docs, put } = memoryStore([
      task("decide", picked),
      task("one", { dependsOn: ["decide"] }),
    ]);
    const listed = await store.list();
    store.list = async () => listed;
    put(task("two", { dependsOn: ["decide"] }));
    expect(await closing(store, "one")).not.toContain("Closed with it");
    expect(docs.get("decide")!.task.status).toBe("doing");
  });

  it("closes no decision without reading all that waits on it", async () => {
    const { store, docs } = memoryStore([
      task("decide", picked),
      task("one", { dependsOn: ["decide"] }),
      // Waits on the first decision, and is what "three" waits on.
      task("decide-next", { ...picked, dependsOn: ["decide"] }),
      task("two", { dependsOn: ["decide", "decide-next"], status: "done" }),
      task("three", { dependsOn: ["decide-next"] }),
    ]);
    expect(await closing(store, "one")).not.toContain("Closed with it");
    expect(docs.get("decide-next")!.task.status).toBe("doing");
  });

  it("closes every decision that nothing open follows from, and no other", async () => {
    const decisions = ["one", "two", "three"];
    const { store, docs } = memoryStore([
      ...decisions.map((id) => task(id, picked)),
      task("all", { dependsOn: decisions }),
      task("more", { dependsOn: ["two"] }),
    ]);
    await closing(store, "all");
    const closed = decisions.filter(
      (id) => docs.get(id)!.task.status === "done",
    );
    expect(closed).toEqual(["one", "three"]);
  });

  it("closes a decision another writer finished with the next update", async () => {
    const { store, docs } = memoryStore([
      task("decide", {
        kind: "decision",
        status: "doing",
        options,
        picked: { key: "A", at: T0, by: "owner" },
      }),
      // Closed by the check of main, which closes no decision.
      task("merge-a", {
        kind: "merge",
        branches: ["a"],
        dependsOn: ["decide"],
        status: "done",
      }),
      task("elsewhere"),
    ]);
    const text = await taskUpdate(
      store,
      { id: "elsewhere", patch: { note: "Looked." } },
      "agent",
      now,
    );
    expect(text).toContain("Closed with it");
    expect(docs.get("decide")!.task.status).toBe("done");
  });

  it("keeps a decision's and a merge's fields through the REST store", () => {
    const DOCUMENTS = "projects/koryta-pl/databases/agent-tasks/documents";
    const decision = task("decide", {
      kind: "decision",
      question: "How?",
      options,
      recommended: "B",
      picked: { key: "A", at: T1, by: "owner" },
      status: "doing",
    });
    const merge = task("merge-a", {
      kind: "merge",
      branches: ["a"],
      mergeCheck: {
        state: "partial",
        branches: [{ name: "a", state: "partial", commits: 3, landed: 2 }],
        checkedAt: T1,
        main: "8a5f46d5",
      },
    });
    for (const original of [decision, merge]) {
      const fields = encodeTask(original);
      expect(
        decodeTask({ name: `${DOCUMENTS}/tasks/${original.id}`, fields }),
      ).toEqual(original);
    }
    // The pick's time is a timestamp, as every `at` is.
    expect(encodeTask(decision).picked!.mapValue!.fields!.at).toEqual({
      timestampValue: T1,
    });
  });
});

describe("agentActor and taskIdFrom", () => {
  it("names the session's workspace", () => {
    expect(
      agentActor({
        CLAUDE_PROJECT_DIR:
          "/home/szymon/.claude-worktrees/koryta/bridge-cse_01Kj9KCVUdugRYjmuQH94gNG",
      }),
    ).toBe("agent:bridge-cse_01Kj9KCVUdugRYjmuQH94gNG");
    expect(taskIdFrom(" https://koryta.pl/admin/zadania#t-deploy-x ")).toBe(
      "deploy-x",
    );
  });
});

describe("restTaskStore", () => {
  const DOCUMENTS = "projects/koryta-pl/databases/agent-tasks/documents";

  type Reply = { status?: number; body: unknown };

  function fakeFetch(reply: (url: string) => Reply | Promise<Reply>) {
    const calls: { url: string; body: unknown }[] = [];
    const fetch = vi.fn(async (url: string, init: RequestInit) => {
      calls.push({ url, body: JSON.parse(String(init.body)) });
      const { status = 200, body } = await reply(url);
      return new Response(
        typeof body === "string" ? body : JSON.stringify(body),
        { status },
      );
    });
    return { fetch: fetch as unknown as typeof globalThis.fetch, calls };
  }

  const store = (
    fetch: typeof globalThis.fetch,
    options: Partial<TaskStoreOptions> = {},
  ) =>
    restTaskStore({
      origin: "https://firestore.test",
      token: async () => "t0k3n",
      source: "the test database",
      fetch,
      ...options,
    });

  const stored = (t: Task) => ({
    name: `${DOCUMENTS}/tasks/${t.id}`,
    fields: encodeTask(t),
  });

  /** What each call was: `runQuery`, `commit` and so on. */
  const kinds = (calls: { url: string }[]) =>
    calls.map((c) => c.url.split(":").at(-1));

  it("stores times as timestamps and reads them back as the same task", () => {
    const original = task("deploy-x", {
      rank: 1.5,
      priority: "high",
      prioritySetBy: "agent:bridge-cse_01",
      closedAt: T1,
      status: "done",
      log: [{ at: T1, by: "owner", text: "Done." }],
    });
    const fields = encodeTask(original);
    expect(fields.createdAt).toEqual({ timestampValue: T0 });
    expect(fields.rank).toEqual({ doubleValue: 1.5 });
    expect(fields.priority).toEqual({ stringValue: "high" });
    expect(fields.log!.arrayValue!.values![0]!.mapValue!.fields!.at).toEqual({
      timestampValue: T1,
    });
    expect(fields.id).toBeUndefined();

    // Firestore answers to the microsecond.
    const micro = JSON.parse(
      JSON.stringify(fields).replaceAll(".000Z", ".000000Z"),
    );
    expect(
      decodeTask({ name: `${DOCUMENTS}/tasks/deploy-x`, fields: micro }),
    ).toEqual(original);
  });

  /** Answers a transaction's calls: begin, the read, then the commit - or
   * the given answer to the commit. */
  const transactionFetch = (commit: () => { status?: number; body: unknown }) =>
    fakeFetch((url) => {
      if (url.endsWith(":beginTransaction"))
        return { body: { transaction: "tx1" } };
      if (url.endsWith(":runQuery")) {
        return {
          body: [
            {
              document: {
                name: `${DOCUMENTS}/tasks/a`,
                fields: encodeTask(task("a")),
              },
            },
          ],
        };
      }
      if (url.endsWith(":commit")) return commit();
      return { body: {} };
    });

  it("reads and writes the agent-tasks database in one transaction", async () => {
    const { fetch, calls } = transactionFetch(() => ({ body: {} }));
    const seen = await store(fetch).transaction((tasks, writes) => {
      writes.replace({ ...tasks[0]!, title: "New" });
      return tasks.map((t) => t.id);
    });
    expect(seen).toEqual(["a"]);
    expect(calls.map((c) => c.url.split(":").at(-1))).toEqual([
      "beginTransaction",
      "runQuery",
      "commit",
    ]);
    expect(calls[1]!.body).toMatchObject({ transaction: "tx1" });
    expect(calls[2]!.url).toBe(`https://firestore.test/v1/${DOCUMENTS}:commit`);
    expect(calls[2]!.body).toMatchObject({
      transaction: "tx1",
      writes: [
        {
          update: { name: `${DOCUMENTS}/tasks/a` },
          currentDocument: { exists: true },
        },
      ],
    });
  });

  it("reads the tasks of one kind alone when that is all it is asked", async () => {
    const { fetch, calls } = transactionFetch(() => ({ body: {} }));
    const tasks = store(fetch);
    await tasks.transaction(() => {}, "merge");
    await tasks.transaction(() => {});
    const queries = calls.filter((c) => c.url.endsWith(":runQuery"));
    const where = {
      fieldFilter: {
        field: { fieldPath: "kind" },
        op: "EQUAL",
        value: { stringValue: "merge" },
      },
    };
    const from = [{ collectionId: "tasks" }];
    expect(queries.map((c) => c.body)).toEqual([
      { structuredQuery: { from, where }, transaction: "tx1" },
      { structuredQuery: { from }, transaction: "tx1" },
    ]);
  });

  it("runs the work again when the commit loses to another writer", async () => {
    let commits = 0;
    const { fetch } = transactionFetch(() =>
      ++commits === 1
        ? {
            status: 409,
            body: { error: { status: "ABORTED", message: "contention" } },
          }
        : { body: {} },
    );
    let runs = 0;
    await store(fetch).transaction((tasks, writes) => {
      runs++;
      writes.replace(tasks[0]!);
    });
    expect(runs).toBe(2);
  });

  it("rolls back, and says why, when the work refuses", async () => {
    const { fetch, calls } = transactionFetch(() => ({ body: {} }));
    await expect(
      store(fetch).transaction(() => {
        throw new Error("a loop");
      }),
    ).rejects.toThrow("a loop");
    expect(calls.at(-1)!.url).toMatch(/:rollback$/);
    expect(calls.at(-1)!.body).toEqual({ transaction: "tx1" });
  });

  it("reads a taken id as a lost race, and anything else as an error", async () => {
    const lost = fakeFetch(() => ({
      status: 409,
      body: { error: { status: "ALREADY_EXISTS", message: "exists" } },
    }));
    expect(await store(lost.fetch).create(task("a"))).toBe(false);

    const denied = fakeFetch(() => ({
      status: 403,
      body: { error: { message: "Missing or insufficient permissions" } },
    }));
    await expect(store(denied.fetch).create(task("a"))).rejects.toThrow(
      /403: Missing or insufficient permissions\..*ops-writer/,
    );
  });

  it("lists every task", async () => {
    const { fetch } = fakeFetch(() => ({
      body: [
        {
          document: {
            name: `${DOCUMENTS}/tasks/a`,
            fields: encodeTask(task("a")),
            updateTime: "2026-09-28T09:00:00.1Z",
          },
        },
        { readTime: "2026-09-28T09:00:01Z" },
      ],
    }));
    expect(await store(fetch).list()).toEqual([task("a")]);
  });

  it("goes to the emulator when one is named", () => {
    expect(
      connectTasks({ FIRESTORE_EMULATOR_HOST: "127.0.0.1:8080" }).source,
    ).toBe("the Firestore emulator at 127.0.0.1:8080 (database agent-tasks)");
  });

  it("answers the list from its last read for up to a minute", async () => {
    let clock = 0;
    const { fetch, calls } = fakeFetch(() => ({
      body: [{ document: stored(task("a")) }],
    }));
    const tasks = store(fetch, { ttl: 60_000, clock: () => clock });
    expect(await tasks.list()).toEqual([task("a")]);
    clock = 59_999;
    expect(await tasks.list()).toEqual([task("a")]);
    expect(calls).toHaveLength(1);
    clock = 60_000;
    await tasks.list();
    expect(calls).toHaveLength(2);

    const every = fakeFetch(() => ({ body: [{ readTime: T0 }] }));
    const uncached = store(every.fetch, { ttl: 0, clock: () => clock });
    await uncached.list();
    await uncached.list();
    expect(every.calls).toHaveLength(2);
  });

  it("reads once for the callers that ask while it reads", async () => {
    const { fetch, calls } = fakeFetch(() => ({
      body: [{ document: stored(task("a")) }],
    }));
    const tasks = store(fetch);
    const [first, second] = await Promise.all([tasks.list(), tasks.list()]);
    expect(calls).toHaveLength(1);
    expect(first).toEqual([task("a")]);
    expect(second).toEqual(first);
    expect(second).not.toBe(first);
  });

  it("reads tasks by id in a transaction and puts its writes in the copy", async () => {
    const { fetch, calls } = fakeFetch((url) => {
      if (url.endsWith(":beginTransaction")) {
        return { body: { transaction: "tx1" } };
      }
      if (url.endsWith(":runQuery")) {
        return {
          body: [
            { document: stored(task("a")) },
            { document: stored(task("b")) },
          ],
        };
      }
      if (url.endsWith(":batchGet")) {
        return {
          body: [
            { found: stored(task("a")) },
            { missing: `${DOCUMENTS}/tasks/gone` },
          ],
        };
      }
      return { body: {} };
    });
    const tasks = store(fetch);
    await tasks.list();
    const read = await tasks.transactionByIds(async (get, writes) => {
      const found = await get(["a", "gone", "a", "x/y", ".."]);
      expect(await get([])).toEqual([]);
      writes.replace({ ...found[0]!, title: "New" });
      return found.map((t) => t.id);
    });
    expect(read).toEqual(["a"]);
    expect(kinds(calls)).toEqual([
      "runQuery",
      "beginTransaction",
      "batchGet",
      "commit",
    ]);
    // Ids that cannot name a task are not asked for.
    expect(calls[2]!.body).toEqual({
      documents: [`${DOCUMENTS}/tasks/a`, `${DOCUMENTS}/tasks/gone`],
      transaction: "tx1",
    });
    expect((await tasks.list()).map((t) => t.title)).toEqual(["New", "Task b"]);
    expect(calls).toHaveLength(4);
  });

  it("runs a transaction again when a read in it loses a race", async () => {
    let gets = 0;
    const { fetch, calls } = fakeFetch((url) => {
      if (url.endsWith(":beginTransaction")) {
        return { body: { transaction: `tx${gets}` } };
      }
      if (url.endsWith(":batchGet")) {
        return ++gets === 1
          ? {
              status: 409,
              body: { error: { status: "ABORTED", message: "contention" } },
            }
          : { body: [{ found: stored(task("a")) }] };
      }
      return { body: {} };
    });
    let runs = 0;
    await store(fetch).transactionByIds(async (read, writes) => {
      runs++;
      const [a] = await read(["a"]);
      writes.replace({ ...a!, title: "New" });
    });
    expect(runs).toBe(2);
    expect(kinds(calls)).toEqual([
      "beginTransaction",
      "batchGet",
      "rollback",
      "beginTransaction",
      "batchGet",
      "commit",
    ]);
  });

  it("reads what waits on any of a few tasks in the transaction", async () => {
    const waiting = [
      task("b", { dependsOn: ["a"] }),
      task("d", { dependsOn: ["c"] }),
    ];
    const { fetch, calls } = fakeFetch((url) => ({
      body: url.endsWith(":runQuery")
        ? [{ document: stored(waiting.shift()!) }, {}]
        : { transaction: "tx1" },
    }));
    const found = await store(fetch).transactionByIds(
      async (_read, _writes, waitingOn) => {
        expect(await waitingOn([])).toEqual([]);
        return waitingOn(["a", "c"]);
      },
    );
    expect(found.map((t) => t.id)).toEqual(["b", "d"]);
    const query = (id: string) => ({
      structuredQuery: {
        from: [{ collectionId: "tasks" }],
        where: {
          fieldFilter: {
            field: { fieldPath: "dependsOn" },
            op: "ARRAY_CONTAINS",
            value: { stringValue: id },
          },
        },
      },
      transaction: "tx1",
    });
    expect(calls.slice(1, 3).map((c) => c.body)).toEqual([
      query("a"),
      query("c"),
    ]);
  });

  it("does not keep a read that began before a write", async () => {
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    let queries = 0;
    const { fetch } = fakeFetch(async (url) => {
      if (!url.endsWith(":runQuery")) return { body: {} };
      if (++queries === 1) {
        await held;
        return { body: [{ document: stored(task("a")) }] };
      }
      return {
        body: [
          { document: stored(task("a")) },
          { document: stored(task("b")) },
        ],
      };
    });
    const tasks = store(fetch);
    const before = tasks.list();
    expect(await tasks.create(task("b"))).toBe(true);
    release();
    // Asked before the write: answered with what was read then.
    expect(await before).toEqual([task("a")]);
    expect((await tasks.list()).map((t) => t.id)).toEqual(["a", "b"]);
    expect(queries).toBe(2);
  });

  it("takes the copy's age from KORYTA_TASKS_TTL_MS, a minute at most", () => {
    expect(listTtl({})).toBe(60_000);
    expect(listTtl({ KORYTA_TASKS_TTL_MS: "5000" })).toBe(5_000);
    expect(listTtl({ KORYTA_TASKS_TTL_MS: "0" })).toBe(0);
    expect(listTtl({ KORYTA_TASKS_TTL_MS: "300000" })).toBe(60_000);
    expect(listTtl({ KORYTA_TASKS_TTL_MS: "soon" })).toBe(60_000);
    expect(listTtl({ KORYTA_TASKS_TTL_MS: "-1" })).toBe(60_000);
  });

  it("updates a task reading its document alone once the list is read", async () => {
    const { fetch, calls } = fakeFetch((url) => {
      if (url.endsWith(":beginTransaction")) {
        return { body: { transaction: "tx1" } };
      }
      if (url.endsWith(":runQuery")) {
        return {
          body: [
            { document: stored(task("a")) },
            { document: stored(task("b", { dependsOn: ["a"] })) },
          ],
        };
      }
      if (url.endsWith(":batchGet")) {
        return { body: [{ found: stored(task("a")) }] };
      }
      return { body: {} };
    });
    const tasks = store(fetch);
    await tasksList(tasks);
    const text = await taskUpdate(
      tasks,
      { id: "a", patch: { status: "done" } },
      "agent",
      now,
    );
    expect(text).toContain("Now ready, since this closed:\n- b");
    expect(await tasksList(tasks)).toContain("Closed: 1.");
    expect(kinds(calls)).toEqual([
      "runQuery",
      "beginTransaction",
      "batchGet",
      "commit",
    ]);
    expect(calls[2]!.body).toMatchObject({
      documents: [`${DOCUMENTS}/tasks/a`],
    });
  });
});
