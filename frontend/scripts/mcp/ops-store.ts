/** The owner's task list (`shared/tasks.ts`), read and written by agents.
 *
 * The one place agent tooling may write to production, and only here: the
 * list lives in its own database, `agent-tasks`, and the account the writes
 * go out as, `ops-writer`, holds `roles/datastore.user` on that database
 * alone - an IAM condition on the database name - so it cannot touch the
 * site's data whatever the code here asks for. As with `firestore-reader`,
 * gcloud impersonates it and no key file exists. The one-time setup is in
 * frontend/README.md, "Agent tools".
 *
 * REST, for the reason firestore-reader.ts gives. A change is made in a
 * transaction that reads the tasks it is judged by, so what it checks - that a
 * new dependency closes no loop, say - still holds when it is written. Two
 * agents joining two tasks in opposite directions at once cannot both succeed:
 * the second transaction is aborted, reads again and is refused.
 *
 * Answers need the whole list, and so does the check that a new task is not on
 * it already: every task, with its body and history. It is read as a copy and
 * the tasks changed since. The copy is a file that this machine's sessions
 * share (`list-copy.ts`). A change shows by the task's `updatedAt`, which every
 * writer moves, the site and sessions on older code included, except the check
 * of main, which has a time of its own. Answers may be a minute old
 * (`listTtl`).
 *
 * The jobs report their runs to the same database (`jobRuns`, `jobs`; see
 * shared/jobs.ts), so the same account reads those for `jobs_status` - and
 * only reads them: nothing here writes a run.
 *
 * With FIRESTORE_EMULATOR_HOST set it uses that emulator instead.
 */
import { homedir } from "node:os";
import { join } from "node:path";
import { JOBS_COLLECTION, JOB_RUNS_COLLECTION } from "../../shared/jobs";
import {
  OPS_DATABASE,
  TASKS_COLLECTION,
  taskFromData,
  type Task,
  type TaskKind,
} from "../../shared/tasks";
import {
  decodeFields,
  impersonatedToken,
  type Doc,
  type RestValue,
} from "./firestore-reader";
import { loadCopy, saveCopy, type ListCopy } from "./list-copy";

const PROJECT = "koryta-pl";
const DOCUMENTS = `projects/${PROJECT}/databases/${OPS_DATABASE}/documents`;

export const DEFAULT_WRITER = `ops-writer@${PROJECT}.iam.gserviceaccount.com`;

const SETUP_HINT =
  'The ops database and the ops-writer account are set up once, as in frontend/README.md, "Agent tools".';

/** Writes queued inside a transaction, made when it commits. */
export type TaskWrites = {
  create(task: Task): void;
  replace(task: Task): void;
};

/** Tasks looked up by ids, in no particular order. */
export type ReadTasks = (ids: readonly string[]) => Promise<Task[]>;

export type TaskStore = {
  /** Where the tasks are, for the answers to say. */
  source: string;
  /** Every task, as read at most `listTtl()` ago: for answers. A change reads
   * afresh what it is judged by; a new task is judged by this list and what
   * changed since. */
  list(): Promise<Task[]>;
  /** Writes a new task on its own; false when the id is taken. */
  create(task: Task): Promise<boolean>;
  /** Runs `work` on the whole list, or the tasks of one `kind`, and makes the
   * writes it queues, all or none. When another writer got in first the
   * transaction is aborted and `work` runs again on a fresh read - so it may
   * run more than once, and must not do anything but read and queue. */
  transaction<T>(
    work: (tasks: Task[], writes: TaskWrites) => T | Promise<T>,
    kind?: TaskKind,
  ): Promise<T>;
  /** The same for a new task: the list is a copy with what changed since,
   * read in the transaction. `work` may only create, as a task of the copy may
   * be older than the one stored. */
  transactionToAdd<T>(
    work: (tasks: Task[], writes: Pick<TaskWrites, "create">) => T | Promise<T>,
  ): Promise<T>;
  /** The same for a change judged on a few tasks: `work` reads the ones it
   * names with `read`, which leaves out ids naming no task, and with
   * `waitingOn` those that wait on any of them. */
  transactionByIds<T>(
    work: (
      read: ReadTasks,
      writes: TaskWrites,
      waitingOn: ReadTasks,
    ) => T | Promise<T>,
  ): Promise<T>;
};

