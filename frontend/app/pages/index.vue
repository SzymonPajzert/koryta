<template>
  <HomeSection color data-testid="home-hero">
    <!-- Desktop only. On a phone the logo and the headline are most of the
         first screen, and neither of them is something a reader can act on -
         the search below is, so it starts the page instead. -->
    <v-container
      fluid
      class="d-none d-md-flex align-center justify-center overflow-hidden w-100"
    >
      <v-row justify="center" align="center" class="w-100 h-100">
        <v-col cols="12" md="3" class="d-flex align-center justify-center">
          <!-- To /pomoc, not to the zrzutka. This used to open a particular
               reward on the fundraiser - a limited pin - which is spent, so
               the first thing on the page sent a reader to a finished appeal.
               /pomoc is where the current ask lives and stays right as it
               changes. The "Działaj z nami" button below goes to
               /oswiadczenia instead, which links back here at its foot. -->
          <NuxtLink
            to="/pomoc"
            class="d-inline-block mb-8 mx-auto"
            style="width: 200px"
            @click="trackGoal('cta:pomoc', { from: 'home-logo' })"
          >
            <NuxtImg
              width="200"
              height="200"
              src="/logo.png"
              class="d-block"
              fetchpriority="high"
              preload
              alt="Koryta.pl logo"
            />
          </NuxtLink>
        </v-col>
        <v-col cols="12" md="9">
          <h1 class="text-h5 text-sm-h3 text-md-h2 font-weight-bold lh-title">
            <span class="text-high-emphasis"
              >Jesteśmy największym, ogólnopolskim i niezależnym agregatorem
              koryciarstwa</span
            >
          </h1>
        </v-col>
      </v-row>
    </v-container>
    <!-- Phone only, and the counterpart to the headline hidden above: taking
         the logo and the h1 off the first screen also took away the one line
         that said what the site is for, and a search box on its own does not
         say it. One sentence, above the field it explains, so the first screen
         reads as a sentence, a search, „Działaj z nami” and then the map. -->
    <v-container fluid class="d-md-none px-4 pt-4 pb-0">
      <!-- Full emphasis, not medium: this sits on the green band, where
           rgba(0,0,0,.6) is the wrong side of readable. -->
      <p class="text-body-2 text-high-emphasis mb-0">
        Sprawdzamy, którymi stanowiskami w publicznych spółkach podzielili się
        politycy.
      </p>
    </v-container>
    <!-- Search and button in one wrapping flex line rather than an 8/4 grid.
         The grid put them in columns with different padding, so on a phone,
         where the columns stack, the button sat 20px to the left of the search
         bar above it, and on a desktop it started at the 8/12 mark - a gap
         wide enough to read as a stray control rather than as the search's
         companion. Wrapping puts it under the search on a phone, at the same
         left edge, and beside it everywhere else. -->
    <v-row class="align-center">
      <v-col
        cols="12"
        class="home-actions d-flex flex-wrap align-center ga-4 pa-4 pa-md-8"
      >
        <omni-search />
        <!-- On a phone too, under the search and as wide as it - see
             `.home-cta` below. It was taken off phones on 2026-08-25 for
             reading as a stray control wrapped under the search ("dziwnie po
             lewej"). It came back once it led to a task a reader can start on
             the spot.

             To /oswiadczenia rather than /pomoc: reading a date off a crop is
             a task a reader can start this minute, without an account, and the
             page ends with the way on to /pomoc. So `cta:task`, not
             `cta:pomoc`. -->
        <v-btn
          :append-icon="mdiChevronRight"
          color="secondary"
          border
          class="home-cta text-none"
          flat
          rounded="lg"
          slim
          text="Działaj z nami"
          to="/oswiadczenia"
          data-testid="home-cta"
          @click="
            trackGoal('cta:task', { task: 'oswiadczenia', from: 'home-hero' })
          "
        />
      </v-col>
    </v-row>
  </HomeSection>
  <!-- With the night's people count, the panel on how far the declarations
       got; with the 2025 pay summary, the pay panel. The pay panel opens
       first for everybody while Rzeczpospolita's „Sami swoi” list is news,
       the home-default split paused (decision on 2026-11-30); without
       `first` the split resumes. -->
  <HomeSection>
    <HomeExplorer :people="peopleProgress" :pay="pay" first="zarobki" />
  </HomeSection>
  <!-- No `v-row`/`v-col` around it: the call to action is a card of its own
       now rather than centred loose text, and the old nest stacked five
       paddings - this row, HomeSection's container, and the component's own. -->
  <HomeSection>
    <!-- The newsletter for readers without an account, asked first, above
         the call to action. The gap goes under it, not over it: the section
         already pads its top. Inside the section, so a signed-in reader, who
         does not get the form, gets no empty gap either. -->
    <MailNewsletterSignupForm class="mb-4 mb-md-6" />
    <CardCallToAction />
  </HomeSection>
  <!-- Last on the page, and it has to be: the feed keeps growing as the reader
       scrolls, so anything below it is pushed further away every time it does. -->
  <!-- Everything the site has just learned, in one date-ordered list: posts
       taken up, round numbers of years served, and whatever gets found next. -->
  <HomeSection>
    <HomeEventFeed />
  </HomeSection>
</template>

<script setup lang="ts">
import { mdiChevronRight } from "@mdi/js";
import { trackGoal } from "~/composables/analytics";
import { SOCIAL_CARD } from "~/composables/entitySeo";
import { HOME_PANEL_SLUGS, panelNamedBy } from "~/composables/homeExplorer";
import type { DeclarationPeople } from "~~/shared/declarations";
import type { PaySummary } from "~~/shared/coalitionPay";

// The night's count of the declarations in people. Absent before the job's
// first snapshot, and then the explorer keeps its two panels.
const { data: peopleData } = await useFetch<{
  people: DeclarationPeople | null;
}>("/api/declarations/people", { key: "declarations-people" });
const peopleProgress = computed(() => peopleData.value?.people ?? null);

// The 2025 pay panel, summed on the server so neither the rows nor a draft's
// party ship in the page's JavaScript. A failed call leaves the explorer
// without the panel rather than the page without the explorer.
const { data: payData } = await useFetch<PaySummary>("/api/pay-2025", {
  key: "pay-2025",
});
const pay = computed(() => payData.value ?? null);

// A link to one panel keeps naming it when shared: Facebook takes og:url as the
// post's link, so without `?widok=` its readers would get a random panel. The
// canonical stays `/`, so search still sees one home page.
const linkedPanel = panelNamedBy(useRoute().query.widok);
// The site's url, like the canonical; the request's origin if it is unset,
// rather than a home page that fails to render.
const siteUrl = useSiteConfig().url || useRequestURL().origin;

useSeoMeta({
  ogUrl: linkedPanel
    ? `${siteUrl.replace(/\/$/, "")}/?widok=${HOME_PANEL_SLUGS[linkedPanel]}`
    : undefined,
  title: "Największy, niezależny agregator koryciarstwa",
  description:
    "Jesteśmy największym, ogólnopolskim, niezależnym agregatorem koryciarstwa. Sprawdź którymi stanowiskami w publicznych spółkach podzielili się politycy.",
  ogTitle: "Największy, niezależny agregator koryciarstwa",
  ogDescription:
    "Jesteśmy największym, ogólnopolskim i niezależnym agregatorem koryciarstwa. Sprawdź którymi stanowiskami w publicznych spółkach podzielili się politycy.",
  // logo.png is 5906px square and 1.4 MB - cropped to a circle by every
  // platform that accepts it at all. social-card.png is the 1200x630 they ask
  // for.
  ogImage: SOCIAL_CARD,
  twitterCard: "summary_large_image",
  twitterImage: SOCIAL_CARD,
});

definePageMeta({
  affineLink: "7CDdAj6z8PUAFNWT-phhD",
  fullWidth: true,
  hideSearch: true,
});
</script>

<style scoped>
/* OmniSearch's root is `display: contents`, so the field itself is the flex
   item on this line - which is why the `width: 400px` this page used to pass
   never took, `.v-input` being `flex: 1 1 auto` and free to grow past it.
   Sizing it as the flex item is what holds: it fills the line on a phone and
   stops at the width the search was always meant to have. The basis is below
   the narrowest phone, so the button wraps under it rather than squeezing it. */
.home-actions :deep(.v-input) {
  flex: 1 1 280px;
  max-width: 400px;
}

/* Two thirds of the line on a desktop, which is where the 8/12 column this
   row replaced used to end. Capped at 400px the search stopped a third of the
   way across, and "Działaj z nami" - which is meant to read as its companion -
   started near the middle of an otherwise empty line, looking like a control
   that had come loose. The proportion is what matters here rather than a pixel
   width: the section around it is capped at 1200px and centred. */
@media (min-width: 960px) {
  .home-actions :deep(.v-input) {
    max-width: 66%;
  }
}

/* Below `sm` the search fills its line and the button wraps under it, sized
   the way the search is: the whole line up to the search's 400px, inset by the
   8px OmniSearch carries on either side (`ma-2`, for the app bar). Without the
   inset the button stood 8px left of the search, which is what read as
   „dziwnie po lewej” and took it off phones in August. The 100% basis is what
   makes it wrap, at any width up to `sm`, rather than squeeze in beside the
   search. 44px, a thumb's height, where it is the only thing on its line.
   Two classes deep: as one, the height tied VBtn's own two-class rule, and
   the server's html puts this page's styles before Vuetify's stylesheets, so
   the first paint drew a 36px button that grew when the page's own
   stylesheet loaded, moving everything under it. */
@media (max-width: 599.98px) {
  .home-actions .home-cta {
    flex: 1 1 100%;
    max-width: 400px;
    height: 44px;
    margin-inline: 8px;
  }
}
</style>
