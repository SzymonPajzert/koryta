import { anonymousRequest } from "~/composables/auth";
import type { PersonDeclarations } from "~~/shared/declarations";

/** The anchor the header's line points down to, on the section that lists
 * the declarations with the articles. */
export const DECLARATIONS_ANCHOR = "oswiadczenia-majatkowe";

/** A published person's asset declarations on BIP
 * (`/api/nodes/<id>/declarations`), for the line under their facts and for
 * the section that lists the documents with the articles: one key, so the two
 * share one request.
 *
 * Fetched with the page - by the server for a reader who lands on it, and
 * awaited with the node by EntityDetailView on a client-side navigation - so
 * the line and the documents are in the first render. Asked for in the
 * browser only, they arrived after the page was drawn and pushed everything
 * under the facts down: 0.17 of layout shift on a desktop, 0.05 on a phone,
 * on every page with a declaration. Without a token: the endpoint answers
 * everybody alike, and `authRequest` waits for Firebase, which never settles
 * on the server. The endpoint answers 404 for a page that is not public or has
 * nothing to show, which here is simply nothing; any other failure stays an
 * error rather than passing for that.
 *
 * `dedupe: "defer"`, and within one render the answer reused: the view, the
 * line and the section each ask under the one key, and the server asked again
 * for each one that came after the first answer. Only in the server's render
 * and in hydration - on a later visit the page asks afresh, so a declaration
 * published in between shows. */
export function usePersonDeclarations(nodeId: string) {
  return useAsyncData<PersonDeclarations | null>(
    `person-declarations-${nodeId}`,
    () =>
      anonymousRequest<PersonDeclarations>(
        `/api/nodes/${nodeId}/declarations`,
        { method: "GET" },
      ).catch((error: { statusCode?: number }) => {
        if (error.statusCode === 404) return null;
        throw error;
      }),
    {
      dedupe: "defer",
      default: () => null,
      getCachedData: (key, nuxtApp) =>
        (import.meta.server || nuxtApp.isHydrating) &&
        key in nuxtApp.payload.data
          ? nuxtApp.payload.data[key]
          : undefined,
    },
  );
}

/** The declarations once each, newest first: one file can serve two
 * candidacies of the same person, and the endpoint may list it for both. */
export function uniqueDeclarations(
  data: PersonDeclarations | null | undefined,
): PersonDeclarations["declarations"] {
  const seen = new Set<string>();
  return (data?.declarations ?? [])
    .filter((declaration) => {
      if (!declaration.url || seen.has(declaration.url)) return false;
      seen.add(declaration.url);
      return true;
    })
    .sort((a, b) => (b.year ?? 0) - (a.year ?? 0));
}
