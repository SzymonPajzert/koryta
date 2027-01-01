<template>
  <section ref="panel" class="bgpanel" data-blog-group-panel>
    <AdminSectionHead
      title="Grupa"
      :count="group ? group.counts.total : undefined"
      info="Osoby, które pokazuje osadzenie ::group. Bez logowania widać tylko opublikowane osoby i ich powiązania."
    >
      <v-btn
        v-if="postId"
        variant="tonal"
        :prepend-icon="mdiClipboardTextOutline"
        :aria-expanded="pasteOpen"
        data-group-paste-open
        @click="pasteOpen = !pasteOpen"
      >
        Wklej listę
      </v-btn>
    </AdminSectionHead>

    <p v-if="!postId" class="bgpanel__note" data-group-unsaved>
      Osoby dodasz po zapisaniu wpisu.
    </p>
    <template v-else>
      <v-progress-linear v-if="loading" indeterminate class="mb-2" />
      <v-alert
        v-if="loadError"
        type="error"
        variant="tonal"
        density="compact"
        class="mb-4"
      >
        {{ loadError }}
        <template #append>
          <v-btn variant="text" @click="load">Spróbuj ponownie</v-btn>
        </template>
      </v-alert>

      <div v-if="group" class="bgpanel__counts">
        <span data-group-counts>{{ countsLine }}</span>
        <v-btn
          v-if="live && group.counts.ready > 0"
          color="ink-sage"
          variant="flat"
          size="small"
          :loading="busy === 'publish'"
          :disabled="busy !== null"
          data-group-publish-ready
          @click="publishReady"
        >
          Opublikuj gotowych ({{ group.counts.ready }})
        </v-btn>
      </div>

      <div v-if="pasteOpen" class="bgpanel__paste" data-group-paste>
        <v-textarea
          v-model="pasteText"
          label="Lista osób"
          hint="Jedna osoba w linii: id lub adres strony, potem etykieta. Linie od „#” są pomijane."
          persistent-hint
          rows="6"
          max-rows="16"
          auto-grow
          class="bgpanel__mono"
          data-group-paste-text
        />
        <div class="bgpanel__row">
          <v-btn
            color="ink-sage"
            variant="flat"
            :loading="busy === 'paste'"
            :disabled="busy !== null || !pasteText.trim()"
            data-group-paste-send
            @click="sendPaste"
          >
            Dodaj z listy
          </v-btn>
        </div>
        <div v-if="pasted" role="status" data-group-paste-result>
          <p class="bgpanel__summary">{{ pasted.summary }}</p>
          <ul v-if="pasted.unread.length" class="bgpanel__unread">
            <li v-for="item in pasted.unread" :key="item.line">
              <code>{{ item.line }}</code> - {{ item.reason }}
            </li>
          </ul>
        </div>
      </div>

      <div class="bgpanel__add">
        <!-- In a box of ours: the picker hands its class to a child, which
             this component's styles do not reach. -->
        <div class="bgpanel__picker">
          <FormEntityPicker
            v-model="picked"
            entity="person"
            label="Dodaj osobę"
            density="compact"
            variant="outlined"
            hide-details
            data-group-pick
          />
        </div>
        <v-combobox
          v-model="pickedLabel"
          :items="labels"
          label="Etykieta"
          placeholder="wybierz lub wpisz"
          persistent-placeholder
          density="compact"
          variant="outlined"
          hide-details
          class="bgpanel__label-field"
          data-group-pick-label
        />
        <v-btn
          variant="tonal"
          :loading="busy === 'add'"
          :disabled="busy !== null || !picked"
          data-group-add
          @click="addOne"
        >
          Dodaj
        </v-btn>
      </div>

      <p
        v-if="group && !group.view.members.length"
        class="bgpanel__note"
        data-group-empty
      >
        Grupa jest pusta.
      </p>
      <v-table
        v-else-if="group"
        density="compact"
        class="bgpanel__table"
        data-group-table
      >
        <thead>
          <tr>
            <th>Osoba</th>
            <th>Etykieta</th>
            <th class="text-right">Powiązania</th>
            <th>Stan</th>
            <!-- Named, not hidden text: that is placed off the page, and past
                 the edge of a scrolled table it widens a phone's page. -->
            <th aria-label="Usuń"></th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="member in group.view.members"
            :key="member.person.id"
            :data-group-member="member.person.id"
          >
            <td>
              <a
                :href="member.person.url"
                target="_blank"
                rel="noopener"
                class="bgpanel__name"
                >{{ member.person.name }}</a
              >
              <PartyChip
                v-for="chip in listedChips(member.person)"
                :key="chip.party"
                :party="chip.party"
                :tie="chip.tie"
                class="bgpanel__chip"
              />
            </td>
            <td class="bgpanel__label-cell">
              <v-text-field
                v-if="editing === member.person.id"
                v-model="editedLabel"
                :aria-label="`Etykieta: ${member.person.name}`"
                density="compact"
                variant="outlined"
                hide-details
                autofocus
                data-group-label-input
                @keydown.enter.prevent="
                  closeLabel(member.person.id, member.label, true)
                "
                @keydown.esc="closeLabel(member.person.id, member.label, false)"
                @blur="
                  editing === member.person.id &&
                  saveLabel(member.person.id, member.label)
                "
              />
              <button
                v-else
                type="button"
                class="bgpanel__label"
                :aria-label="`${member.label ?? 'bez etykiety'}, zmień etykietę: ${member.person.name}`"
                :disabled="busy !== null"
                data-group-label
                @click="startEditing(member.person.id, member.label)"
              >
                {{ member.label ?? "-" }}
                <v-icon :icon="mdiPencilOutline" size="14" />
              </button>
            </td>
            <td class="text-right bgpanel__number">
              {{ member.connectionCount }}
            </td>
            <td>
              <v-chip
                v-if="member.person.draft"
                size="x-small"
                variant="flat"
                class="bg-surface-warning"
                >szkic strony</v-chip
              >
              <v-chip
                v-else-if="member.draft && live"
                size="x-small"
                variant="flat"
                class="bg-surface-muted"
                >do opublikowania</v-chip
              >
            </td>
            <td class="text-right">
              <v-btn
                :icon="mdiClose"
                variant="text"
                size="small"
                :aria-label="`Usuń z grupy: ${member.person.name}`"
                :disabled="busy !== null"
                data-group-remove
                @click="remove(member.person.id, member.person.name)"
              />
            </td>
          </tr>
        </tbody>
      </v-table>
    </template>
  </section>