/** `tasks` with `written` in place of the tasks with their ids, and the new
 * ones added at the end. */
export function withWritten(
  tasks: readonly Task[],
  written: readonly Task[],
): Task[] {
  const byId = new Map(written.map((task) => [task.id, task]));
  const known = new Set(tasks.map((task) => task.id));
  return [
    ...tasks.map((task) => byId.get(task.id) ?? task),
    ...[...byId.values()].filter((task) => !known.has(task.id)),
  ];
}

/** The most a list answer may lag: at five minutes, 20 calls in a month would
 * have answered with a list older than the owner's last message (cost review
 * on 2026-10-21). */
const LIST_TTL_MAX = 60_000;

/** How long, in milliseconds, `list()` answers from its last read:
 * KORYTA_TASKS_TTL_MS up to a minute, a minute when unset; 0 reads every
 * time. */
export function listTtl(env: NodeJS.ProcessEnv = process.env): number {
  const set = env.KORYTA_TASKS_TTL_MS?.trim();
  const ms = set ? Number(set) : NaN;
  return ms >= 0 ? Math.min(ms, LIST_TTL_MAX) : LIST_TTL_MAX;
}

type RestDocument = {
  name: string;
  fields?: Record<string, RestValue>;
  updateTime?: string;
};

/** The fields stored as timestamps rather than strings, so that the admin SDK
 * on the server reads them as the Timestamps it writes. */
const TIMESTAMPS = new Set(["createdAt", "updatedAt", "closedAt"]);

function encodeValue(value: unknown, timestamp = false): RestValue {
  if (value === null || value === undefined) return { nullValue: null };
  if (timestamp && typeof value === "string") return { timestampValue: value };
  if (typeof value === "string") return { stringValue: value };
  if (typeof value === "boolean") return { booleanValue: value };
  if (typeof value === "number") {
    return Number.isInteger(value)
      ? { integerValue: String(value) }
      : { doubleValue: value };
  }
  if (Array.isArray(value)) {
    return { arrayValue: { values: value.map((item) => encodeValue(item)) } };
  }
  if (typeof value === "object") {
    return {
      mapValue: {
        fields: Object.fromEntries(
          Object.entries(value as Record<string, unknown>)
            .filter(([, v]) => v !== undefined)
            .map(([k, v]) => [k, encodeValue(v, k === "at")]),
        ),
      },
    };
  }
  throw new Error(`Cannot store ${typeof value}`);
}

/** A task as REST fields. `id` is the document's name, not a field. */
export function encodeTask(task: Task): Record<string, RestValue> {
  const { id: _id, ...fields } = task;
  return Object.fromEntries(
    Object.entries(fields as Record<string, unknown>)
      .filter(([, value]) => value !== undefined)
      .map(([key, value]) => [key, encodeValue(value, TIMESTAMPS.has(key))]),
  );
}

const toDoc = (doc: RestDocument): Doc => ({
  id: doc.name.slice(doc.name.lastIndexOf("/") + 1),
  data: decodeFields(doc.fields),
});

const toTask = (doc: Doc): Task => taskFromData(doc.id, doc.data);

/** A stored document as a task. Timestamps come back as ISO strings, to the
 * microsecond; `taskFromData` evens them out to the millisecond the rest of
 * the code writes. */
export const decodeTask = (doc: RestDocument): Task => toTask(toDoc(doc));

/** Firestore's own message for a failed call, with what to do about the ones
 * that mean the setup is missing. */
