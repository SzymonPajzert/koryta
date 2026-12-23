<template>
  <v-card width="100%" style="overflow: visible">
    <div class="pa-4">
      <h1 class="text-h5 font-weight-bold">{{ title }}</h1>

      <template v-if="page">
        <RegionTrail :above="page.above" class="mt-1" />

        <v-row v-if="lists" class="mt-2">
          <v-col
            v-if="page.peopleTotal || page.people.length"
            cols="12"
            :md="12 / lists"
          >
            <h3 class="text-h6 mb-2">Osoby</h3>
            <v-card data-testid="region-people">
              <v-list density="compact" lines="two">
                <PersonListItem
                  v-for="person in page.people"
                  :key="person.id"
                  :person="person"
                  :subtitle="person.line"
                  height="auto"
                  min-height="64"
                >
                  <ChipDraftStatus :published="person.published" class="ml-2" />
                </PersonListItem>
                <v-list-item
                  v-if="page.peopleTotal > page.people.length"
                  link
                  lines="one"
                  :title="`Wszystkie osoby (${polishNumber(page.peopleTotal)})`"
                  :to="`/eksploruj/tabela?teryt=${region.teryt}`"
                  data-testid="region-all-people"
                >
                  <template #append>
                    <v-icon color="grey-darken-1" :icon="mdiChevronRight" />
                  </template>
                </v-list-item>
              </v-list>
            </v-card>
          </v-col>
          <v-col v-if="page.companies.length" cols="12" :md="12 / lists">
            <CardConnectionList
              :edges="companies"
              title="Spółki w regionie"
              class="region-companies mb-0"
            />
            <p
              v-if="page.moreSeated"
              class="text-body-2 text-ink-neutral mt-2 mb-0"
              data-testid="region-more-seated"
            >
              … i
              {{ polishCounting(page.moreSeated, "inna", "inne", "innych") }}
              z siedzibą tutaj
            </p>
          </v-col>
        </v-row>

        <!-- What a gmina's page does not have yet, and where it is. -->
        <p
          v-if="powiat"
          class="region-line mt-4 mb-0"
          :class="lists ? 'text-body-2 text-ink-neutral' : 'k-note'"
          data-testid="region-powiat"
        >
          Kandydaci w wyborach i {{ lists ? "inne " : "" }}spółki stąd:
          <NuxtLink :to="urlOf(powiat)">{{ powiat.name }}</NuxtLink
          >.
        </p>
        <p
          v-else-if="!lists"
          class="region-line k-note mt-4 mb-0"
          data-testid="region-empty"
        >
          Nie mamy jeszcze spółek ani osób stąd.
        </p>

        <CardConnectionList
          v-if="inside.length"
          :edges="inside"
          :title="insideTitle"
          class="region-inside mt-6 mb-0"
        />
      </template>

      <!-- In the browser only: no region has a note yet, and asked for on the
           server the page waits for the answer. -->
      <ClientOnly>
        <NoteEditor :node-id="region.id!" node-type="region" class="mt-6" />
      </ClientOnly>
    </div>
  </v-card>
</template>

<script setup lang="ts">
/** A region's own page: where it lies, its people, its companies and the
 * regions inside it. The table filtered to the region has every person; this
 * has the first of them and what the table cannot show. */
import { mdiChevronRight } from "@mdi/js";
import { authFetch, useAuthState } from "~/composables/auth";
import type { EdgeNode } from "~/composables/edges";
import { regionDescription, SOCIAL_CARD } from "~/composables/entitySeo";
import { polishCounting, polishNumber } from "~/composables/polish";
import type { Node, NodeType, Region } from "~~/shared/model";
import {
  GMINA_DATA_ON_POWIAT,
  regionHasContent,
  type RegionLink,
  type RegionPage,
} from "~~/shared/regionPage";
import { generateEntityUrl } from "~~/shared/slugs";
import { regionDisplayName } from "~~/shared/teryt";

const props = defineProps<{ region: Region }>();

const { user } = useAuthState();
const NOT_SIGNED_IN = {};

const { data: page, error } = await authFetch<RegionPage>(
  `/api/nodes/${props.region.id}/region`,
  // A signed-in reader's own copy, drafts and all, loads over the public one
  // the server renders for everybody. Nobody signed in is always the same
  // object: a new one each time is a new query, and the browser asks again.
  { query: computed(() => (user.value ? { latest: true } : NOT_SIGNED_IN)) },
);
// Not a bare heading, which a search engine would keep for the page.
if (error.value) {
  throw createError({
    statusCode: error.value.statusCode ?? 500,
    fatal: true,
  });
}

const title = computed(
  () => page.value?.title ?? regionDisplayName(props.region),
);

const urlOf = (region: RegionLink) =>
  generateEntityUrl("region", region.id, region.name);

/** How many of the two lists there are, side by side on a computer. */
const lists = computed(
  () =>
    [
      page.value?.companies.length,
      page.value?.peopleTotal || page.value?.people.length,
    ].filter(Boolean).length,
);

/** A row of `CardConnectionList`, whose rows name the node at the far end of
 * a relation. */
function row(
  type: NodeType,
  node: { id: string; name: string; published?: boolean },
): EdgeNode {
  const visibility = node.published !== false;
  return {
    type: "owns",
    label: "",
    source: props.region.id!,
    target: node.id,
    visibility,
    richNode: { ...node, type, visibility } as Node,
  };
}

const companies = computed(() =>
  (page.value?.companies ?? []).map((company) => row("place", company)),
);
const inside = computed(() =>
  (page.value?.inside ?? []).map((region) => row("region", region)),
);

const insideTitle = computed(() => {
  if (props.region.teryt.length === 2) return "Powiaty";
  // RODZ 8 is a Warsaw dzielnica.
  return page.value?.inside.some((region) => /^teryt\d{6}8$/.test(region.id))
    ? "Gminy i dzielnice"
    : "Gminy";
});

/** Where a gmina's candidates and the companies only seated in it are. */
const powiat = computed(() =>
  GMINA_DATA_ON_POWIAT && props.region.teryt.length === 7
    ? page.value?.above.at(-1)
    : undefined,
);

// Decided once, at setup: it only matters to the server's render, which is
// what a crawler gets.
if (!regionHasContent(props.region)) useRobotsRule("noindex, follow");

const description = computed(() =>
  regionDescription(title.value, page.value ?? undefined),
);
useSeoMeta({
  title,
  description,
  ogTitle: title,
  ogDescription: description,
  ogType: "website",
  ogImage: SOCIAL_CARD,
  twitterCard: "summary_large_image",
  twitterImage: SOCIAL_CARD,
});
</script>

<style scoped>
/* A half-width column, and the end of a register name is often the part that
   tells it from the next. */
.region-companies :deep(.v-list-item-title),
.region-inside :deep(.v-list-item-title) {
  white-space: normal;
}

/* In the colour of the line it stands in, as in the trail. */
.region-line a {
  color: inherit;
}

.region-inside :deep(.v-list) {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 320px), 1fr));
}
</style>
