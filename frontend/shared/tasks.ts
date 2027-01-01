/** The owner's own to-do list: what is left to deploy, run, decide or build,
 * and what has to happen before what.
 *
 * It lives in its own Firestore database, `agent-tasks`, next to the site's
 * `koryta-pl` rather than in it. Agents write to it (through the `koryta` MCP
 * server) and they may only read the site's data, and IAM can be narrowed to
 * a database but not to a collection. It also keeps the list out of the
 * nightly export that every pipeline and agent reads: an entry may name a
 * rules hole or research about a person.
 *
 * Everything here is plain data and pure functions, shared by the page
 * (/admin/zadania), the server routes behind it and the MCP tools, so that the
 * three agree on what "ready" means and on which dependencies are refused.
 */
import { z } from "zod";

/** Not `ops`: Firestore refuses database ids shorter than four characters. */
export const OPS_DATABASE = "agent-tasks";
export const TASKS_COLLECTION = "tasks";

/** What sort of thing is to be done.
 * - `action`: a step on production or infrastructure - deploy, upload, run a
 *   migration, grant a role.
 * - `merge`: a branch to land on main. The branch is in `branches`, and a
 *   check of main (`mergeCheck`) says how much of it is there already.
 * - `task`: work in a checkout - code, a pipeline, research.
 * - `decision`: a question only the owner can answer, with the answers to
 *   pick from in `options` where there are some.
 * - `idea`: worth doing some day, nobody committed to it.
 * - `goal`: where a group of tasks leads - "contracts on production". Nothing
 *   to do in itself: it depends on the tasks that lead to it, which is what
 *   groups them, and is reached once they are done. */
export const TASK_KINDS = [
  "action",
  "merge",
  "task",
  "decision",
  "idea",
  "goal",
] as const;
export type TaskKind = (typeof TASK_KINDS)[number];

/** One answer a decision offers. The key is the letter its body uses for it
 * („A: …”, „B: …”), so the two read alike. */
export type TaskOption = { key: string; title: string };

/** The answer picked, when and by whom. */
export type TaskPick = { key: string; at: string; by: TaskActor };

/** How much of a merge's branches the last check found on main.
 * - `merged`: every commit, or the same change under another id - branches
 *   land as rewritten copies, so ancestry alone would say none of it is.
 * - `partial`: some of them.
 * - `open`: none.
 * - `gone`: the branch is no longer on GitHub. */
export const MERGE_STATES = ["merged", "partial", "open", "gone"] as const;
export type MergeState = (typeof MERGE_STATES)[number];

export type MergeCheck = {
  state: MergeState;
  branches: {
    name: string;
    state: MergeState;
    /** Commits on the branch that main does not have by ancestry. */
    commits: number;
    /** How many of those have the same change on main. */
    landed: number;
  }[];
  /** When, and against which commit of main. */
  checkedAt: string;
  main: string;
};

/** Who can do it: the owner (his credentials, access or judgement) or an agent
 * on the dev box, end to end. */
export const TASK_WHO = ["owner", "agent"] as const;
export type TaskWho = (typeof TASK_WHO)[number];

export const TASK_STATUSES = [
  "open",
  "doing",
  "parked",
  "done",
  "dropped",
] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

/** Closed means nobody has to act on it again, either way. A task depending on
 * a dropped one is not held up by it: whatever it waited for is not coming, so
 * it is for whoever reads it to decide what that means. */
export const CLOSED_STATUSES: readonly TaskStatus[] = ["done", "dropped"];

export const isClosed = (task: Pick<Task, "status">) =>
  CLOSED_STATUSES.includes(task.status);

/** Whether a task no longer holds up what waits on it: closed, or a decision
 * with an option picked - the work that follows from the pick can start, while
 * the decision itself stays open until that work is done. */
export const isSettled = (task: Pick<Task, "status" | "kind" | "picked">) =>
  isClosed(task) || (task.kind === "decision" && !!task.picked);

/** How soon a task wants doing, when sooner than the rest; unset is normal.
 * - `urgent` („Pilne”): harm that grows while it waits - personal data
 *   exposed, wrong data written to the site every night, production broken -
 *   or a deadline missed or a few days away. A handful at a time.
 * - `high` („Ważne”): on a goal's critical path, unblocking many others, or a
 *   deadline within weeks.
 *
 * A level also reaches everything the task waits on, a goal's included: what
 * holds up an urgent task is urgent too (see `taskStates`). */
export const TASK_PRIORITIES = ["urgent", "high"] as const;
export type TaskPriority = (typeof TASK_PRIORITIES)[number];

/** What a form or a tool offers: the levels, and `normal` for none. */
export const PRIORITY_CHOICES = [...TASK_PRIORITIES, "normal"] as const;
export type PriorityChoice = (typeof PRIORITY_CHOICES)[number];

