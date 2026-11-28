<template>
  <v-card variant="outlined" data-testid="company-summary">
    <v-card-text class="d-flex flex-wrap align-center ga-4">
      <div class="mr-auto">
        <div class="d-flex align-center ga-2">
          <v-icon :icon="mdiOfficeBuildingOutline" class="flex-shrink-0" />
          <!-- On the company's own page this card is the heading, so the name
               is the page's h1 there; everywhere else it is the way through to
               the page. `link-plain` because a heading that is already the
               largest thing on the card does not also need to be blue. -->
          <NuxtLink
            v-if="linkToPage && pageUrl"
            :to="pageUrl"
            class="text-h6 text-wrap link-plain"
          >
            {{ company.name }}
            <v-icon :icon="mdiArrowRight" size="small" />
          </NuxtLink>
          <h1 v-else-if="!linkToPage" class="text-h6 text-wrap">
            {{ company.name }}
          </h1>
          <span v-else class="text-h6 text-wrap">{{ company.name }}</span>
          <!-- Only where this card is the page's own heading. Linked, it is one
               of a list of companies on somebody else's page, and a badge about
               the state of a page you are not on belongs on the row that leads
               there rather than on every card in the list. -->
          <ChipDraftStatus
            v-if="!linkToPage"
            :published="company.published"
            :node-id="company.id"
            :node-name="company.name"
            @published="emit('published')"
          />
        </div>
        <!-- The names readers search for it by, where the register's says
             something longer. Under the name, in line with it past the icon,
             and on the company's own page only. `text-break`, so a name with
             no space in it wraps rather than widening the card on a phone. -->
        <p
          v-if="!linkToPage && aliases.length > 0"
          class="text-body-2 text-ink-neutral text-break ps-8 mt-1 mb-0"
          data-testid="company-aliases"
        >
          {{ aliases.length === 1 ? "Inna nazwa:" : "Inne nazwy:" }}
          <span class="text-high-emphasis">{{ aliases.join(", ") }}</span>
        </p>
      </div>

      <div class="d-flex flex-wrap align-center ga-4 text-body-2">
        <span v-for="identifier in identifiers" :key="identifier.register">
          <!-- The gap belongs to the label: Vue drops the whitespace
               between two tags, and "REGON:123456785" reads as one number.
               Non-breaking, so a register never wraps off its own value. -->
          <strong>{{ identifier.register }}:&nbsp;</strong>
          <!-- Underlined ink rather than `text-primary`. The theme's sage
               is #a8c79f, which is 1.85:1 on white - it reads as a
               disabled label, not a link. Sage is a fill colour here. -->
          <a
            v-if="identifier.url"
            :href="identifier.url"
            target="_blank"
            class="text-decoration-underline"
          >
            {{ identifier.value }}
            <v-icon :icon="mdiOpenInNew" size="small" />
          </a>
          <template v-else>{{ identifier.value }}</template>
        </span>
        <!-- Beside the registers, the way a person's page carries the link:
             found by the pipelines through the KRS number the article gives,
             or added by a reader through the form below. -->
        <span v-if="company.wikipedia" data-testid="company-wikipedia">
          <strong>Wikipedia:&nbsp;</strong>
          <!-- The span keeps the text from starting with a space: Vue keeps
               the leading whitespace of a text node that begins on a line of
               its own, and on an underlined link it shows. -->
          <a
            :href="company.wikipedia"
            target="_blank"
            class="text-decoration-underline"
          >
            <span>Artykuł z Wikipedii</span>
            <v-icon :icon="mdiOpenInNew" size="small" class="ml-1" />
          </a>
        </span>
        <span v-if="location">
          <strong>Lokalizacja:</strong> {{ location }}
        </span>
        <ChipPublicCompany :company="company" show-unknown />
        <PlacePaidSeats :company="company" />
        <!-- The one caller whose chips are not inside another link. -->
        <ChipCompanyCategories :company="company" as-links />
      </div>

      <!-- Controls, not content - kept out of search snippets. -->
      <div class="d-flex flex-wrap ga-2" data-nosnippet>
        <v-btn
          v-if="canEditNotes"
          variant="outlined"
          :prepend-icon="mdiNoteTextOutline"
          @click="notesOpen = !notesOpen"
        >
          {{ notesOpen ? "Ukryj notatki" : "Notatki" }}
        </v-btn>

        <!-- Where an admin reaches the node's revision list from. The
             person page has had this since the shortcut shipped; the
             company page had nothing, so the only way in was to type the
             node id into a url. Not hidden below `md` the way the person
             page's is: this row already wraps. -->
        <v-btn
          v-if="isAdmin && company.id"
          variant="outlined"
          :prepend-icon="mdiHistory"
          :to="`/admin/rewizje/${company.id}`"
          data-testid="admin-revisions-link"
        >
          Rewizje
        </v-btn>

        <!-- Only on the company's own page, where the card is the heading:
             send the people the pipelines know worked here to the site now.
             The datascience group's; the button gates itself on the claim. -->
        <JobsRequestButton
          v-if="company.id && !linkToPage"
          :node-id="company.id"
          :name="company.name"
          target="company"
        />

        <DialogProposeEditNode
          :entity="company"
          :can-apply="canApply"
          skip-redirect
          @submitted="onSubmitted"
        >
          <template #activator="{ props: activatorProps }">
            <!-- Outlined, not `tonal color="warning"`: amber ink on a
                 12%-amber wash is 2.4:1. The icon carries the colour. -->
            <v-btn
              v-bind="activatorProps"
              variant="outlined"
              :prepend-icon="mdiPencilOutline"
            >
              Zaproponuj zmianę
            </v-btn>
          </template>
        </DialogProposeEditNode>
      </div>

      <!-- `flex-1-1-100`, not `w-100`: Vuetify gives `.v-alert` `flex: 1 1`,
           so its flex basis is 0 whatever `width` says, and `overflow: hidden`
           makes it a scroll container - which zeroes its automatic minimum
           size too. Both together mean it never breaks onto its own line: it
           stayed on the buttons' row and grew into whatever was left of it,
           which was one word wide, so "Zaproponowano zmianę" wrapped four
           characters at a time and stretched the card. A 100% basis is what
           actually makes it wrap. -->
      <v-alert
        v-if="submittedRevisionId && previewUrl"
        type="info"
        variant="tonal"
        density="compact"
        class="flex-1-1-100"
        data-testid="propose-confirmation"
      >
        {{
          wasDuplicate
            ? "Tę zmianę już zgłosiłeś - czeka na redakcję."
            : "Zaproponowano zmianę."
        }}
        <a
          :href="previewUrl"
          target="_blank"
          class="font-weight-bold text-decoration-underline"
        >
          Podgląd zmiany
          <v-icon :icon="mdiOpenInNew" size="small" />
        </a>
      </v-alert>
    </v-card-text>

    <!-- Under the details rather than beside them. Opening the notes used to
         split the card in two, which left each note in half a card - and on
         /eksploruj/tabela, where this card carries a whole filter's worth of
         companies, that half was too narrow to read a pasted quote in. Full
         width costs nothing: the notes are behind a button, so the card is one
         line until somebody asks for them. -->
    <v-card-text v-if="notesOpen && canEditNotes" class="pt-0">
      <NoteEditor :key="nodeId" :node-id="nodeId" node-type="place" />
    </v-card-text>
  </v-card>
