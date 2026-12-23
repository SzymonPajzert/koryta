import { z } from "zod";
import {
  decideExtract,
  type DecidedExtract,
} from "~~/server/utils/declarationDecisions";
import {
  afterDecision,
  decisionRequest,
  PAGE_ID_PATTERN,
} from "~~/server/utils/declarationDecisionRequest";
import { restageCropPeople } from "~~/server/utils/declarationPeopleCount";
import { requeueQuietly } from "~~/server/utils/readingQueue";

const withdrawSchema = z
  .object({ pageId: z.string().regex(PAGE_ID_PATTERN).optional() })
  .default({});

/**
 * An admin takes a crop back from /admin/oswiadczenia: it is not the
 * person's, or not a declaration at all (`decideExtract`). With `pageId`, the
 * page whose row the admin decides on, it comes off that page and stays on
 * the others it names. Off every page, readers are not sent it again, its
 * reading stops counting, and it leaves the admin's lists. A public page that
 * linked it stops showing it, at once: the pages' cached answers are dropped
 * (`linkedOnAPage`). The page it came off has lost a reading all the same: it
 * moves in the people count, and its other crops in the readers' queue.
 * Admins only, checked before anything is read.
 */
export default defineEventHandler(async (event): Promise<DecidedExtract> => {
  const { uid, id, db } = await decisionRequest(event);
  const { pageId } = await readValidatedBody(event, (raw) =>
    withdrawSchema.parse(raw),
  );
  const decided = await decideExtract(db, {
    extractId: id,
    uid,
    decision: { verdict: "withdraw", pageId },
  });
  const pages = pageId ? [pageId] : [];
  await restageCropPeople(db, [id], pages);
  await requeueQuietly(db, pages);
  await afterDecision(db, id);
  return decided;
});
