import { z } from "zod";
import { getFirestore } from "firebase-admin/firestore";
import {
  editorFreshCachedEventHandler,
  wantsLatest,
} from "~~/server/utils/handlers";
import { getValidatedQuery } from "h3";
import { searchHit, searchNodes } from "~~/server/utils/nameSearch";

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

  const nodes = await searchNodes(getFirestore("koryta-pl"), query.q, {
    limit: query.limit,
    includeDrafts,
  });
  return nodes.map((node) => searchHit(node, includeDrafts));
});
