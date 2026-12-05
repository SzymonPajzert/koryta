<template>
  <div class="blog-editor w-100">
    <header class="blog-editor__head">
      <div class="blog-editor__title">
        <h1>Blog</h1>
        <InfoBubble label="Blog">
          Wpisy z plików w content/blog zmienia się w repozytorium.
        </InfoBubble>
      </div>
      <p class="blog-editor__lead">Wpisy pisane na stronie.</p>
    </header>

    <v-alert v-if="loadError" type="error" variant="tonal" class="mb-4">
      {{ loadError }}
    </v-alert>
    <v-alert
      v-if="postError"
      type="error"
      variant="tonal"
      class="mb-4"
      data-blog-post-error
    >
      {{ postError }}
    </v-alert>
    <v-progress-linear v-if="loading" indeterminate class="mb-4" />

    <div class="d-flex align-center flex-wrap ga-2 mb-6">
      <v-select
        :model-value="postId"
        :items="postItems"
        item-title="title"
        item-value="id"
        label="Wpis"
        placeholder="Nowy, niezapisany"
        no-data-text="Nie ma jeszcze wpisów."
        persistent-placeholder
        density="compact"
        variant="outlined"
        hide-details
        :readonly="held"
        class="blog-editor__picker"
        data-blog-picker
        @update:model-value="openPost"
      />
      <v-btn
        :prepend-icon="mdiPlus"
        variant="tonal"
        :disabled="held"
        data-blog-new
        @click="openPost(null)"
      >
        Nowy wpis
      </v-btn>
    </div>

    <v-alert
      v-if="shadowed"
      type="warning"
      variant="tonal"
      density="compact"
      class="mb-4"
      data-blog-shadowed
    >
      Pod {{ blogPostPath(form.slug) }} czytelnicy widzą wpis z repozytorium.
    </v-alert>

    <!-- Side by side from md up; on a narrower screen one at a time, with a
         switch (decision on 2026-12-06). Both stay mounted, so the form and
         the preview keep their state. -->
    <v-btn-toggle
      v-if="!mdAndUp"
      v-model="pane"
      mandatory
      divided
      variant="outlined"
      density="comfortable"
      class="blog-editor__panes mb-4"
      data-blog-panes
    >
      <v-btn value="edycja" class="text-none">Edycja</v-btn>
      <v-btn value="podglad" class="text-none">Podgląd</v-btn>
    </v-btn-toggle>

    <v-row :inert="loading">
      <v-col v-show="mdAndUp || pane === 'edycja'" cols="12" md="6">
        <AdminSectionHead v-if="mdAndUp" title="Edycja" />
        <v-text-field
          v-model="form.title"
          label="Tytuł"
          :counter="200"
          :error-messages="fieldErrors.title"
          data-blog-title
        />
        <v-text-field
          :model-value="form.slug"
          label="Adres"
          prefix="/blog/"
          :readonly="published"
          :hint="published ? 'Opublikowany wpis nie zmienia adresu.' : ''"
          persistent-hint
          :error-messages="slugErrors"
          class="mb-2"
          data-blog-slug
          @update:model-value="typeSlug"
        />
        <div class="d-flex flex-wrap column-gap-4">
          <v-text-field
            v-model="form.date"
            label="Data"
            type="date"
            :error-messages="fieldErrors.date"
            class="blog-editor__date"
            data-blog-date
          />
          <v-combobox
            v-model="form.authors"
            label="Autorzy"
            :items="[TEAM]"
            multiple
            chips
            closable-chips
            :error-messages="fieldErrors.authors"
            class="blog-editor__authors"
            data-blog-authors
          />
        </div>
        <v-textarea
          v-model="form.description"
          label="Opis"
          rows="2"
          auto-grow
          :counter="400"
          hint="Pod tytułem, na /blog i w podglądzie linku"
          :error-messages="fieldErrors.description"
          data-blog-description
        />
        <v-text-field
          v-model="form.image"
          label="Obrazek"
          placeholder="/social-card.png"
          hint="Plik z frontend/public"
          :error-messages="fieldErrors.image"
          data-blog-image
        />
        <v-textarea
          v-model="form.content"
          label="Treść"
          rows="16"
          max-rows="40"
          auto-grow
          hint="Markdown, jak w plikach content/blog"
          persistent-hint
          class="blog-editor__markdown"
          data-blog-content
        />

        <v-alert
          v-if="problems.length > 0"
          type="warning"
          variant="tonal"
          title="Do poprawienia"
          class="mt-4"
          data-blog-problems
        >
          <ul class="blog-editor__problems">
            <li v-for="problem in problems" :key="problem">{{ problem }}</li>
          </ul>
        </v-alert>
        <v-alert
          v-if="staleMessage"
          type="error"
          variant="tonal"
          class="mt-4"
          data-blog-stale
        >
          {{ staleMessage }}
          <template #append>
            <v-btn
              variant="text"
              :disabled="held"
              data-blog-reload
              @click="reload"
            >
              Wczytaj ponownie
            </v-btn>
          </template>
        </v-alert>

        <div class="blog-editor__actions">
          <v-btn
            color="ink-sage"
            variant="flat"
            :loading="busy === 'save'"
            :disabled="saveDisabled"
            data-blog-save
            @click="save"
          >
            Zapisz
          </v-btn>
          <v-btn
            v-if="!published"
            variant="tonal"
            :loading="busy === 'publish'"
            :disabled="publishDisabled"
            data-blog-publish
            @click="ask('publish')"
          >
            Opublikuj
          </v-btn>
          <template v-else>
            <v-btn
              variant="tonal"
              :loading="busy === 'unpublish'"
              :disabled="held"
              data-blog-unpublish
              @click="ask('unpublish')"
            >
              Wycofaj publikację
            </v-btn>
            <v-btn
              variant="text"
              :href="blogPostPath(form.slug)"
              target="_blank"
              rel="noopener"
              :append-icon="mdiOpenInNew"
              data-blog-open
            >
              Otwórz wpis
            </v-btn>
          </template>
          <span v-if="dirty" class="text-caption text-medium-emphasis">
            Niezapisane zmiany
          </span>
        </div>
      </v-col>

      <v-col v-show="mdAndUp || pane === 'podglad'" cols="12" md="6">
        <AdminSectionHead v-if="mdAndUp" title="Podgląd" />
        <v-alert
          v-if="previewError"
          type="error"
          variant="tonal"
          density="compact"
          class="mb-4"
        >
          {{ previewError }}
        </v-alert>
        <div v-if="previewPost" class="blog-editor__sheet" data-blog-preview>
          <!-- No timeout: the last preview stays up until the next one is
               ready, so typing does not make it flicker. -->
          <Suspense>
            <BlogArticle :key="previewKey" :post="previewPost" title-tag="p" />
          </Suspense>
        </div>
        <p v-else class="blog-editor__empty" data-blog-preview-empty>
          Podgląd pojawi się, gdy napiszesz treść.
        </p>
      </v-col>
    </v-row>

    <AdminBlogGroupPanel
      v-model:group="groupAdmin"
      :post-id="postId"
      :live="published"
      :inert="loading"
      class="mt-8"
      @notify="notify"
    />

    <v-dialog v-model="confirmOpen" max-width="480">
      <v-card
        :title="confirmCopy.title"
        :text="confirmCopy.text"
        data-blog-confirm
      >
        <template #actions>
          <v-spacer />
          <v-btn text="Anuluj" variant="text" @click="confirmOpen = false" />
          <v-btn
            :text="confirmCopy.action"
            color="ink-sage"
            variant="flat"
            data-blog-confirm-yes
            @click="publish(confirmAction === 'publish')"
          />
        </template>
      </v-card>
    </v-dialog>

    <v-snackbar
      v-model="toast.open"
      :color="toast.error ? 'error' : 'success'"
      timeout="6000"
    >
      {{ toast.text }}
    </v-snackbar>
  </div>
