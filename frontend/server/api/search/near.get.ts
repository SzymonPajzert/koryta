import { z } from "zod";
import { getFirestore } from "firebase-admin/firestore";
import {
  editorFreshCachedEventHandler,
  wantsLatest,
} from "~~/server/utils/handlers";
import { getValidatedQuery } from "h3";
import { nearSearch } from "~~/server/utils/nearSearch";

const queryValidator = z.object({
  q: z.string().optional().default(""),
});

// Asked by the search box once `/api/search` has found nothing, and apart from
// it for three reasons: the pickers call that route and need its exact answers,
// a query that finds something stays as it was to the byte, and a forgiven
// search stays something that can be counted.
//
// The same reader rule and the same cache as `/api/search`, whose hits these
// are: the answer to a miss changes the moment the page it could not find is
// created, and an editor is who creates it. An editor's drafts come only with
// `latest` and the token, as they do there.
export default editorFreshCachedEventHandler(async (event) => {
  const query = await getValidatedQuery(event, (q) => queryValidator.parse(q));
  const includeDrafts = await wantsLatest(event);
  return nearSearch(getFirestore("koryta-pl"), query.q, includeDrafts);
});