</template>

<script setup lang="ts">
import { mdiClipboardTextOutline, mdiClose, mdiPencilOutline } from "@mdi/js";
import { authRequest } from "~/composables/auth";
import {
  BLOG_GROUP_BATCH,
  blogMemberLabelSchema,
  memberRefId,
  parseMemberLines,
} from "~~/shared/blogMembers";
import { listedChips } from "~~/shared/mainParty";
import type { Link, NodeType } from "~~/shared/model";
import type { BlogGroupAdmin } from "~~/server/api/admin/blog/group.get";
import type {
  BlogGroupChangeAnswer,
  BlogGroupChanged,
} from "~~/server/api/admin/blog/group.post";
import type { BlogPublished } from "~~/server/api/admin/blog/publish.post";
import { plural } from "~/utils/jobStyle";

/** Who a post's group holds, in the editor: add one, paste a list, relabel,
 * take out, and put live the members whose pages went live after the post.
 * Every change answers with the group as it now is, which the preview draws
 * too. */
const props = defineProps<{
  /** Null for a post not saved yet. */
  postId: string | null;
  /** The post is published. */
  live: boolean;
}>();

const group = defineModel<BlogGroupAdmin | null>("group", { default: null });

const emit = defineEmits<{ notify: [text: string, error?: boolean] }>();

const loading = ref(false);
const loadError = ref("");
const busy = ref<"add" | "paste" | "publish" | "label" | "remove" | null>(null);

/** The server's own words where it gave some. */
function messageOf(error: unknown): string {
  const data = (error as { data?: { message?: string } } | null)?.data;
  return data?.message ?? (error instanceof Error ? error.message : "");
}

let loads = 0;
/** The post the shown group was read for. */
let shownFor: string | null = null;
async function load() {
  const id = props.postId;
  const asked = ++loads;
  // Another post's rows would send their edits to this one.
  if (id !== shownFor || !id) {
    group.value = null;
    loadError.value = "";
    shownFor = id;
  }
  if (!id) return;
  loading.value = true;
  try {
    const answer = await authRequest<BlogGroupAdmin>("/api/admin/blog/group", {
      method: "GET",
      query: { id },
    });
    // Another post was opened meanwhile: its answer is the one to show.
    if (asked !== loads) return;
    group.value = answer;
    loadError.value = "";
  } catch (error) {
    if (asked !== loads) return;
    loadError.value = `Nie udało się wczytać grupy: ${messageOf(error)}`;
  } finally {
    if (asked === loads) loading.value = false;
  }
}
// Publishing the post puts its ready members live, so the counts move too.
watch(() => [props.postId, props.live], load, { immediate: true });

