import { holdRequest } from "~~/server/utils/declarationDecisionRequest";
import { peopleById, reviewRow } from "~~/server/utils/declarationOverview";
import { readingsOfAnotherDay } from "~~/server/utils/declarationPublish";
import type { HeldCropRow } from "~~/shared/declarations";

/**
 * The crops that give a page another birth date, as its row on
 * /admin/oswiadczenia decides them: on the list of other dates, and where
 * `conflicting_reading` holds it. One not compared with the page since its
 * date or the reading changed is listed as one nobody decides yet
 * (`decidable`). Admins only, checked before anything is read: the pages'
 * dates and what readers typed are read here.
 */
export default defineEventHandler(async (event): Promise<HeldCropRow[]> => {
  const { id, db } = await holdRequest(event);
  const page = await db.collection("nodes").doc(id).get();
  const born = page.get("birthDate");
  if (typeof born !== "string" || !born) return [];
  const crops = await readingsOfAnotherDay(db, id, born.trim());
  const people = await peopleById(
    db,
    crops.flatMap(
      (crop) => (crop.get("personIds") as string[] | undefined) ?? [],
    ),
  );
  return crops.map((crop) => ({
    ...reviewRow(crop, people),
    decidable:
      !!crop.get("pageMatch") && crop.get(`pageOutcomes.${id}`) === "different",
  }));
});