/** Higher is sooner: 2 urgent, 1 high, 0 normal. */
export const priorityLevel = (priority: TaskPriority | null | undefined) =>
  priority === "urgent" ? 2 : priority === "high" ? 1 : 0;

/** Who made a change: the owner on the page, or an agent through the MCP
 * server, optionally with a label saying which (a session id, say). */
export type TaskActor = "owner" | "agent" | `agent:${string}`;

export type TaskLogEntry = {
  /** ISO timestamp. */
  at: string;
  by: TaskActor;
  text: string;
};

export type Task = {
  /** A slug made from the first title, never changed - it is what
   * `dependsOn` and the links (`/admin/zadania#t-<id>`) point at. */
  id: string;
  title: string;
  /** Context and the exact commands, as plain text. */
  body: string;
  kind: TaskKind;
  who: TaskWho;
  status: TaskStatus;
  /** Ids of the tasks that have to be closed before this one can start. */
  dependsOn: string[];
  tags: string[];
  /** Links, `#fb-` report links, file paths - anything to open. */
  links: string[];
  /** Branches (bookmarks) the task is about, by name - which lets something
   * later notice when one of them lands on main. */
  branches: string[];
  /** Hand-set order within a list: lower comes first; unset sorts after. */
  rank?: number;
  /** How soon it wants doing; unset is normal. */
  priority?: TaskPriority;
  /** Who set `priority`: an agent may raise a level, but not lower one the
   * owner set. */
  prioritySetBy?: TaskActor;
  /** What a decision asks, in a sentence, shown above its answers; the
   * title stands in for it where there is none. */
  question?: string;
  /** A decision's answers. */
  options?: TaskOption[];
  /** The key of the option the agent who filed it would pick. */
  recommended?: string;
  /** The option picked. A picked decision holds nothing up any more, but it
   * stays in progress until what waits on it is closed, so it can still be
   * changed while that work goes on. */
  picked?: TaskPick;
  /** For a merge: what the last check of main found. */
  mergeCheck?: MergeCheck;
  /** Where the task came from: a session, a memory note, a report. */
  source?: string;
  createdAt: string;
  updatedAt: string;
  /** When it was closed, if it is. */
  closedAt?: string;
  createdBy: TaskActor;
  log: TaskLogEntry[];
};

/** A task as /admin/zadania lists it: its text and its history, most of what
 * a task weighs, come once it is opened. */
export type ListedTask = Omit<Task, "body" | "log"> &
  Partial<Pick<Task, "body" | "log">>;

/** Whether a listed task's text and history are in. */
export const isWhole = (task: ListedTask): task is Task =>
  task.body !== undefined && task.log !== undefined;

const isoTime = (value: unknown): string | undefined => {
  if (typeof value !== "string") return undefined;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
};

const stringList = (value: unknown): string[] =>
  Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string")
    : [];

const oneOf = <T extends string>(
  values: readonly T[],
  value: unknown,
  fallback: T,
): T => (values.includes(value as T) ? (value as T) : fallback);

/** A priority in the history's words: „Priorytet: zwykły → pilny.” */
const PRIORITY_WORDS: Record<PriorityChoice, string> = {
  normal: "zwykły",
  high: "ważny",
  urgent: "pilny",
};

const priorityWord = (priority: TaskPriority | null | undefined) =>
  PRIORITY_WORDS[priority ?? "normal"];

/** The line a change of priority leaves in the history; a new task's has no
 * "before". */
const PRIORITY_LINE = /^Priorytet: (?:\S+ → )?(\S+)\.$/;

/** The priority the history last gave a task, and who gave it - for a
 * document with no `priority` field.
 *
 * Whatever wrote it last may come from before priorities: an MCP server
 * started from an older checkout, or the page before its rollout. Those write
 * the whole document back with the fields they know, which drops the level -
 * but they keep the history, and every change of priority is logged there. */
function loggedPriority(
  log: readonly TaskLogEntry[],
): Pick<Task, "priority" | "prioritySetBy"> {
  for (const entry of [...log].reverse()) {
    const word = PRIORITY_LINE.exec(entry.text)?.[1];
    const choice = PRIORITY_CHOICES.find((c) => PRIORITY_WORDS[c] === word);
    if (!choice) continue;
    return choice === "normal"
      ? {}
      : { priority: choice, prioritySetBy: entry.by };
  }
  return {};
}

/** A stored task, from its document's data with the times as ISO strings.
 * Fills in what an older or hand-edited document lacks, and replaces values
 * it does not know, rather than failing: one odd document should not take
 * the whole list down. */