const countsLine = computed(() => {
  const counts = group.value?.counts;
  if (!counts) return "";
  const drafts = counts.total - counts.public;
  return `${counts.public} publicznie · ${drafts} ${plural(drafts, "szkic", "szkice", "szkiców")}`;
});

/** The labels the group uses, for picking one again. */
const labels = computed(() => [
  ...new Set(
    (group.value?.view.members ?? []).flatMap((member) =>
      member.label ? [member.label] : [],
    ),
  ),
]);

/** Sends a change, and shows the group as it is after it. Null where another
 * post was opened meanwhile: the answer is not about that one's group. */
async function change(body: {
  add?: { ref: string; label?: string | null }[];
  remove?: string[];
}): Promise<BlogGroupChanged | null> {
  const id = props.postId;
  const answer = await authRequest<BlogGroupChangeAnswer>(
    "/api/admin/blog/group",
    { body: { id, ...body } },
  );
  if (id !== props.postId) return null;
  group.value = answer.group;
  return answer.changed;
}

/** Runs one change, saying what went wrong if it did. */
async function run(what: typeof busy.value, work: () => Promise<void>) {
  busy.value = what;
  try {
    await work();
  } catch (error) {
    emit("notify", `Nie udało się: ${messageOf(error)}`, true);
  } finally {
    busy.value = null;
  }
}

const picked = ref<Link<NodeType> | undefined>();
const pickedLabel = ref<string | null>(null);

function addOne() {
  const person = picked.value;
  if (!person) return;
  const label = pickedLabel.value?.trim();
  return run("add", async () => {
    const changed = await change({
      add: [{ ref: person.id, ...(label ? { label } : {}) }],
    });
    if (!changed) return;
    // The next person may be picked already.
    if (picked.value?.id === person.id) picked.value = undefined;
    const refused = changed.unresolved[0];
    emit(
      "notify",
      refused
        ? `Nie dodano: ${refused.reason}.`
        : changed.added.length
          ? "Dodano."
          : changed.relabeled.length
            ? "Zmieniono etykietę."
            : "Ta osoba już jest w grupie.",
      !!refused,
    );
  });
}

const editing = ref<string | null>(null);
const editedLabel = ref("");

function startEditing(id: string, label: string | null) {
  editing.value = id;
  editedLabel.value = label ?? "";
}

/** Saves the label being edited, on Enter or on leaving the field; Escape
 * leaves it as it was. */
function saveLabel(id: string, current: string | null) {
  const label = blogMemberLabelSchema.safeParse(editedLabel.value);
  if (!label.success) {
    emit("notify", label.error.issues[0]?.message ?? "Zła etykieta.", true);
    return;
  }
  editing.value = null;
  if (label.data === (current ?? "")) return;
  return run("label", async () => {
    await change({ add: [{ ref: id, label: label.data || null }] });
  });
}

const panel = useTemplateRef<HTMLElement>("panel");

/** Focuses a row's control once the table has drawn the latest answer. */
async function focusRow(id: string, control: "label" | "remove") {
  await nextTick();
  panel.value
    ?.querySelector<HTMLElement>(
      `[data-group-member="${CSS.escape(id)}"] [data-group-${control}]`,
    )
    ?.focus();
}

/** Enter saves and Escape drops the edit; either way focus goes back to the
 * row's label, enabled again once the save is done. A blur moves focus
 * itself. */
async function closeLabel(id: string, current: string | null, save: boolean) {
  const post = props.postId;
  if (save) await saveLabel(id, current);
  else editing.value = null;
  if (editing.value !== id && post === props.postId) {
    await focusRow(id, "label");
  }
}

/** Takes a member out, then focuses the row now in its place: the focused
 * button went with the row. */
async function remove(id: string, name: string) {
  if (!window.confirm(`Usunąć z grupy: ${name}?`)) return;
  const post = props.postId;
  const at =
    group.value?.view.members.findIndex((m) => m.person.id === id) ?? -1;
  await run("remove", async () => {
    await change({ remove: [id] });
  });
  if (post !== props.postId) return;
  const members = group.value?.view.members ?? [];
  if (members.some((m) => m.person.id === id)) return focusRow(id, "remove");
  const next = members[Math.min(Math.max(at, 0), members.length - 1)];
  if (next) return focusRow(next.person.id, "label");
  // The table is gone with its last row.
  await nextTick();
  panel.value?.querySelector<HTMLElement>("[data-group-pick] input")?.focus();
}

