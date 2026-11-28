import { z } from "zod";
import { getFirestore } from "firebase-admin/firestore";
import {
  editorFreshCachedEventHandler,
  wantsLatest,
} from "~~/server/utils/handlers";
import { getValidatedQuery } from "h3";
import { searchHits, searchNodes } from "~~/server/utils/nameSearch";

const queryValidator = z.object({
  q: z.string().optional().default(""),
  limit: z.coerce.number().optional().default(20),
});

// Whoever is signed in is the one who may have just created the person they
// are searching for, and the picker searches before it offers to create - so
// the miss is already in the cache by the time they look again.
export default editorFreshCachedEventHandler(async (event) => {
  const query = await getValidatedQuery(event, (q) => queryValidator.parse(q));
  const includeDrafts = await wantsLatest(event);

  const db = getFirestore("koryta-pl");
  const nodes = await searchNodes(db, query.q, {
    limit: query.limit,
    includeDrafts,
  });
  return searchHits(db, nodes, includeDrafts);
});
