import { defineEventHandler } from "h3";
import { requireOwner } from "~~/server/utils/auth";
import { listTasks } from "~~/server/utils/opsTasks";
import type { ListedTask } from "~~/shared/tasks";

/** The owner's whole task list, closed tasks included: the page works out
 * what waits on what from all of them. Without their texts and histories, four
 * fifths of it all, which `read` gives with the task that is opened, and
 * `words` to the search.
 *
 * Read whole all the same: a history can hold a priority the rest of the
 * document has lost (`taskFromData`). */
export default defineEventHandler(async (event) => {
  await requireOwner(event);
  const tasks = await listTasks();
  return {
    tasks: tasks.map(
      ({ body: _body, log: _log, ...listed }): ListedTask => listed,
    ),
  };
});