async function failure(response: Response, source: string): Promise<Error> {
  const body = await response.text();
  let message = body.trim();
  try {
    const parsed = JSON.parse(body);
    message =
      (Array.isArray(parsed) ? parsed[0] : parsed)?.error?.message ?? message;
  } catch {
    // Not JSON - keep the body as it came.
  }
  const hint =
    response.status === 403 || response.status === 404
      ? ` ${source} is not reachable yet. ${SETUP_HINT}`
      : "";
  return new Error(`Firestore answered ${response.status}: ${message}.${hint}`);
}

/** What Firestore says when a call lost to another writer: a transaction
 * aborted by a conflicting one, or a create whose id was taken meanwhile. A
 * 400 is also what a malformed write gets, so the status alone does not say. */
const LOST_RACE = /ABORTED|ALREADY_EXISTS|FAILED_PRECONDITION/;

/** How many times a transaction is tried before giving up. */
const ATTEMPTS = 5;

/** A read in a transaction that another writer aborted: the transaction runs
 * again. */
class LostRace extends Error {}

/** Whether `id` can name a document in the tasks collection: one path
 * segment, and not one Firestore reserves. */
const isDocumentId = (id: string) => /^(?!\.\.?$)(?!__.*__$)[^/]+$/.test(id);

/** A query's condition on one field. */
const condition = (fieldPath: string, op: string, value: RestValue) => ({
  fieldFilter: { field: { fieldPath }, op, value },
});

/** What changed since a read is looked for from this long before it. A change
 * bears the time its writer judged it at, and is stored later: by a
 * transaction's length, or by a whole run of the check of main, a quarter of an
 * hour at most. The rest is for a clock that is off. */
const OVERLAP = 30 * 60_000;

const lookFrom = (readTime: string) =>
  new Date(Date.parse(readTime) - OVERLAP).toISOString();

/** The list as read at `at` by this machine's clock, and at `readTime` by the
 * database's. */
type ListRead = { at: number; readTime: string; tasks: Task[] };

/** Where the ops database is and how to reach it. */
export type OpsConnection = {
  /** `https://firestore.googleapis.com`, or the emulator's `http://host:port`. */
  origin: string;
  token: () => Promise<string>;
  source: string;
  fetch?: typeof fetch;
};

/** A POST to the database's documents: `:runQuery`, `:commit` and so on. */
function poster(options: OpsConnection) {
  const send = options.fetch ?? fetch;
  return async (path: string, body: unknown) =>
    send(`${options.origin}/v1/${DOCUMENTS}${path}`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${await options.token()}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    });
}

export type TaskStoreOptions = OpsConnection & {
  /** How long `list()` answers from its last read; `listTtl()` when unset. */
  ttl?: number;
  /** The file with this machine's copy of the list; without one the list is
   * read whole. */
  copyFile?: string;
  /** Now, in milliseconds. */
  clock?: () => number;
};