</template>

<script setup lang="ts">
import { mdiOpenInNew, mdiPlus } from "@mdi/js";
import { useEventListener, watchDebounced } from "@vueuse/core";
import { useDisplay } from "vuetify";
import { authRequest } from "~/composables/auth";
import {
  blogPostInputSchema,
  type BlogPost,
  type BlogPostInput,
} from "~~/shared/blog";
import { longDate, warsawDate } from "~~/shared/dates";
import { blogPostPath, createSlug } from "~~/shared/slugs";
import { BLOG_GROUP_PRESET } from "~/composables/blogGroup";
import type { BlogGroupAdmin } from "~~/server/api/admin/blog/group.get";
import type { BlogEditable } from "~~/server/api/admin/blog/post.get";
import type { BlogPostListed } from "~~/server/api/admin/blog/posts.get";
import type { BlogPreview } from "~~/server/api/admin/blog/preview.post";
import type { BlogPublished } from "~~/server/api/admin/blog/publish.post";
import type { BlogSaved } from "~~/server/api/admin/blog/save.post";

definePageMeta({ middleware: "admin" });

useHead({ title: "Blog (Admin)" });

/** Who a new post is signed by until somebody says otherwise. */
const TEAM = "Zespół Koryta.pl";
/** How long typing pauses before the preview is asked for, in ms. */
const PREVIEW_DELAY = 600;
const LEAVE = "Masz niezapisane zmiany. Wyjść bez zapisu?";
/** The longest address a post may have; see blogPostInputSchema. */
const SLUG_MAX = 80;

