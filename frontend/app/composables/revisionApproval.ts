import { authRequest } from "~/composables/auth";
import { erasedFieldsOf } from "~/utils/erasedFields";
import type { Proposal } from "~~/shared/proposals";
import type { RevisionChange } from "~~/shared/revisionChanges";

/** Approving a revision, for the three lists that offer it: the review queue,
 * an entry's history and its relations.
 *
 * The server refuses an approval that would take fields off the entry, and
 * names them. `RevisionEraseDialog`, bound to `eraseOpen` and `eraseDialog`,
 * lists them, and its confirm sends the approval again with the fields the
 * reviewer has seen. One that arrived meanwhile is refused and listed again.
 *
 * @param deciding the revision being decided on, for the buttons that spin.
 *   The caller's own, because its rejections share it.
 * @param approved what the list does once an approval went through.
 * @param failed any other refusal.
 */
export function useRevisionApproval(options: {
  deciding: Ref<string | null>;
  approved: (proposal: Proposal, publish: boolean) => unknown;
  failed: (err: unknown) => void;
}) {
  const refused = ref<{
    proposal: Proposal;
    publish: boolean;
    erased: RevisionChange[];
  } | null>(null);
  const eraseOpen = ref(false);

  async function approve(
    proposal: Proposal,
    { publish }: { publish: boolean },
    overwriteNewer?: string[],
  ) {
    options.deciding.value = proposal.id;
    try {
      await authRequest("/api/revisions/approve", {
        body: {
          revision_id: proposal.id,
          ...(publish ? { publish: true } : {}),
          ...(overwriteNewer ? { overwriteNewer } : {}),
        },
      });
      eraseOpen.value = false;
      await options.approved(proposal, publish);
    } catch (err) {
      const erased = erasedFieldsOf(err);
      if (erased) {
        refused.value = { proposal, publish, erased };
        eraseOpen.value = true;
      } else {
        options.failed(err);
      }
    } finally {
      options.deciding.value = null;
    }
  }

  function confirmErase() {
    const ask = refused.value;
    if (!ask) return;
    const seen = ask.erased.map(({ field }) => field);
    void approve(ask.proposal, { publish: ask.publish }, seen);
  }

  const eraseDialog = computed(() => ({
    erased: refused.value?.erased ?? [],
    publish: refused.value?.publish,
    targetName: refused.value?.proposal.targetName,
    loading:
      !!refused.value && options.deciding.value === refused.value.proposal.id,
  }));

  return { approve, eraseOpen, eraseDialog, confirmErase };
}
