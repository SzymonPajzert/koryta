import type { InjectionKey, Ref } from "vue";
import { useCurrentUser } from "vuefire";
import { authFetch } from "~/composables/auth";
import type { BlogGroup } from "~~/shared/blogGroup";

/** The post a body renders, for an embed that shows the post's own data:
 * provided by components/blog/Body.vue. */
export const BLOG_POST_CONTEXT: InjectionKey<{ slug: string }> =
  Symbol("blog-post");

/** A group handed down rather than fetched: the editor's preview, which has
 * it from /api/admin/blog/group, drafts and all. */
export const BLOG_GROUP_PRESET: InjectionKey<Readonly<Ref<BlogGroup | null>>> =
  Symbol("blog-group-preset");

/** The group of the post this embed sits in.
 *
 * Awaited, so the rows come with the page and nothing below them jumps. The
 * server renders it anonymously; once a signed-in reader is known in the
 * browser the query changes and the drafts are asked for (decision on
 * 2026-12-05), the public rows staying up meanwhile. `useCurrentUser` rather
 * than the whole auth state, which would open a Firestore subscription. */
export async function useBlogGroup(enabled: boolean) {
  const { slug } = inject(BLOG_POST_CONTEXT)!;
  const preset = inject(BLOG_GROUP_PRESET, null);
  if (preset) {
    return {
      group: computed(() => preset.value),
      failed: computed(() => false),
      refresh: async () => {},
    };
  }

  const user = useCurrentUser();
  // A boolean: auth settling on nobody (undefined, then null) asks nothing
  // again.
  const signedIn = computed(() => !!user.value);
  const { data, status, refresh } = await authFetch<BlogGroup>(
    `/api/blog/${encodeURIComponent(slug)}/group`,
    {
      key: `blog-group:${slug}`,
      query: computed(() => (signedIn.value ? { latest: "true" } : {})),
      immediate: enabled,
      // Or a sign-in would fetch for an embed that has nothing to show.
      ...(enabled ? {} : { watch: false as const }),
    },
  );
  return {
    group: computed(() => data.value ?? null),
    failed: computed(() => status.value === "error"),
    refresh: () => refresh(),
  };
}