</template>

<script lang="ts" setup>
import {
  mdiArrowRight,
  mdiHistory,
  mdiNoteTextOutline,
  mdiOfficeBuildingOutline,
  mdiOpenInNew,
  mdiPencilOutline,
} from "@mdi/js";
import { computed, ref } from "vue";
import { useAuthState } from "~/composables/auth";
import { useNotes } from "~/composables/notes";
import { generateEntityUrl } from "~~/shared/slugs";
import { companyIdentifiers } from "~~/shared/identifiers";
import { searchAliases } from "~~/shared/search";
import type { Company } from "~~/shared/model";

const props = defineProps<{
  company: Company;
  /** Region the company sits in, resolved by the caller from the owns edge. */
  location: string | undefined;
  /** Turn the name into a link to the company's own page. Off by default: the
   * page renders this card as its own heading, and a heading that links to the
   * page you are already on is a dead end. */
  linkToPage?: boolean;
  /** Whether this reader's edit goes live on saving - see
   * `DialogProposeEditNode`. The company's own page decides. */
  canApply?: boolean;
}>();

const identifiers = computed(() => companyIdentifiers(props.company));

const aliases = computed(() => searchAliases(props.company));

// The notes are the tallest thing on the card and most visitors only want to
// read the company's details, so they stay behind a button.
const notesOpen = ref(false);

const nodeId = computed(() => props.company.id ?? "");

const emit = defineEmits<{
  submitted: [id: string];
  /** The page went live from the badge beside the name; the page around this
   * card holds the response the badge read and has to refetch it. */
  published: [];
  /** An edit went live rather than to review. The page holds the company and
   * reads it again. */
  applied: [];
}>();

const { user, isAdmin } = useAuthState();
const { userNote, otherNotes } = useNotes(nodeId);

// The editor renders nothing for a logged out visitor with no notes to read,
// so the button that opens it would only ever reveal an empty panel.
const canEditNotes = computed(
  () =>
    !!props.company.id &&
    (!!user.value || !!userNote.value || otherNotes.value.length > 0),
);

const submittedRevisionId = ref<string | undefined>(undefined);
/** Whether the submission landed on a proposal this user had already made,
 * which is what `/api/revisions/create` answers now instead of filing a second
 * copy of it. Saying so is the difference between "it worked" and "it worked,
 * twice". */
const wasDuplicate = ref(false);

function onSubmitted(id: string, duplicate?: boolean, applied?: boolean) {
  // Nothing was proposed, so there is no proposal to confirm or preview.
  if (applied) {
    emit("applied");
    return;
  }
  submittedRevisionId.value = id;
  wasDuplicate.value = duplicate === true;
  // The page around this card lists what the reader has proposed, and it has
  // to hear about a proposal made from inside the card.
  emit("submitted", id);
}

/** The company's own page. A company that was never saved has no id and so no
 * page - it is rendered from a revision that nothing points at yet. */
const pageUrl = computed(() =>
  props.company.id
    ? generateEntityUrl("place", props.company.id, props.company.name)
    : undefined,
);

const previewUrl = computed(() =>
  pageUrl.value && submittedRevisionId.value
    ? `${pageUrl.value}?revisionId=${submittedRevisionId.value}`
    : undefined,
);
</script>