export function restTaskStore(options: TaskStoreOptions): TaskStore {
  const post = poster(options);
  const ttl = options.ttl ?? listTtl();
  const clock = options.clock ?? Date.now;

  /** The response when it succeeded, null when it lost a race. */
  async function attempt(path: string, body: unknown) {
    const response = await post(path, body);
    if (response.ok) return response;
    if (
      (response.status === 409 || response.status === 400) &&
      LOST_RACE.test(await response.clone().text())
    ) {
      return null;
    }
    throw await failure(response, options.source);
  }

  /** A read, in `transaction` when one is given. */
  async function read(path: string, body: object, transaction?: string) {
    if (!transaction) {
      const response = await post(path, body);
      if (!response.ok) throw await failure(response, options.source);
      return response;
    }
    const response = await attempt(path, { ...body, transaction });
    if (!response) throw new LostRace();
    return response;
  }

  const from = [{ collectionId: TASKS_COLLECTION }];

  /** Every task, or those a `condition` picks, as stored at the `readTime` it
   * answers with: in a transaction, at the moment asked for, or now. */
  async function query(
    where?: object,
    at: { transaction?: string; readTime?: string } = {},
  ): Promise<{ docs: Doc[]; readTime: string }> {
    const { transaction, readTime } = at;
    const response = await read(
      ":runQuery",
      { structuredQuery: { from, where }, readTime },
      transaction,
    );
    const rows = (await response.json()) as {
      document?: RestDocument;
      readTime?: string;
    }[];
    return {
      docs: rows.flatMap((row) => (row.document ? [toDoc(row.document)] : [])),
      // An answer without a document has a row with the time all the same.
      readTime: rows.flatMap((row) => row.readTime ?? []).at(-1)!,
    };
  }

  /** The same in a transaction, as tasks. */
  const listAll = async (transaction: string, where?: object) =>
    (await query(where, { transaction })).docs.map(toTask);

  /** The tasks changed since a read at `since`, or just before it. */
  const changedSince = (since: string, transaction?: string) =>
    query(
      condition("updatedAt", "GREATER_THAN_OR_EQUAL", {
        timestampValue: lookFrom(since),
      }),
      { transaction },
    );

  /** The merges the check of main wrote to since then, as stored at
   * `readTime`: a check is not an edit, and leaves `updatedAt` alone. */
  const checkedSince = (since: string, readTime: string) =>
    query(
      condition("mergeCheck.checkedAt", "GREATER_THAN_OR_EQUAL", {
        stringValue: lookFrom(since),
      }),
      { readTime },
    );

  /** How many tasks there were at `readTime`. */
  async function countAt(readTime: string): Promise<number> {
    const response = await read(":runAggregationQuery", {
      structuredAggregationQuery: {
        structuredQuery: { from },
        aggregations: [{ alias: "tasks", count: {} }],
      },
      readTime,
    });
    const rows = (await response.json()) as {
      result?: { aggregateFields: { tasks: RestValue } };
    }[];
    return Number(rows[0]?.result?.aggregateFields.tasks.integerValue);
  }

  /** `old` with what changed since, or nothing when that does not add up: a
   * task was deleted, or added under a date long past, or the copy claims to be
   * from after now. */
  async function broughtUp(old: ListCopy): Promise<ListCopy | undefined> {
    const changed = await changedSince(old.readTime);
    const { readTime } = changed;
    const [checked, total] = await Promise.all([
      checkedSince(old.readTime, readTime),
      countAt(readTime),
    ]);
    const docs = new Map(
      [...old.docs, ...checked.docs, ...changed.docs].map((d) => [d.id, d]),
    );
    const sound =
      docs.size === total && Date.parse(readTime) >= Date.parse(old.readTime);
    return sound ? { ...old, readTime, docs: [...docs.values()] } : undefined;
  }

  const name = (id: string) => `${DOCUMENTS}/${TASKS_COLLECTION}/${id}`;

  /** Those of `ids` that are tasks, in no particular order. */
  async function getAll(
    ids: readonly string[],
    transaction: string,
  ): Promise<Task[]> {
    const documents = [...new Set(ids)].filter(isDocumentId).map(name);
    if (documents.length === 0) return [];
    const response = await read(":batchGet", { documents }, transaction);
    const rows = (await response.json()) as { found?: RestDocument }[];
    return rows.flatMap((row) => (row.found ? [decodeTask(row.found)] : []));
  }

  /** The tasks that wait on any of `ids`. */
  async function getWaitingOn(
    ids: readonly string[],
    transaction: string,
  ): Promise<Task[]> {
    const found = await Promise.all(
      ids.map((id) =>
        listAll(
          transaction,
          condition("dependsOn", "ARRAY_CONTAINS", { stringValue: id }),
        ),
      ),
    );
    return found.flat();
  }

  /** The list as it is now: the machine's copy brought up to date, or read
   * whole where there is none or that fails. It is the next copy. */
  async function readList(): Promise<ListRead> {
    const at = clock();
    const { copyFile } = options;
    const old = copyFile && loadCopy(copyFile, at);
    const list = (old && (await broughtUp(old).catch(() => undefined))) || {
      wholeAt: at,
      ...(await query()),
    };
    if (copyFile) saveCopy(copyFile, list);
    return { at, readTime: list.readTime, tasks: list.docs.map(toTask) };
  }

  // What `list()` answers from, with what was written since. `changes` counts
  // its changes, so that a read begun before one is not kept over it.
  let kept: ListRead | undefined;
  let changes = 0;
  let pending: Promise<ListRead> | undefined;

  /** What a commit wrote, into what is kept. */
  function wrote(tasks: readonly Task[]) {
    if (kept) kept = { ...kept, tasks: withWritten(kept.tasks, tasks) };
    changes++;
    pending = undefined;
  }

  /** What is kept while it is fresh, or a read that every caller until it
   * lands shares. */
  function latest(): Promise<ListRead> {
    if (kept && clock() - kept.at < ttl) return Promise.resolve(kept);
    if (!pending) {
      const since = changes;
      const reading = readList().then((list) => {
        if (changes === since) kept = list;
        return list;
      });
      const done = () => {
        if (pending === reading) pending = undefined;
      };
      reading.then(done, done);
      pending = reading;
    }
    return pending;
  }

  const write = (task: Task, exists: boolean) => ({
    update: { name: name(task.id), fields: encodeTask(task) },
    currentDocument: { exists },
  });

  /** Runs `work` in a transaction and commits the writes it queues, all or
   * none; runs it again on a new transaction when another writer got in
   * first. */
  async function transact<T>(
    work: (transaction: string, writes: TaskWrites) => Promise<T>,
  ): Promise<T> {
    for (let tries = 0; tries < ATTEMPTS; tries++) {
      const begun = await post(":beginTransaction", {});
      if (!begun.ok) throw await failure(begun, options.source);
      const { transaction } = (await begun.json()) as { transaction: string };
      const queued: { task: Task; exists: boolean }[] = [];
      let result: T;
      try {
        result = await work(transaction, {
          create: (task) => queued.push({ task, exists: false }),
          replace: (task) => queued.push({ task, exists: true }),
        });
      } catch (error) {
        // Let go of what the transaction read before saying why.
        await post(":rollback", { transaction }).catch(() => undefined);
        if (error instanceof LostRace) continue;
        throw error;
      }
      if (queued.length === 0) {
        await post(":rollback", { transaction }).catch(() => undefined);
        return result;
      }
      const writes = queued.map(({ task, exists }) => write(task, exists));
      if (await attempt(":commit", { writes, transaction })) {
        wrote(queued.map(({ task }) => task));
        return result;
      }
    }
    throw new Error(
      "The task list kept changing under this change; read it again and retry.",
    );
  }

  return {
    source: options.source,

    list: async () => [...(await latest()).tasks],

    async create(task) {
      if (!(await attempt(":commit", { writes: [write(task, false)] }))) {
        return false;
      }
      wrote([task]);
      return true;
    },

    transaction: (work, kind) =>
      transact(async (transaction, writes) => {
        const where = kind && condition("kind", "EQUAL", { stringValue: kind });
        return work(await listAll(transaction, where), writes);
      }),

    async transactionToAdd(work) {
      const { readTime, tasks } = await latest();
      let tries = 0;
      return transact(async (transaction, writes) => {
        // Twice by the copy, then by everything: the copy may be what misled
        // it.
        if (++tries > 2) return work(await listAll(transaction), writes);
        const changed = await changedSince(readTime, transaction);
        return work(withWritten(tasks, changed.docs.map(toTask)), writes);
      });
    },

    transactionByIds: (work) =>
      transact(async (transaction, writes) =>
        work(
          (ids) => getAll(ids, transaction),
          writes,
          (ids) => getWaitingOn(ids, transaction),
        ),
      ),
  };
}