type Form = {
  title: string;
  slug: string;
  date: string;
  authors: string[];
  description: string;
  image: string;
  /** No field of their own: kept as the post has them. */
  tags: string[];
  content: string;
};

const blankForm = (): Form => ({
  title: "",
  slug: "",
  date: warsawDate(),
  authors: [TEAM],
  description: "",
  image: "",
  tags: [],
  content: "",
});

const formOf = ({ meta, content }: BlogEditable): Form => ({
  title: meta.title,
  slug: meta.slug,
  date: meta.date,
  authors: [...meta.authors],
  description: meta.description,
  image: meta.image ?? "",
  tags: [...(meta.tags ?? [])],
  content,
});

/** The title as an address, cut at a word to the length one may have. */
function slugOf(title: string): string {
  const slug = createSlug(title);
  if (slug.length <= SLUG_MAX) return slug;
  const cut = slug.lastIndexOf("-", SLUG_MAX);
  return cut > 0 ? slug.slice(0, cut) : slug.slice(0, SLUG_MAX);
}

/** What the server said, in its own words where it gave some. */
function answerOf(error: unknown): {
  status: number | undefined;
  message: string;
  field: string | undefined;
  problems: string[];
} {
  const failure = error as {
    statusCode?: number;
    data?: {
      message?: string;
      data?: { field?: string; problems?: string[] };
    };
  } | null;
  return {
    status: failure?.statusCode,
    message:
      failure?.data?.message ??
      (error instanceof Error ? error.message : String(error)),
    field: failure?.data?.data?.field,
    problems: failure?.data?.data?.problems ?? [],
  };
}

const route = useRoute();
const router = useRouter();
const { mdAndUp } = useDisplay();

/** Which of the two a narrow screen shows. */
const pane = ref<"edycja" | "podglad">("edycja");

const posts = ref<BlogPostListed[]>([]);
/** A post is on its way, the first one or another. The form is inert until it
 * is here: it takes the place of whatever is typed. */
const loading = ref(true);
const loadError = ref("");
/** Why the post asked for did not open. Its own, so that asking for the next
 * one clears it and not the list's `loadError`. */
const postError = ref("");

/** The post open in the form, null for a new one. */
const postId = ref<string | null>(null);
/** The revision it was opened at, which a save names. */
const baseRevisionId = ref<string | null>(null);
const published = ref(false);
const shadowed = ref(false);
const form = reactive<Form>(blankForm());
/** The form as last loaded or saved. */
const savedForm = ref(JSON.stringify(form));
const dirty = computed(() => JSON.stringify(form) !== savedForm.value);

// The date and the state under the title, where a long title cannot cut
// them off.
const postItems = computed(() =>
  posts.value.map((post) => ({
    id: post.id,
    title: post.title || "Bez tytułu",
    props: {
      subtitle: `${longDate(post.date)} · ${post.published ? "Opublikowany" : "Szkic"}`,
    },
  })),
);

