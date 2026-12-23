<template>
  <!-- Where the region lies, the widest first, each a link to its own page
       (decision on 2026-11-11). -->
  <nav
    v-if="above.length"
    aria-label="Położenie regionu"
    data-testid="region-trail"
  >
    <ol class="region-trail">
      <li v-for="region in above" :key="region.id" class="region-trail__item">
        <!-- Underlined at rest: a phone has no hover to find a link by. -->
        <NuxtLink
          :to="generateEntityUrl('region', region.id, region.name)"
          class="region-trail__link"
          >{{ region.name }}</NuxtLink
        >
      </li>
    </ol>
  </nav>
</template>

<script setup lang="ts">
import { generateEntityUrl } from "~~/shared/slugs";
import type { RegionLink } from "~~/shared/regionPage";

defineProps<{ above: RegionLink[] }>();
</script>

<style scoped>
/* The separator hangs in the gap before its item and is clipped where a
   wrapped line would open with it. */
.region-trail {
  color: rgb(var(--v-theme-ink-neutral));
  column-gap: 21px;
  display: flex;
  flex-wrap: wrap;
  font-size: 0.875rem;
  line-height: 1.45;
  list-style: none;
  margin: 0 0 0 -4px;
  overflow-x: clip;
  padding: 0 0 0 4px;
  row-gap: 2px;
}

.region-trail__item {
  min-width: 0;
  overflow-wrap: anywhere;
  position: relative;
}

/* The second `content` gives the mark an empty text for a screen reader. */
.region-trail__item + .region-trail__item::before {
  content: "›";
  content: "›" / "";
  left: -14px;
  position: absolute;
}

.region-trail__link {
  color: inherit;
  text-decoration: underline;
  text-decoration-color: rgba(var(--v-theme-on-surface), 0.38);
  text-underline-offset: 3px;
}

.region-trail__link:hover,
.region-trail__link:focus-visible {
  text-decoration-color: currentColor;
}
</style>
