import type { RevisionChange } from "~~/shared/revisionChanges";

/** The fields an approval was refused over, from the 409
 * /api/revisions/approve answers when approving would erase them; null for
 * any other failure. ofetch parks the response body on `data`, and the
 * server's own `data` sits inside it. */
export function erasedFieldsOf(err: unknown): RevisionChange[] | null {
  const failure = err as {
    statusCode?: number;
    status?: number;
    data?: { data?: { erased?: unknown } };
  } | null;
  if ((failure?.statusCode ?? failure?.status) !== 409) return null;
  const erased = failure?.data?.data?.erased;
  return Array.isArray(erased) && erased.length > 0
    ? (erased as RevisionChange[])
    : null;
}
