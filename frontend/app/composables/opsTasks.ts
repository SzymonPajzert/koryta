import { computed, ref } from "vue";
import { authRequest } from "~/composables/auth";
import {
  compareTasks,
  dependencyProblem,
  isWhole,
  searchWords,
  taskSection,
  taskStates,
  type ListedTask,
  type Task,
  type TaskCreate,
  type TaskPatch,
  type TaskSection,
} from "~~/shared/tasks";

/** What the server said went wrong, in its own words where it gave some. */
function reason(error: unknown): string {
  const data = (error as { data?: { message?: string } } | null)?.data;
  if (data?.message) return data.message;
  return error instanceof Error ? error.message : String(error);
}

/** The owner's task list for /admin/zadania: the tasks, what each waits on,
 * the page's lists, and the writes. Every write shows what the server wrote
 * back rather than what was asked for, so a refused dependency (a loop, say)
 * never shows as drawn.
 *
 * The list comes without the tasks' texts and histories, four fifths of its
 * weight: `read` fetches them for a task being opened, and `loadWords` the
 * words of every text for the search. */
export function useOpsTasks() {
  const tasks = ref<ListedTask[]>([]);
  const pending = ref(true);
  const loadError = ref("");
  const saving = ref<Record<string, boolean>>({});
  const snackbar = ref(false);
  const snackbarText = ref("");

  const fail = (message: string) => {
    snackbarText.value = message;
    snackbar.value = true;
  };

  const states = computed(() => taskStates(tasks.value));
  const byId = computed(() => new Map(tasks.value.map((t) => [t.id, t])));

  const sections = computed(() => {
    const lists: Record<TaskSection, ListedTask[]> = {
      goals: [],
      mine: [],
      agents: [],
      blocked: [],
      decided: [],
      ideas: [],
      parked: [],
      closed: [],
    };
    const order = [...tasks.value].sort((a, b) =>
      compareTasks(a, b, states.value),
    );
    for (const task of order) {
      lists[taskSection(task, states.value.get(task.id)!)].push(task);
    }
    // Closed ones newest first: they are history, read from the latest.
    lists.closed.sort((a, b) =>
      (b.closedAt ?? b.updatedAt).localeCompare(a.closedAt ?? a.updatedAt),
    );
    return lists;
  });

  async function load() {
    pending.value = true;
    loadError.value = "";
    try {
      const answer = await authRequest<{ tasks: ListedTask[] }>(
        "/api/ops/tasks/list",
        { method: "GET" },
      );
      tasks.value = answer.tasks;
    } catch (error) {
      loadError.value = `Nie udało się wczytać zadań: ${reason(error)}`;
    } finally {
      pending.value = false;
    }
  }

  // ---- a task opened ----

  const fetched = ref<Record<string, Task>>({});
  /** Why a task opened has no text, by its id; "" while it is asked again. */
  const unread = ref<Record<string, string>>({});
  const reading = new Set<string>();

  /** A task with its text and history, once they are in. Kept beside the
   * list: it may be newer than the line opened, which stays where it is. */
  const whole = (id: string): Task | undefined => {
    const listed = byId.value.get(id);
    return listed && isWhole(listed) ? listed : fetched.value[id];
  };

  async function read(id: string) {
    if (reading.has(id)) return;
    reading.add(id);
    unread.value[id] = "";
    try {
      const { task } = await authRequest<{ task: Task }>(
        "/api/ops/tasks/read",
        { method: "GET", query: { id }, timeout: 20_000 },
      );
      fetched.value[id] = task;
    } catch (error) {
      unread.value[id] = `Nie udało się wczytać zadania: ${reason(error)}`;
    } finally {
      reading.delete(id);
    }
  }

  // ---- the search ----

  const words = ref<Record<string, string> | null>(null);
  const wordsPending = ref(false);

  /** Asked for as somebody starts to search, and once. */
  async function loadWords() {
    if (words.value || wordsPending.value) return;
    wordsPending.value = true;
    try {
      const answer = await authRequest<{ words: Record<string, string> }>(
        "/api/ops/tasks/words",
        { method: "GET", timeout: 20_000 },
      );
      words.value = answer.words;
    } catch (error) {
      fail(`Nie udało się wczytać treści zadań: ${reason(error)}`);
    } finally {
      wordsPending.value = false;
    }
  }

  /** What the search looks for a word in, by task: its id, title, branches,
   * tags and text, which a task changed here came back with. */
  const searchable = computed(
    () =>
      new Map(
        tasks.value.map((task) => {
          const { id, title, body, branches, tags } = task;
          const own = [id, title, body ?? "", ...branches, ...tags].join(" ");
          const text = body === undefined ? words.value?.[id] : "";
          return [id, `${searchWords(own)} ${text ?? ""}`];
        }),
      ),
  );

  // ---- the writes ----

  const put = (task: Task) => {
    const index = tasks.value.findIndex((t) => t.id === task.id);
    if (index >= 0) tasks.value.splice(index, 1, task);
    else tasks.value.push(task);
  };

  async function create(input: TaskCreate): Promise<Task | null> {
    try {
      const { task } = await authRequest<{ task: Task }>(
        "/api/ops/tasks/create",
        { method: "POST", body: input },
      );
      put(task);
      return task;
    } catch (error) {
      fail(reason(error));
      return null;
    }
  }

  async function update(id: string, patch: TaskPatch): Promise<boolean> {
    saving.value = { ...saving.value, [id]: true };
    try {
      const { task, also } = await authRequest<{ task: Task; also?: Task[] }>(
        "/api/ops/tasks/update",
        { method: "POST", body: { id, patch } },
      );
      put(task);
      // The decisions this change finished, closed with it.
      for (const decision of also ?? []) put(decision);
      return true;
    } catch (error) {
      fail(reason(error));
      return false;
    } finally {
      saving.value = { ...saving.value, [id]: false };
    }
  }

  /** `dependent` waits on `prerequisite` from now on. Refused here already
   * when the page can tell - a loop, the task itself - so the map does not
   * draw an arrow for a moment and take it back. */
  function connect(prerequisite: string, dependent: string) {
    const task = byId.value.get(dependent);
    if (!task || task.dependsOn.includes(prerequisite)) return;
    const problem = dependencyProblem(
      tasks.value,
      dependent,
      [...task.dependsOn, prerequisite],
      task.dependsOn,
    );
    if (problem) {
      fail(problem);
      return;
    }
    return update(dependent, { addDependsOn: [prerequisite] });
  }

  const disconnect = (prerequisite: string, dependent: string) =>
    update(dependent, { removeDependsOn: [prerequisite] });

  return {
    tasks,
    byId,
    states,
    sections,
    pending,
    loadError,
    whole,
    unread,
    read,
    searchable,
    wordsPending,
    loadWords,
    saving,
    snackbar,
    snackbarText,
    load,
    create,
    update,
    connect,
    disconnect,
  };
}

export type OpsTasks = ReturnType<typeof useOpsTasks>;