/** A new post's address follows its title until somebody types one. */
const slugFollowsTitle = ref(true);
watch(
  () => form.title,
  (title) => {
    if (slugFollowsTitle.value && !published.value) form.slug = slugOf(title);
  },
);
function typeSlug(slug: string) {
  form.slug = slug;
  slugFollowsTitle.value = false;
}
/** A save's 409 for the address, until the address changes. */
const slugConflict = ref("");
watch(
  () => form.slug,
  () => {
    slugConflict.value = "";
  },
);

const meta = computed<BlogPostInput>(() => ({
  title: form.title,
  slug: form.slug,
  description: form.description,
  date: form.date,
  authors: form.authors,
  ...(form.tags.length > 0 ? { tags: form.tags } : {}),
  ...(form.image.trim() ? { image: form.image.trim() } : {}),
}));
const metaCheck = computed(() => blogPostInputSchema.safeParse(meta.value));
/** Set by a save the fields did not pass, so that a new post does not open
 * with every field in red. */
const showFieldErrors = ref(false);
const fieldErrors = computed(() => {
  const errors: Partial<Record<keyof BlogPostInput, string[]>> = {};
  if (!showFieldErrors.value || metaCheck.value.success) return errors;
  for (const issue of metaCheck.value.error.issues) {
    (errors[issue.path[0] as keyof BlogPostInput] ??= []).push(issue.message);
  }
  return errors;
});
const slugErrors = computed(() => [
  ...(fieldErrors.value.slug ?? []),
  ...(slugConflict.value ? [slugConflict.value] : []),
]);

// --- preview ---------------------------------------------------------------

/** The last answer of the preview, and the address it was asked for at.
 * Shallow: the tree is replaced whole, never changed in place. */
const preview = shallowRef<(BlogPreview & { slug: string }) | null>(null);
const previewKey = ref(0);
const previewError = ref("");
/** What the editor's alert lists: the last preview's, or a refused save's. */
const problems = ref<string[]>([]);
let previewAsked = 0;
let previewedContent: string | null = null;

async function refreshPreview() {
  const content = form.content;
  if (content === previewedContent) return;
  previewedContent = content;
  const asked = ++previewAsked;
  if (!content.trim()) {
    preview.value = null;
    problems.value = [];
    previewError.value = "";
    return;
  }
  try {
    const answer = await authRequest<BlogPreview>("/api/admin/blog/preview", {
      body: { content },
    });
    // A later edit asked again: its answer is the one to show.
    if (asked !== previewAsked) return;
    preview.value = { ...answer, slug: form.slug };
    previewKey.value = asked;
    problems.value = answer.problems;
    previewError.value = "";
  } catch (error) {
    if (asked !== previewAsked) return;
    previewedContent = null;
    previewError.value = `Podgląd nie działa: ${answerOf(error).message}`;
  }
}
watchDebounced(() => form.content, refreshPreview, { debounce: PREVIEW_DELAY });

/** The post as a reader would see it: the fields as they are now, and the
 * text as the last preview parsed it. */
const previewPost = computed<BlogPost | null>(() => {
  const answer = preview.value;
  if (!answer) return null;
  return {
    slug: answer.slug,
    path: blogPostPath(answer.slug),
    title: form.title,
    description: form.description,
    date: form.date,
    authors: form.authors,
    tags: form.tags,
    image: form.image.trim() || undefined,
    draft: !published.value,
    readingMinutes: answer.readingMinutes,
    body: answer.body,
  };
});

/** The post's group as the panel last read or changed it, which the preview
 * draws rather than asking the public route, which serves no draft post. */
const groupAdmin = ref<BlogGroupAdmin | null>(null);
provide(
  BLOG_GROUP_PRESET,
  computed(() => groupAdmin.value?.view ?? null),
);

// --- opening a post ------------------------------------------------------------

const staleMessage = ref("");

function remember(entry: BlogPostListed) {
  const index = posts.value.findIndex((post) => post.id === entry.id);
  if (index >= 0) posts.value.splice(index, 1, entry);
  else posts.value.unshift(entry);
}

/** Opens a post, or a new one for null. Unsaved changes are asked about
 * first, unless the caller means to drop them. */
