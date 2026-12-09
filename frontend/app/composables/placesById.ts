import { computed, toValue, type MaybeRefOrGetter } from "vue";
import { useCurrentUser, useIsCurrentUserLoaded } from "vuefire";
import { authHeaders } from "~/composables/auth";
import type { Company } from "~~/shared/model";

/** The places `ids` names, each read from its own `/api/nodes/<id>`: about a
 * kilobyte apiece, where the list of every place is megabytes.
 *
 * Keyed by the id asked for, which for a page merged away is not the id it
 * answers with. A place the reader may not see is left out, as the list
 * leaves it out. Nothing is asked until the reader is known, because a signed
 * in reader is asked for with `latest`, which a draft needs.
 */
export function usePlacesById(
  ids: MaybeRefOrGetter<readonly string[] | null | undefined>,
) {
  const user = useCurrentUser();
  const authReady = useIsCurrentUserLoaded();
  const scope = computed(() => {
    if (!authReady.value) return undefined;
    return user.value ? "latest" : "public";
  });
  const asked = computed(() => toValue(ids) ?? []);

  const { data } = useAsyncData(
    () => `places-by-id:${scope.value ?? "-"}:${asked.value.join(",")}`,
    async (_nuxtApp, { signal }) => {
      const wanted = asked.value;
      if (!scope.value || wanted.length === 0) return {};
      const headers = await authHeaders(user.value);
      const query = scope.value === "latest" ? { latest: "true" } : undefined;
      const found = await Promise.all(
        wanted.map(async (id) => {
          try {
            const { node } = await $fetch<{ node: Company }>(
              `/api/nodes/${encodeURIComponent(id)}`,
              { query, headers, signal },
            );
            return [id, node] as const;
          } catch {
            return undefined;
          }
        }),
      );
      return Object.fromEntries(
        found.filter((entry) => entry !== undefined),
      ) as Record<string, Company>;
    },
    { server: false, lazy: true, default: () => ({}) },
  );

  return computed<Record<string, Company>>(() => data.value ?? {});
}