export function taskFromData(id: string, data: Record<string, unknown>): Task {
  const epoch = new Date(0).toISOString();
  const actor = (value: unknown): TaskActor =>
    typeof value === "string" && /^(owner|agent)(:|$)/.test(value)
      ? (value as TaskActor)
      : "agent";
  const task: Task = {
    id,
    title: typeof data.title === "string" && data.title ? data.title : id,
    body: typeof data.body === "string" ? data.body : "",
    kind: oneOf(TASK_KINDS, data.kind, "task"),
    who: oneOf(TASK_WHO, data.who, "owner"),
    status: oneOf(TASK_STATUSES, data.status, "open"),
    dependsOn: stringList(data.dependsOn),
    tags: stringList(data.tags),
    links: stringList(data.links),
    branches: stringList(data.branches),
    createdAt: isoTime(data.createdAt) ?? epoch,
    updatedAt: isoTime(data.updatedAt) ?? epoch,
    createdBy: actor(data.createdBy),
    log: Array.isArray(data.log)
      ? (data.log as unknown[]).map((raw) => {
          const entry = (raw ?? {}) as Record<string, unknown>;
          return {
            at: isoTime(entry.at) ?? epoch,
            by: actor(entry.by),
            text: String(entry.text ?? ""),
          };
        })
      : [],
  };
  if (typeof data.rank === "number") task.rank = data.rank;
  if (TASK_PRIORITIES.includes(data.priority as TaskPriority)) {
    task.priority = data.priority as TaskPriority;
    task.prioritySetBy = actor(data.prioritySetBy);
  } else if (data.priority === undefined) {
    Object.assign(task, loggedPriority(task.log));
  }
  if (typeof data.source === "string") task.source = data.source;
  const closedAt = isoTime(data.closedAt);
  if (closedAt) task.closedAt = closedAt;
  if (typeof data.question === "string" && data.question.trim()) {
    task.question = data.question;
  }
  const options = optionList(data.options);
  if (options.length > 0) task.options = options;
  if (
    typeof data.recommended === "string" &&
    options.some((o) => o.key === data.recommended)
  ) {
    task.recommended = data.recommended;
  }
  const picked = (data.picked ?? null) as Record<string, unknown> | null;
  if (picked && options.some((o) => o.key === picked.key)) {
    task.picked = {
      key: String(picked.key),
      at: isoTime(picked.at) ?? epoch,
      by: actor(picked.by),
    };
  }
  const check = (data.mergeCheck ?? null) as Record<string, unknown> | null;
  if (check && MERGE_STATES.includes(check.state as MergeState)) {
    task.mergeCheck = {
      state: check.state as MergeState,
      branches: (Array.isArray(check.branches) ? check.branches : []).map(
        (raw) => {
          const b = (raw ?? {}) as Record<string, unknown>;
          return {
            name: String(b.name ?? ""),
            state: oneOf(MERGE_STATES, b.state, "open"),
            commits: Number(b.commits) || 0,
            landed: Number(b.landed) || 0,
          };
        },
      ),
      checkedAt: isoTime(check.checkedAt) ?? epoch,
      main: String(check.main ?? ""),
    };
  }
  return task;
}

/** A stored list of options, with anything that is not one left out. */
function optionList(value: unknown): TaskOption[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((raw) => {
    const option = (raw ?? {}) as Record<string, unknown>;
    return typeof option.key === "string" && typeof option.title === "string"
      ? [{ key: option.key, title: option.title }]
      : [];
  });
}

export const TASK_ID_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const TASK_ID_MAX = 80;
/** How much history one task keeps. A task is one document, and a document
 * has a size limit; the oldest entries go first. */
export const LOG_KEEP = 200;

const id = z
  .string()
  .max(TASK_ID_MAX)
  .regex(TASK_ID_PATTERN, "an id is lowercase words joined by hyphens");
const title = z.string().trim().min(1).max(200);
const body = z.string().max(20_000);
const tags = z.array(z.string().trim().min(1).max(40)).max(12);
const links = z.array(z.string().trim().min(1).max(500)).max(30);
const branches = z.array(z.string().trim().min(1).max(100)).max(20);
const dependsOn = z.array(id).max(50);
/** A level, or `normal` - null too - for none. */
const priority = z
  .enum(PRIORITY_CHOICES)
  .nullable()
  .transform((value) => (value === "normal" ? null : value));
const optionKey = z.string().trim().min(1).max(3);
/** A decision's answers, each under its own key. */
const options = z
  .array(z.object({ key: optionKey, title: z.string().trim().min(1).max(300) }))
  .max(8)
  .refine(
    (list) => new Set(list.map((o) => o.key)).size === list.length,
    "every option needs its own key",
  );

export const taskCreateSchema = z.object({
  /** A slug to use instead of one made from the title. */
  id: id.optional(),
  title,
  body: body.default(""),
  kind: z.enum(TASK_KINDS).default("task"),
  who: z.enum(TASK_WHO).default("owner"),
  status: z.enum(TASK_STATUSES).default("open"),
  dependsOn: dependsOn.default([]),
  tags: tags.default([]),
  links: links.default([]),
  branches: branches.default([]),
  rank: z.number().finite().optional(),
  priority: priority.optional(),
  source: z.string().max(500).optional(),
  question: z.string().trim().max(300).optional(),
  options: options.optional(),
  /** The key of the option the one filing it would pick. */
  recommended: optionKey.optional(),
});
export type TaskCreate = z.input<typeof taskCreateSchema>;

