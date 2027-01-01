import { defineEventHandler } from "h3";
import { requireOwner } from "~~/server/utils/auth";
import { taskWords } from "~~/server/utils/opsTasks";

/** What is said in each task, for the page's search: asked for once somebody
 * searches, as it is more than the whole list. */
export default defineEventHandler(async (event) => {
  await requireOwner(event);
  return { words: await taskWords() };
});
