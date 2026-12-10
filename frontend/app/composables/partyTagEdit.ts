import type { Person } from "~~/shared/model";
import {
  partyFieldsFor,
  partyTags,
  statedPartyFields,
} from "~~/shared/partyTags";
import { authRequest, useAuthState } from "~/composables/auth";

/** A person's party tags, and correcting them on the page.
 *
 * Each change goes to /api/revisions/create, as the pencil's form does: live
 * for an admin where the server applies their edits, and otherwise a proposal
 * whose preview the page opens. */
export function usePartyTagEdit(
  person: () => Person | undefined,
  /** The parties only a backing PKW recorded ties the person to. */
  onlyBacked: () => string[],
  applied: () => void,
) {
  const route = useRoute();
  const router = useRouter();
  const { isAdmin } = useAuthState();

  const tags = computed(() => partyTags(person(), onlyBacked()));
  const saving = ref(false);
  const error = ref("");

  async function save(full: string[], pale: string[]) {
    const stored = person();
    if (!stored?.id || saving.value) return;
    const fields = statedPartyFields(
      stored,
      partyFieldsFor(stored, { full, pale }, onlyBacked()),
    );

    saving.value = true;
    error.value = "";
    try {
      const response = await authRequest<{ id: string; applied?: boolean }>(
        "/api/revisions/create",
        {
          method: "POST",
          body: { node_id: stored.id, apply: isAdmin.value, ...fields },
        },
      );
      if (response.applied) {
        applied();
      } else {
        await router.push({
          path: route.path,
          query: { ...route.query, revisionId: response.id },
        });
      }
    } catch (e) {
      error.value =
        (e as { data?: { message?: string } } | null)?.data?.message ??
        "Nie udało się zapisać zmiany.";
    } finally {
      saving.value = false;
    }
  }

  const lists = (except?: string) => {
    const rest = tags.value.filter(({ party }) => party !== except);
    const named = (pale: boolean) =>
      rest.filter((tag) => !!tag.tie === pale).map((tag) => tag.party);
    return { full: named(false), pale: named(true) };
  };

  return {
    tags,
    saving,
    error,
    /** Makes a party the person's own, or only a tie. Adds one they lack. */
    set(party: string, own: boolean) {
      const { full, pale } = lists(party);
      (own ? full : pale).push(party);
      return save(full, pale);
    },
    remove(party: string) {
      const { full, pale } = lists(party);
      return save(full, pale);
    },
  };
}