export const taskPatchSchema = z
  .object({
    title: title.optional(),
    body: body.optional(),
    kind: z.enum(TASK_KINDS).optional(),
    who: z.enum(TASK_WHO).optional(),
    status: z.enum(TASK_STATUSES).optional(),
    tags: tags.optional(),
    links: links.optional(),
    branches: branches.optional(),
    /** `null` takes the task out of the hand-set order. */
    rank: z.number().finite().nullable().optional(),
    /** `normal` or `null` takes the priority away. */
    priority: priority.optional(),
    /** The whole list, as the page's editor has it. */
    dependsOn: dependsOn.optional(),
    /** Or changes to it, as an agent says "this also waits for that". */
    addDependsOn: dependsOn.optional(),
    removeDependsOn: dependsOn.optional(),
    /** A line for the task's history. */
    note: z.string().trim().min(1).max(2000).optional(),
    /** What a decision asks; empty or `null` takes it away. */
    question: z.string().trim().max(300).nullable().optional(),
    /** A decision's answers, all of them; an empty list takes them away. */
    options: options.optional(),
    /** `null` takes the recommendation away. */
    recommended: optionKey.nullable().optional(),
    /** The key of the option picked; `null` takes the pick back. */
    pick: optionKey.nullable().optional(),
  })
  .refine(
    (patch) =>
      Object.values(patch as Record<string, unknown>).some(
        (value) => value !== undefined,
      ),
    { message: "nothing to change" },
  );
export type TaskPatch = z.input<typeof taskPatchSchema>;

const POLISH_LETTERS: Record<string, string> = {
  ą: "a",
  ć: "c",
  ę: "e",
  ł: "l",
  ń: "n",
  ó: "o",
  ś: "s",
  ź: "z",
  ż: "z",
};

/** Lowercase ASCII words, with Polish letters folded rather than dropped
 * (`ł` has no decomposition, so NFKD alone would lose it). */
export function foldWords(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[ąćęłńóśźż]/g, (letter) => POLISH_LETTERS[letter]!)
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

/** The words of a text, each once: what the page's search looks for a word
 * in, and a third shorter than the text. */
export const searchWords = (text: string): string =>
  [...new Set(foldWords(text))].join(" ");

/** An id for a new task, from its title: the first words, cut at a word so
 * that it stays readable in a link. */
export function taskSlug(text: string, max = 60): string {
  let slug = "";
  for (const word of foldWords(text)) {
    const next = slug ? `${slug}-${word}` : word;
    if (next.length > max) break;
    slug = next;
  }
  return slug || foldWords(text).join("").slice(0, max) || "zadanie";
}

/** `base`, or `base-2`, `base-3`… if that is taken. */
export function uniqueTaskId(base: string, taken: ReadonlySet<string>): string {
  if (!taken.has(base)) return base;
  for (let n = 2; ; n++) {
    const candidate = `${base.slice(0, TASK_ID_MAX - `-${n}`.length)}-${n}`;
    if (!taken.has(candidate)) return candidate;
  }
}

/** What a task is waiting on right now.
 * - `ready`: open or in progress, and everything it depends on is closed.
 * - `blocked`: open or in progress, with something it depends on still open.
 * - `parked`: put aside on purpose, whatever its dependencies.
 * - `closed`: done or dropped. */
export type Readiness = "ready" | "blocked" | "parked" | "closed";

export type TaskState<T extends ListedTask = Task> = {
  readiness: Readiness;
  /** What it waits for that is not closed yet. */
  blockers: T[];
  /** Dependencies naming no task that exists. Ignored for readiness - a task
   * waiting on nothing that can ever close would wait forever. */
  missing: string[];
  /** The tasks that wait for this one. */
  dependents: T[];
  /** What the lists sort it by: its own priority, or a higher one it takes
   * from what it holds up. Null is normal. */
  priority: TaskPriority | null;
  /** When `priority` is taken from elsewhere: the tasks and goals with that
   * level of their own that wait on this one, directly or through others. */
  priorityFrom: T[];
};

/** The levels tasks take from what they hold up: from each open task with a
 * priority of its own - a goal as much as any other - to everything it waits
 * on, directly or through others, so that the head of an urgent chain comes
 * up, and so does every step towards an urgent goal.
 *
 * Only while they are in the way. A closed task holds nothing up, and passes
 * nothing on. A parked one is put aside on purpose: it takes the level of
 * what it holds up, which is worth seeing, but passes nothing on - nobody is
 * to work on what it waits for until it is taken up again. */
