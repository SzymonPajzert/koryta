<template>
  <HomeSection color data-testid="home-hero">
    <!-- One headline at every width, the sentence that says what the site
         does, with the search that answers it under it, on the same left edge
         (decision on 2026-10-15). -->
    <div class="home-hero">
      <!-- Desktop only: on a phone the logo would be most of the first screen,
           and the app bar has it.

           To /pomoc, not to the zrzutka. This used to open a particular reward
           on the fundraiser - a limited pin - which is spent, so the first
           thing on the page sent a reader to a finished appeal. /pomoc is
           where the current ask lives and stays right as it changes. The
           "Działaj z nami" button below goes to /oswiadczenia instead, which
           links back here at its foot. -->
      <NuxtLink
        to="/pomoc"
        class="d-none d-md-block"
        @click="trackGoal('cta:pomoc', { from: 'home-logo' })"
      >
        <NuxtImg
          width="136"
          height="136"
          src="/logo.png"
          class="d-block"
          fetchpriority="high"
          preload
          alt="Koryta.pl logo"
        />
      </NuxtLink>
      <div>
        <h1 class="home-hero__title text-high-emphasis">
          Sprawdzamy, którymi&nbsp;stanowiskami w&nbsp;publicznych spółkach
          podzielili się politycy
        </h1>
        <!-- Search and button in one wrapping flex line: the button goes under
             the search on a phone, at the same left edge, and beside it
             everywhere else. -->
        <div class="home-actions d-flex flex-wrap align-center">
          <omni-search />
          <!-- On a phone too, under the search and as wide as it - see
               `.home-cta` below. It was taken off phones on 2026-08-25 for
               reading as a stray control wrapped under the search ("dziwnie po
               lewej"). It came back once it led to a task a reader can start
               on the spot.

               To /oswiadczenia rather than /pomoc: reading a date off a crop
               is a task a reader can start this minute, without an account,
               and the page ends with the way on to /pomoc. So `cta:task`, not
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
        </div>
      </div>
    </div>
  </HomeSection>
  <!-- With the night's people count, the panel on how far the declarations
       got; with the 2025 pay summary, the pay panel. Which panel opens
       first is up to the home-default split. -->
  <HomeSection>
    <HomeExplorer :people="peopleProgress" :pay="pay" />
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
/* The section around it is padded too: 16px on a phone, 28px from 960 up. On
   a phone that is all there is over the headline: every line above the search
   is a line less for its results over the keyboard. */
.home-hero {
  padding: 0 16px;
}

/* Three steps, each breaking where the sentence does: four lines on a phone,
   two above it. Lines of whole pixels on a phone and from 1280 up, so that
   what is under the band is drawn on whole pixels too. */
.home-hero__title {
  font-size: clamp(1.375rem, 6.2vw, 1.5rem);
  font-weight: 700;
  letter-spacing: -0.012em;
  line-height: 1.625rem;
  text-wrap: balance;
}

.home-actions {
  gap: 12px 16px;
  margin-top: 12px;
}

/* OmniSearch's root is `display: contents`, so the field itself is the flex
   item on this line - which is why the `width: 400px` this page used to pass
   never took, `.v-input` being `flex: 1 1 auto` and free to grow past it.
   Sizing it as the flex item is what holds: it fills the line on a phone and
   stops at the width the search was always meant to have. The basis is below
   the narrowest phone, so the button wraps under it rather than squeezing it.
   Without the margin it carries for the app bar, it starts at the headline's
   edge. */
.home-actions :deep(.v-input) {
  flex: 1 1 240px;
  max-width: 400px;
  margin: 0 !important;
}

@media (min-width: 600px) {
  .home-hero__title {
    font-size: clamp(1.625rem, 4.4vw, 2rem);
    line-height: 1.2;
  }
}

@media (min-width: 960px) {
  /* The logo in a column of its own, beside both. */
  .home-hero {
    display: grid;
    grid-template-columns: 136px minmax(0, 1fr);
    align-items: center;
    column-gap: 48px;
    padding: 28px 0 20px;
  }

  .home-hero__title {
    font-size: clamp(2.25rem, 3.8vw, 3rem);
    letter-spacing: -0.03em;
    line-height: clamp(2.5rem, 4.12vw, 3.25rem);
  }

  .home-actions {
    margin-top: 28px;
  }

  /* Two thirds of the line. Capped at 400px the search stopped a third of the
     way across, and "Działaj z nami" - which is meant to read as its companion -
     started near the middle of an otherwise empty line, looking like a control
     that had come loose. */
  .home-actions :deep(.v-input) {
    max-width: 66%;
  }
}

/* Below `sm` the search fills its line and the button wraps under it, as wide
   as the search and from the same edge: standing 8px off it is what read as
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
  }
}
</style>