async function openPost(id: string | null, discard = false) {
  if (!discard && dirty.value && !window.confirm(LEAVE)) return;
  staleMessage.value = "";
  postError.value = "";
  slugConflict.value = "";
  showFieldErrors.value = false;
  problems.value = [];
  previewedContent = null;
  if (id === null) {
    postId.value = null;
    baseRevisionId.value = null;
    published.value = false;
    shadowed.value = false;
    slugFollowsTitle.value = true;
    Object.assign(form, blankForm());
    savedForm.value = JSON.stringify(form);
    void router.replace({ query: { ...route.query, id: undefined } });
    void refreshPreview();
    return;
  }
  loading.value = true;
  try {
    const post = await authRequest<BlogEditable>("/api/admin/blog/post", {
      method: "GET",
      query: { id },
    });
    postId.value = post.id;
    baseRevisionId.value = post.revisionId;
    published.value = post.published;
    shadowed.value = post.shadowedByRepoPost;
    slugFollowsTitle.value = false;
    Object.assign(form, formOf(post));
    savedForm.value = JSON.stringify(form);
    void router.replace({ query: { ...route.query, id } });
    void refreshPreview();
  } catch (error) {
    postError.value = `Nie udało się wczytać wpisu: ${answerOf(error).message}`;
  } finally {
    loading.value = false;
  }
}

/** The stored post again, over the changes a save was refused for. */
async function reload() {
  await openPost(postId.value, true);
}

onMounted(async () => {
  try {
    const answer = await authRequest<{ posts: BlogPostListed[] }>(
      "/api/admin/blog/posts",
      { method: "GET" },
    );
    posts.value = answer.posts;
  } catch (error) {
    loadError.value = `Nie udało się wczytać wpisów: ${answerOf(error).message}`;
  }
  const asked = route.query.id;
  const known = posts.value.some((post) => post.id === asked);
  await openPost(
    typeof asked === "string" && known ? asked : (posts.value[0]?.id ?? null),
    true,
  );
  loading.value = false;
});

onBeforeRouteLeave(() => !dirty.value || window.confirm(LEAVE));
// The browser asks in its own words: it shows none of the page's.
useEventListener("beforeunload", (event: BeforeUnloadEvent) => {
  if (dirty.value) event.preventDefault();
});

// --- saving and publishing ---------------------------------------------------

const busy = ref<"save" | "publish" | "unpublish" | null>(null);
/** Whether an answer is on its way. No other post is opened until it is here,
 * or it would land on that one. */
const held = computed(() => loading.value || busy.value !== null);
/** Kept while the dialog closes, so its words do not change on the way out. */
const confirmAction = ref<"publish" | "unpublish">("publish");
const confirmOpen = ref(false);
function ask(action: "publish" | "unpublish") {
  confirmAction.value = action;
  confirmOpen.value = true;
}
const confirmCopy = computed(() =>
  confirmAction.value === "publish"
    ? {
        title: "Opublikować wpis?",
        text: `„${form.title}” pojawi się na /blog i na stronie głównej.`,
        action: "Opublikuj",
      }
    : {
        title: "Wycofać wpis?",
        text: `„${form.title}” zniknie z /blog i ze strony głównej.`,
        action: "Wycofaj",
      },
);
const hasText = computed(() => form.content.trim() !== "");
const saveDisabled = computed(
  () =>
    held.value || !dirty.value || !hasText.value || problems.value.length > 0,
);
const publishDisabled = computed(
  () => held.value || !hasText.value || problems.value.length > 0,
);

const toast = reactive({ open: false, text: "", error: false });
function notify(text: string, error = false) {
  Object.assign(toast, { open: true, text, error });
}

/** Puts what a write was refused for where the editor shows it. */
function refused(error: unknown, what: string) {
  const answer = answerOf(error);
  if (answer.status === 409 && answer.field === "slug") {
    slugConflict.value = answer.message;
  } else if (answer.status === 409 && answer.field === "base") {
    staleMessage.value = answer.message;
  } else if (answer.status === 400 && answer.problems.length > 0) {
    problems.value = answer.problems;
  } else {
    notify(`Nie udało się ${what}: ${answer.message}`, true);
  }
}