function passedPriorities<T extends ListedTask>(
  tasks: readonly T[],
  byId: ReadonlyMap<string, T>,
): Map<string, { level: TaskPriority; from: T[] }> {
  const passed = new Map<string, { level: TaskPriority; from: T[] }>();
  for (const source of tasks) {
    const level = source.priority;
    if (!level || isSettled(source) || source.status === "parked") continue;
    const seen = new Set([source.id]);
    const queue = [...source.dependsOn];
    while (queue.length > 0) {
      const task = byId.get(queue.pop()!);
      if (!task || seen.has(task.id) || isSettled(task)) continue;
      seen.add(task.id);
      const got = passed.get(task.id);
      if (!got || priorityLevel(level) > priorityLevel(got.level)) {
        passed.set(task.id, { level, from: [source] });
      } else if (got.level === level) {
        got.from.push(source);
      }
      if (task.status !== "parked") queue.push(...task.dependsOn);
    }
  }
  return passed;
}

export function taskStates<T extends ListedTask>(
  tasks: readonly T[],
): Map<string, TaskState<T>> {
  const byId = new Map(tasks.map((task) => [task.id, task]));
  const dependents = new Map<string, T[]>();
  for (const task of tasks) {
    for (const dep of task.dependsOn) {
      if (!dependents.has(dep)) dependents.set(dep, []);
      dependents.get(dep)!.push(task);
    }
  }
  const passed = passedPriorities(tasks, byId);
  const states = new Map<string, TaskState<T>>();
  for (const task of tasks) {
    const known = task.dependsOn.flatMap((dep) => byId.get(dep) ?? []);
    const blockers = known.filter((dep) => !isSettled(dep));
    let readiness: Readiness;
    if (isClosed(task)) readiness = "closed";
    else if (task.status === "parked") readiness = "parked";
    else readiness = blockers.length > 0 ? "blocked" : "ready";
    const own = task.priority ?? null;
    const got = passed.get(task.id);
    const taken =
      got && priorityLevel(got.level) > priorityLevel(own) ? got : null;
    states.set(task.id, {
      readiness,
      blockers,
      missing: task.dependsOn.filter((dep) => !byId.has(dep)),
      dependents: dependents.get(task.id) ?? [],
      priority: taken?.level ?? own,
      priorityFrom: taken?.from ?? [],
    });
  }
  return states;
}

/** Every task `taskId` waits on, directly or through the ones it waits on -
 * for a goal, the tasks that lead to it. Ids naming no task are left out. */
export function taskAncestors(
  tasks: readonly Pick<Task, "id" | "dependsOn">[],
  taskId: string,
): Set<string> {
  const byId = new Map(tasks.map((task) => [task.id, task]));
  const found = new Set<string>();
  const queue = [...(byId.get(taskId)?.dependsOn ?? [])];
  while (queue.length > 0) {
    const id = queue.pop()!;
    const task = byId.get(id);
    if (!task || found.has(id) || id === taskId) continue;
    found.add(id);
    queue.push(...task.dependsOn);
  }
  return found;
}

/** How far a goal has got: of the tasks that lead to it, how many are
 * closed. Goals among them are not counted - they are milestones on the way,
 * with nothing to do in themselves. */
export function goalProgress(
  tasks: readonly ListedTask[],
  goalId: string,
): { closed: number; total: number } {
  const ancestors = taskAncestors(tasks, goalId);
  const counted = tasks.filter(
    (task) => ancestors.has(task.id) && task.kind !== "goal",
  );
  return {
    closed: counted.filter(isClosed).length,
    total: counted.length,
  };
}

/** The chain of ids that `task` depending on `dependsOn` would close into a
 * loop, from the task back to itself, or null if there is none. A loop would
 * leave every task on it waiting for the others for good. */
export function dependencyCycle(
  tasks: readonly Pick<Task, "id" | "dependsOn">[],
  taskId: string,
  dependsOn: readonly string[],
): string[] | null {
  const edges = new Map(tasks.map((task) => [task.id, task.dependsOn]));
  edges.set(taskId, [...dependsOn]);
  // Walk what the new dependencies depend on, and so on; reaching the task
  // again is the loop. Depth first, so the path is the one that got there.
  const seen = new Set<string>();
  const walk = (id: string, path: string[]): string[] | null => {
    if (id === taskId) return [taskId, ...path];
    if (seen.has(id)) return null;
    seen.add(id);
    for (const next of edges.get(id) ?? []) {
      const found = walk(next, [...path, next]);
      if (found) return found;
    }
    return null;
  };
  for (const dep of dependsOn) {
    const found = walk(dep, [dep]);
    if (found) return found;
  }
  return null;
}

/** Why `dependsOn` cannot be the dependency list of `taskId`, in words for
 * whoever asked, or null when it can.
 *
 * Only what is added to `before` is judged: taking a dependency away never
 * makes a loop, and a list that already names a task nobody can find should
 * not stop every other edit of the task. */