/** What the jobs have reported (shared/jobs.ts), as stored: times are the
 * REST API's ISO strings, and nothing is parsed yet. */
export type JobReports = {
  source: string;
  /** The newest runs of every job, newest first by start. */
  recentRuns(limit: number): Promise<Doc[]>;
  /** Every run of one job, in no particular order. An equality filter alone
   * is answered by the index Firestore keeps on every field; ordered by start
   * as well, it would want a composite index the ops database does not have.
   * A job reports a run or two a night, so all of them is a few hundred. */
  runsOf(job: string): Promise<Doc[]>;
  /** Those of `ids` that exist, in no particular order. */
  runs(ids: readonly string[]): Promise<Doc[]>;
  /** Every job's `jobs/{id}` record. */
  records(): Promise<Doc[]>;
};

export function restJobReports(options: OpsConnection): JobReports {
  const post = poster(options);

  async function query(structuredQuery: unknown): Promise<Doc[]> {
    const response = await post(":runQuery", { structuredQuery });
    if (!response.ok) throw await failure(response, options.source);
    const rows = (await response.json()) as { document?: RestDocument }[];
    return rows.flatMap((row) => (row.document ? [toDoc(row.document)] : []));
  }

  return {
    source: options.source,

    recentRuns: (limit) =>
      query({
        from: [{ collectionId: JOB_RUNS_COLLECTION }],
        orderBy: [
          { field: { fieldPath: "startedAt" }, direction: "DESCENDING" },
        ],
        limit,
      }),

    runsOf: (job) =>
      query({
        from: [{ collectionId: JOB_RUNS_COLLECTION }],
        where: {
          fieldFilter: {
            field: { fieldPath: "job" },
            op: "EQUAL",
            value: { stringValue: job },
          },
        },
      }),

    async runs(ids) {
      if (ids.length === 0) return [];
      // An id is one path segment. Anything else would name a document in
      // some other collection.
      const bad = ids.find((id) => !/^[^/]+$/.test(id));
      if (bad !== undefined) throw new Error(`Not a run id: "${bad}"`);
      const response = await post(":batchGet", {
        documents: ids.map((id) => `${DOCUMENTS}/${JOB_RUNS_COLLECTION}/${id}`),
      });
      if (!response.ok) throw await failure(response, options.source);
      const rows = (await response.json()) as { found?: RestDocument }[];
      return rows.flatMap((row) => (row.found ? [toDoc(row.found)] : []));
    },

    records: () => query({ from: [{ collectionId: JOBS_COLLECTION }] }),
  };
}

