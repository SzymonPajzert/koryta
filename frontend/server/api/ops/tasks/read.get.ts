import { z } from "zod";
import { defineEventHandler, getValidatedQuery } from "h3";
import { requireOwner } from "~~/server/utils/auth";
import { readTask } from "~~/server/utils/opsTasks";
import { TASK_ID_PATTERN } from "~~/shared/tasks";

const queryValidator = z.object({ id: z.string().regex(TASK_ID_PATTERN) });

/** One task whole, for the page to open. */
export default defineEventHandler(async (event) => {
  await requireOwner(event);
  const { id } = await getValidatedQuery(event, (query) =>
    queryValidator.parse(query),
  );
  return { task: await readTask(id) };
});