export function dependencyProblem(
  tasks: readonly Pick<Task, "id" | "dependsOn">[],
  taskId: string,
  dependsOn: readonly string[],
  before: readonly string[] = [],
): string | null {
  const added = dependsOn.filter((dep) => !before.includes(dep));
  if (added.length === 0) return null;
  if (added.includes(taskId)) return "Zadanie nie może czekać na siebie.";
  const known = new Set(tasks.map((task) => task.id));
  const unknown = added.filter((dep) => !known.has(dep));
  if (unknown.length > 0) return `Nie ma takich zadań: ${unknown.join(", ")}.`;
  const cycle = dependencyCycle(tasks, taskId, dependsOn);
  if (cycle) {
    return (
      "To zamknęłoby pętlę - każde zadanie w niej czekałoby na pozostałe: " +
      cycle.join(" → ") +
      "."
    );
  }
  return null;
}

const unique = <T>(values: readonly T[]) => [...new Set(values)];

/** The dependency list a patch asks for, from the task's current one. */
export function patchedDependsOn(
  current: readonly string[],
  patch: Pick<TaskPatch, "dependsOn" | "addDependsOn" | "removeDependsOn">,
): string[] {
  const base = patch.dependsOn ?? current;
  const removed = new Set(patch.removeDependsOn ?? []);
  return unique([...base, ...(patch.addDependsOn ?? [])]).filter(
    (dep) => !removed.has(dep),
  );
}

/** A new dependency list as what to add and what to take away, rather than
 * the list itself. The page may be showing a task as it was minutes ago; sent
 * whole, its list would quietly undo a dependency an agent has added since. */
export function dependencyChange(
  before: readonly string[],
  after: readonly string[],
): Pick<TaskPatch, "addDependsOn" | "removeDependsOn"> {
  const add = after.filter((dep) => !before.includes(dep));
  const remove = before.filter((dep) => !after.includes(dep));
  return {
    ...(add.length > 0 && { addDependsOn: add }),
    ...(remove.length > 0 && { removeDependsOn: remove }),
  };
}

const sameList = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((value, index) => value === b[index]);

export type TaskEdit = Pick<
  Task,
  | "title"
  | "body"
  | "kind"
  | "who"
  | "dependsOn"
  | "tags"
  | "links"
  | "branches"
  | "priority"
  | "question"
  | "options"
  | "recommended"
>;

const sameOptions = (
  a: readonly TaskOption[] = [],
  b: readonly TaskOption[] = [],
) =>
  a.length === b.length &&
  a.every((o, i) => o.key === b[i]!.key && o.title === b[i]!.title);

/** What an edit of `task` changed, and nothing else - so that saving a form
 * opened on an older copy leaves alone the fields somebody else changed
 * meanwhile. Null when nothing changed. */
export function taskEditPatch(task: Task, edited: TaskEdit): TaskPatch | null {
  const patch: TaskPatch = dependencyChange(task.dependsOn, edited.dependsOn);
  for (const key of ["title", "body", "kind", "who"] as const) {
    if (edited[key] !== task[key]) {
      (patch as Record<string, unknown>)[key] = edited[key];
    }
  }
  for (const key of ["tags", "links", "branches"] as const) {
    if (!sameList(edited[key], task[key])) patch[key] = [...edited[key]];
  }
  if ((edited.priority ?? null) !== (task.priority ?? null)) {
    patch.priority = edited.priority ?? null;
  }
  if ((edited.question ?? "") !== (task.question ?? "")) {
    patch.question = edited.question || null;
  }
  if (!sameOptions(edited.options, task.options)) {
    patch.options = [...(edited.options ?? [])];
  }
  if ((edited.recommended ?? null) !== (task.recommended ?? null)) {
    patch.recommended = edited.recommended ?? null;
  }
  return Object.keys(patch).length > 0 ? patch : null;
}

const STATUS_WORDS: Record<TaskStatus, string> = {
  open: "otwarte",
  doing: "w toku",
  parked: "odłożone",
  done: "zrobione",
  dropped: "porzucone",
};

/** The task a patch makes, and the lines it adds to the history. Pure: the
 * callers read the task, apply this and write back what changed. */