/** Saves the form; whether it is stored now. */
async function save(): Promise<boolean> {
  if (!metaCheck.value.success) {
    showFieldErrors.value = true;
    return false;
  }
  const sent = JSON.stringify(form);
  const { title, date } = form;
  busy.value = "save";
  try {
    const answer = await authRequest<BlogSaved>("/api/admin/blog/save", {
      body: {
        ...(postId.value
          ? { id: postId.value, baseRevisionId: baseRevisionId.value }
          : {}),
        meta: meta.value,
        content: form.content,
      },
    });
    postId.value = answer.id;
    baseRevisionId.value = answer.revisionId;
    published.value = answer.published;
    savedForm.value = sent;
    slugFollowsTitle.value = false;
    remember({
      id: answer.id,
      slug: answer.slug,
      title,
      date,
      published: answer.published,
      shadowedByRepoPost: shadowed.value,
    });
    void router.replace({ query: { ...route.query, id: answer.id } });
    notify(answer.unchanged ? "Bez zmian." : "Zapisano.");
    return true;
  } catch (error) {
    refused(error, "zapisać");
    return false;
  } finally {
    busy.value = null;
  }
}

/** Puts the post live, saving it first, or takes it off. */
async function publish(live: boolean) {
  confirmOpen.value = false;
  if (live && (dirty.value || !postId.value) && !(await save())) return;
  const id = postId.value;
  if (!id) return;
  busy.value = live ? "publish" : "unpublish";
  try {
    const answer = await authRequest<BlogPublished>("/api/admin/blog/publish", {
      body: { id, published: live },
    });
    published.value = answer.published;
    const listed = posts.value.find((post) => post.id === id);
    if (listed) remember({ ...listed, published: answer.published });
    notify(live ? "Opublikowano." : "Wycofano.");
  } catch (error) {
    refused(error, live ? "opublikować" : "wycofać");
  } finally {
    busy.value = null;
  }
}
</script>

<style scoped>
.blog-editor__head {
  margin-bottom: 32px;
}

.blog-editor__title {
  display: flex;
  align-items: center;
  gap: 8px;
}

.blog-editor__title h1 {
  margin: 0;
  font-size: 2.5rem;
  font-weight: 700;
  line-height: 1.1;
  letter-spacing: -0.025em;
}

.blog-editor__lead {
  margin: 8px 0 0;
  font-size: 1.25rem;
  line-height: 1.45;
  color: rgba(var(--v-theme-on-surface), 0.6);
}

.blog-editor__picker {
  min-width: 260px;
  max-width: 560px;
}

.blog-editor__date {
  flex: 0 0 180px;
}

.blog-editor__authors {
  flex: 1 1 240px;
  min-width: 0;
}

/* Markdown is written in columns: a code font keeps a table or a YAML block
 * lined up as it will be read. */
.blog-editor__markdown :deep(textarea) {
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 0.875rem;
  line-height: 1.6;
}

.blog-editor__problems {
  margin: 4px 0 0;
  padding-left: 1.25rem;
  overflow-wrap: anywhere;
}

.blog-editor__actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 12px;
  margin-top: 24px;
}

.blog-editor__panes {
  width: 100%;
}

.blog-editor__panes .v-btn {
  flex: 1 1 0;
}

/* The post as a page of the site: framed, at reading width. */
.blog-editor__sheet {
  padding: 8px 24px 24px;
  border: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
  border-radius: 8px;
  background: rgb(var(--v-theme-surface));
}

.blog-editor__empty {
  margin: 0;
  font-size: 0.875rem;
  color: rgba(var(--v-theme-on-surface), var(--v-medium-emphasis-opacity));
}

@media (max-width: 599.98px) {
  .blog-editor__head {
    margin-bottom: 24px;
  }

  .blog-editor__title h1 {
    font-size: 1.75rem;
  }

  .blog-editor__lead {
    font-size: 1rem;
    line-height: 1.55;
  }

  .blog-editor__picker {
    min-width: 0;
    flex: 1 1 100%;
  }

  .blog-editor__date {
    flex: 1 1 100%;
  }

  .blog-editor__sheet {
    padding: 4px 16px 16px;
  }
}
</style>
