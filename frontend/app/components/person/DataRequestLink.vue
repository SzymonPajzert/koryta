<template>
  <p class="person-rodo text-body-2 mb-0" data-person-rodo>
    <v-icon :icon="mdiScaleBalance" size="16" class="person-rodo__icon" />
    <span>
      Jesteś tą osobą?
      <NuxtLink :to="{ path: '/rodo', query: { osoba: nodeId } }">
        Poproś o poprawkę lub zgłoś sprzeciw
      </NuxtLink>
    </span>
  </p>
</template>

<script setup lang="ts">
import { mdiScaleBalance } from "@mdi/js";

/** The way from a person's page to /rodo, for the person it describes. Quiet
 * on purpose: every reader passes it, and one in thousands needs it. */
defineProps<{ nodeId: string }>();
</script>

<style scoped>
.person-rodo {
  align-items: baseline;
  color: rgb(var(--v-theme-ink-neutral));
  display: flex;
  gap: 6px;
}

.person-rodo__icon {
  align-self: center;
  flex: none;
}

.person-rodo a {
  color: rgb(var(--v-theme-ink-info));
}

/* On a phone the line spans the screen, and the floating „Zgłoś” button
   (feedback/Launcher.vue) passes over its right end as the page scrolls. The
   button's width stays clear (decision on 2026-12-09). */
@media (max-width: 599.98px) {
  .person-rodo {
    padding-inline-end: 104px;
  }
}
</style>