export function applyTaskPatch(
  task: Task,
  patch: z.output<typeof taskPatchSchema>,
  by: TaskActor,
  now: string,
): { task: Task; logged: TaskLogEntry[] } {
  const next: Task = { ...task, updatedAt: now };
  const logged: TaskLogEntry[] = [];
  const log = (text: string) => logged.push({ at: now, by, text });

  for (const key of ["title", "body", "kind", "who"] as const) {
    if (patch[key] !== undefined)
      (next as Record<string, unknown>)[key] = patch[key];
  }
  for (const key of ["tags", "links", "branches"] as const) {
    if (patch[key] !== undefined) next[key] = unique(patch[key]);
  }
  if (patch.title !== undefined && patch.title !== task.title) {
    log(`Tytuł: „${task.title}” → „${patch.title}”.`);
  }
  if (patch.rank !== undefined) {
    if (patch.rank === null) delete next.rank;
    else next.rank = patch.rank;
  }
  if (patch.status !== undefined && patch.status !== task.status) {
    next.status = patch.status;
    log(
      `Status: ${STATUS_WORDS[task.status]} → ${STATUS_WORDS[patch.status]}.`,
    );
    if (isClosed(next)) next.closedAt = now;
    else delete next.closedAt;
  }
  // Logged whoever changes it: the line is also what brings the level back
  // after a writer that does not know the field drops it (`loggedPriority`).
  if (
    patch.priority !== undefined &&
    (patch.priority ?? undefined) !== task.priority
  ) {
    if (patch.priority) {
      next.priority = patch.priority;
      next.prioritySetBy = by;
    } else {
      delete next.priority;
      delete next.prioritySetBy;
    }
    log(
      `Priorytet: ${priorityWord(task.priority)} → ${priorityWord(patch.priority)}.`,
    );
  }
  applyOptions(next, task, patch, by, now, log);
  const deps = patchedDependsOn(task.dependsOn, patch);
  const added = deps.filter((dep) => !task.dependsOn.includes(dep));
  const removed = task.dependsOn.filter((dep) => !deps.includes(dep));
  if (added.length > 0 || removed.length > 0) {
    next.dependsOn = deps;
    if (added.length > 0) log(`Czeka też na: ${added.join(", ")}.`);
    if (removed.length > 0) log(`Już nie czeka na: ${removed.join(", ")}.`);
  }
  if (patch.note !== undefined) log(patch.note);
  next.log = [...task.log, ...logged].slice(-LOG_KEEP);
  return { task: next, logged };
}

/** What a patch does to a decision's options and its pick, on `next`.
 *
 * Picking an answer starts the decision: it is in progress until the work
 * that follows from it is done. Taking the pick back returns it to the list,
 * unless it was closed meanwhile. Options that no longer include the picked
 * or recommended key take those away with them. */
function applyOptions(
  next: Task,
  task: Task,
  patch: z.output<typeof taskPatchSchema>,
  by: TaskActor,
  now: string,
  log: (text: string) => void,
) {
  const title = (key: string) =>
    next.options?.find((o) => o.key === key)?.title ?? key;
  if (patch.question !== undefined) {
    if (patch.question) next.question = patch.question;
    else delete next.question;
  }
  if (patch.options !== undefined) {
    if (patch.options.length > 0) next.options = patch.options;
    else delete next.options;
    const keys = new Set(patch.options.map((o) => o.key));
    if (next.recommended && !keys.has(next.recommended)) {
      delete next.recommended;
    }
    if (next.picked && !keys.has(next.picked.key)) delete next.picked;
    if (!sameOptions(patch.options, task.options)) {
      log(
        patch.options.length > 0
          ? `Opcje: ${patch.options.map((o) => o.key).join(", ")}.`
          : "Bez opcji.",
      );
    }
  }
  if (patch.recommended !== undefined) {
    if (next.options?.some((o) => o.key === patch.recommended)) {
      next.recommended = patch.recommended!;
    } else {
      delete next.recommended;
    }
  }
  if (patch.pick === undefined) return;
  const before = task.picked?.key ?? null;
  if (patch.pick === before) return;
  if (patch.pick === null) {
    delete next.picked;
    if (next.status === "doing") next.status = "open";
    log(`Cofnięto wybór ${before}.`);
    return;
  }
  if (!next.options?.some((o) => o.key === patch.pick)) return;
  next.picked = { key: patch.pick, at: now, by };
  if (next.status === "open") next.status = "doing";
  log(
    before
      ? `Zmieniono wybór: ${before} → ${patch.pick}: ${title(patch.pick)}.`
      : `Wybrano ${patch.pick}: ${title(patch.pick)}.`,
  );
}

/** Why a task as it would be written cannot be, in words, or null. A merge
 * is of a branch: without one there is nothing for the check of main to look
 * for. */
export function taskProblem(task: Pick<Task, "kind" | "branches">) {
  return task.kind === "merge" && task.branches.length === 0
    ? "Merge potrzebuje gałęzi (branches)."
    : null;
}

/** The decisions a change has finished: answered, and everything that waits
 * on them is closed now. Each comes back closed, with the line saying why. */
export function finishedDecisions(
  tasks: readonly Task[],
  by: TaskActor,
  now: string,
): Task[] {
  const states = taskStates(tasks);
  return tasks.flatMap((task) => {
    if (task.kind !== "decision" || !task.picked || isClosed(task)) return [];
    const dependents = states.get(task.id)!.dependents;
    if (dependents.length === 0 || !dependents.every(isClosed)) return [];
    const { task: done } = applyTaskPatch(
      task,
      {
        status: "done",
        note: "Zamknięta: wszystko, co z niej wynikało, jest zamknięte.",
      },
      by,
      now,
    );
    return [done];
  });
}

