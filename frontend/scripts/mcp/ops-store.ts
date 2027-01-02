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
 * the second transaction is aborted, reads again and is refused. A new task is
 * judged by the whole list, as any task on it may be the same one.
 *
 * Answers are read from a copy of the list up to a minute old (`listTtl`):
 * every task is a document with its body and history, and every call used to
 * read all of them.
 *
 * The jobs report their runs to the same database (`jobRuns`, `jobs`; see
 * shared/jobs.ts), so the same account reads those for `jobs_status` - and
 * only reads them: nothing here writes a run.
 *
 * With FIRESTORE_EMULATOR_HOST set it uses that emulator instead.
 */
import { JOBS_COLLECTION, JOB_RUNS_COLLECTION } from "../../shared/jobs";
import {
  OPS_DATABASE,
  TASKS_COLLECTION,
  taskFromData,
  type Task,
} from "../../shared/tasks";
import {
  decodeFields,
  impersonatedToken,
  type Doc,
  type RestValue,
} from "./firestore-reader";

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
  /** Every task, as read at most `listTtl()` ago: for answers, never for
   * judging a write, which reads afresh in its transaction. */
  list(): Promise<Task[]>;
  /** Writes a new task on its own; false when the id is taken. */
  create(task: Task): Promise<boolean>;
  /** Runs `work` on the whole list and makes the writes it queues, all or
   * none. When another writer got in first the transaction is aborted and
   * `work` runs again on a fresh read - so it may run more than once, and
   * must not do anything but read and queue. */
  transaction<T>(
    work: (tasks: Task[], writes: TaskWrites) => T | Promise<T>,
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

/** A stored document as a task. Timestamps come back as ISO strings, to the
 * microsecond; `taskFromData` evens them out to the millisecond the rest of
 * the code writes. */
export const decodeTask = (doc: RestDocument): Task =>
  taskFromData(
    doc.name.slice(doc.name.lastIndexOf("/") + 1),
    decodeFields(doc.fields),
  );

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

  /** Every task, or those a `condition` picks. */
  async function listAll(
    transaction?: string,
    where?: object,
  ): Promise<Task[]> {
    const from = [{ collectionId: TASKS_COLLECTION }];
    const response = await read(
      ":runQuery",
      { structuredQuery: { from, where } },
      transaction,
    );
    const rows = (await response.json()) as { document?: RestDocument }[];
    return rows.flatMap((row) =>
      row.document ? [decodeTask(row.document)] : [],
    );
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

  // The copy `list()` answers from, read at `at`. `changes` counts its
  // changes, so that a read begun before one is not kept over it.
  let copy: { at: number; tasks: Task[] } | undefined;
  let changes = 0;
  let pending: Promise<Task[]> | undefined;

  function keep(tasks: Task[], at: number, since: number) {
    if (changes !== since) return;
    copy = { at, tasks };
    changes++;
    pending = undefined;
  }

  /** What a commit wrote, into the copy. */
  function wrote(tasks: readonly Task[]) {
    if (copy) copy = { at: copy.at, tasks: withWritten(copy.tasks, tasks) };
    changes++;
    pending = undefined;
  }

  /** The copy while it is fresh, or a read that every caller until it lands
   * shares. */
  function list(): Promise<Task[]> {
    if (copy && clock() - copy.at < ttl) {
      return Promise.resolve([...copy.tasks]);
    }
    if (!pending) {
      const at = clock();
      const since = changes;
      const reading = listAll().then((tasks) => {
        keep(tasks, at, since);
        return tasks;
      });
      const done = () => {
        if (pending === reading) pending = undefined;
      };
      reading.then(done, done);
      pending = reading;
    }
    return pending.then((tasks) => [...tasks]);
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

    list,

    async create(task) {
      if (!(await attempt(":commit", { writes: [write(task, false)] }))) {
        return false;
      }
      wrote([task]);
      return true;
    },

    transaction: (work) =>
      transact(async (transaction, writes) => {
        const at = clock();
        const since = changes;
        const tasks = await listAll(transaction);
        // A copy for `list()` too: the list as it was at `at`.
        keep(tasks, at, since);
        return work([...tasks], writes);
      }),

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

const toDoc = (doc: RestDocument): Doc => ({
  id: doc.name.slice(doc.name.lastIndexOf("/") + 1),
  data: decodeFields(doc.fields),
});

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

export const connectTasks = (env: NodeJS.ProcessEnv = process.env): TaskStore =>
  restTaskStore({ ...opsConnection(env), ttl: listTtl(env) });