const NOTHING_CHANGED: BlogGroupChanged = {
  added: [],
  relabeled: [],
  unchanged: [],
  removed: [],
  published: [],
  unresolved: [],
};

const pasteOpen = ref(false);
const pasteText = ref("");
const pasted = ref<{
  summary: string;
  unread: { line: string; reason: string }[];
} | null>(null);

/** The pasted list in one request: the lines the server cannot use are
 * listed back with the reason, the rest are added or relabeled. */
function sendPaste() {
  const unread: { line: string; reason: string }[] = [];
  const add: { ref: string; label?: string }[] = [];
  const lineOf = new Map<string, string>();
  for (const entry of parseMemberLines(pasteText.value)) {
    const label =
      entry.label === undefined
        ? undefined
        : blogMemberLabelSchema.safeParse(entry.label);
    const reason = !memberRefId(entry.ref)
      ? "nie rozpoznano adresu"
      : label && !label.success
        ? label.error.issues[0]?.message
        : undefined;
    if (reason) {
      unread.push({ line: entry.line, reason });
      continue;
    }
    add.push({
      ref: entry.ref,
      ...(label?.success && label.data ? { label: label.data } : {}),
    });
    lineOf.set(entry.ref, entry.line);
  }
  if (add.length > BLOG_GROUP_BATCH) {
    emit("notify", `Najwyżej ${BLOG_GROUP_BATCH} osób naraz.`, true);
    return;
  }
  return run("paste", async () => {
    const changed = add.length ? await change({ add }) : NOTHING_CHANGED;
    if (!changed) return;
    unread.push(
      ...changed.unresolved.map(({ ref, reason }) => ({
        line: lineOf.get(ref) ?? ref,
        reason,
      })),
    );
    pasted.value = {
      summary: [
        `Dodano: ${changed.added.length}`,
        `Nowa etykieta: ${changed.relabeled.length}`,
        `Bez zmian: ${changed.unchanged.length}`,
        `Nie wczytano: ${unread.length}`,
      ].join(" · "),
      unread,
    };
  });
}

/** The members whose pages went live since the post did. */
function publishReady() {
  return run("publish", async () => {
    const answer = await authRequest<BlogPublished>("/api/admin/blog/publish", {
      body: { id: props.postId, published: true },
    });
    emit("notify", `Opublikowano: ${answer.membersPublished}.`);
    await load();
  });
}
</script>

<style scoped>
.bgpanel__note {
  color: rgb(var(--v-theme-ink-neutral));
  font-size: 0.875rem;
  margin: 0 0 16px;
}

.bgpanel__counts {
  align-items: center;
  color: rgb(var(--v-theme-ink-neutral));
  display: flex;
  flex-wrap: wrap;
  font-size: 0.875rem;
  gap: 8px 16px;
  margin-bottom: 16px;
}

.bgpanel__paste {
  margin-bottom: 24px;
}

/* A pasted list is columns: a code font keeps an id and its label lined up. */
.bgpanel__mono :deep(textarea) {
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 0.875rem;
}

.bgpanel__row {
  margin-top: 12px;
}

.bgpanel__summary {
  font-weight: 500;
  margin: 12px 0 4px;
}

.bgpanel__unread {
  font-size: 0.875rem;
  overflow-wrap: anywhere;
  padding-left: 1.25rem;
}

.bgpanel__add {
  align-items: center;
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-bottom: 16px;
}

.bgpanel__picker {
  flex: 1 1 280px;
  min-width: 0;
}

.bgpanel__label-field {
  flex: 0 1 200px;
}

.bgpanel__name {
  color: inherit;
  font-weight: 500;
}

/* PartyChip clips, so inline after the name its baseline is its bottom edge
   and it would ride above the words. */
.bgpanel__chip {
  font-size: 12px;
  margin-left: 4px;
  vertical-align: middle;
}

.bgpanel__label-cell {
  min-width: 160px;
}

.bgpanel__label {
  align-items: center;
  border-radius: 4px;
  display: inline-flex;
  gap: 4px;
  min-height: 32px;
  padding: 0 4px;
}

.bgpanel__label:hover {
  background: rgb(var(--v-theme-surface-muted));
}

.bgpanel__label:focus-visible {
  outline: 2px solid rgb(var(--v-theme-ink-strong));
}

.bgpanel__number {
  font-variant-numeric: tabular-nums;
}
</style>