/** A new task from a validated request. */
export function newTask(
  input: z.output<typeof taskCreateSchema>,
  taskId: string,
  by: TaskActor,
  now: string,
): Task {
  const task: Task = {
    id: taskId,
    title: input.title,
    body: input.body,
    kind: input.kind,
    who: input.who,
    status: input.status,
    dependsOn: unique(input.dependsOn),
    tags: unique(input.tags),
    links: unique(input.links),
    branches: unique(input.branches),
    createdAt: now,
    updatedAt: now,
    createdBy: by,
    log: [],
  };
  if (input.rank !== undefined) task.rank = input.rank;
  if (input.priority) {
    task.priority = input.priority;
    task.prioritySetBy = by;
    task.log = [
      { at: now, by, text: `Priorytet: ${priorityWord(input.priority)}.` },
    ];
  }
  if (input.source !== undefined) task.source = input.source;
  if (input.question) task.question = input.question;
  if (input.options && input.options.length > 0) {
    task.options = input.options;
    if (input.options.some((o) => o.key === input.recommended)) {
      task.recommended = input.recommended;
    }
  }
  if (isClosed(task)) task.closedAt = now;
  return task;
}

/** Words too common in task titles to say two of them are about one thing. */
const COMMON_WORDS = new Set([
  "the",
  "and",
  "for",
  "from",
  "with",
  "into",
  "onto",
  "after",
  "before",
  "that",
  "this",
  "run",
  "add",
  "make",
  "fix",
  "prod",
  "main",
  "merge",
  "deploy",
  "decide",
  "whether",
  "not",
  "all",
  "its",
  "their",
  "they",
  "when",
  "only",
]);

const titleWords = (text: string) =>
  new Set(foldWords(text).filter((w) => w.length > 2 && !COMMON_WORDS.has(w)));

/** Open tasks that look like the one about to be added: most of the telling
 * words of the titles in common, or a branch in common. An agent that finds
 * one should add to it rather than file the same thing twice. */
export function similarTasks(
  tasks: readonly Task[],
  candidate: Pick<Task, "title"> & Partial<Pick<Task, "branches">>,
  limit = 5,
): Task[] {
  const words = titleWords(candidate.title);
  const branchSet = new Set(candidate.branches ?? []);
  const scored = tasks
    .filter((task) => !isClosed(task))
    .map((task) => {
      const other = titleWords(task.title);
      const shared = [...words].filter((w) => other.has(w)).length;
      const union = new Set([...words, ...other]).size || 1;
      const branchHit = task.branches.some((b) => branchSet.has(b));
      return { task, score: shared / union + (branchHit ? 0.5 : 0) };
    })
    .filter(({ score }) => score >= 0.5);
  scored.sort(
    (a, b) => b.score - a.score || a.task.id.localeCompare(b.task.id),
  );
  return scored.slice(0, limit).map(({ task }) => task);
}

/** The most pressing first - by the priority in `states`, which a task may
 * take from what it holds up, or without them by its own - then hand-set
 * rank, then the older task, so a list reads the same way on every load. */
export function compareTasks(
  a: ListedTask,
  b: ListedTask,
  states?: ReadonlyMap<string, Pick<TaskState, "priority">>,
): number {
  const level = (task: ListedTask) =>
    priorityLevel(states ? states.get(task.id)?.priority : task.priority);
  const priority = level(b) - level(a);
  if (priority !== 0) return priority;
  const rank = (a.rank ?? Infinity) - (b.rank ?? Infinity);
  if (rank !== 0 && !Number.isNaN(rank)) return rank;
  return a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id);
}

/** The newest task first, whatever its rank: for going through what was
 * added lately and seeing that each one is acted on or closed. */
export function compareNewest(a: ListedTask, b: ListedTask): number {
  return b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id);
}

export type TaskSection =
  | "goals"
  | "mine"
  | "agents"
  | "blocked"
  | "decided"
  | "ideas"
  | "parked"
  | "closed";

/** Which list a task is shown in on /admin/zadania. Ideas get their own list
 * whatever they wait for: nobody committed to them, so they should not crowd
 * the lists of what is to be done. Goals too: there is nothing to do in one,
 * only in the tasks that lead to it. */
export function taskSection(
  task: ListedTask,
  state: Pick<TaskState, "readiness">,
): TaskSection {
  if (state.readiness === "closed") return "closed";
  if (state.readiness === "parked") return "parked";
  // Answered: what follows from it is under way, and it is kept in sight
  // until that is done, in case the answer needs changing.
  if (task.kind === "decision" && task.picked) return "decided";
  if (task.kind === "idea") return "ideas";
  if (task.kind === "goal") return "goals";
  if (state.readiness === "blocked") return "blocked";
  return task.who === "owner" ? "mine" : "agents";
}

/** Where a task is on the page, for a link to point at. */
export const taskAnchor = (taskId: string) => `t-${taskId}`;
export const taskUrl = (taskId: string, origin = "https://koryta.pl") =>
  `${origin}/admin/zadania#${taskAnchor(taskId)}`;