/** The ops database: in production as `ops-writer`, or in the emulator. One
 * connection serves the tasks and the job reports alike, so that they share
 * the token gcloud mints. */
export function opsConnection(
  env: NodeJS.ProcessEnv = process.env,
): OpsConnection {
  const emulator = env.FIRESTORE_EMULATOR_HOST;
  if (emulator) {
    return {
      origin: `http://${emulator}`,
      token: async () => "owner",
      source: `the Firestore emulator at ${emulator} (database ${OPS_DATABASE})`,
    };
  }
  const account = env.KORYTA_OPS_WRITER || DEFAULT_WRITER;
  return {
    origin: "https://firestore.googleapis.com",
    token: impersonatedToken(account),
    source: `production (${PROJECT}/${OPS_DATABASE}) as ${account}`,
  };
}

/** The owner's tasks over `connection`, with the copy of the list that this
 * machine's sessions share; the emulator's list has none. */
export const connectTasks = (
  env: NodeJS.ProcessEnv = process.env,
  connection = opsConnection(env),
): TaskStore =>
  restTaskStore({
    ...connection,
    ttl: listTtl(env),
    copyFile: env.FIRESTORE_EMULATOR_HOST
      ? undefined
      : join(homedir(), ".cache/koryta/agent-tasks.json"),
  });
