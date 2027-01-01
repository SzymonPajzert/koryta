<template>
  <div height="100%" :class="{ 'text-center': center }">
    <NuxtLink
      v-if="to"
      :to="to"
      class="text-decoration-none text-high-emphasis"
    >
      <h2 class="heading__title text-title-1 font-weight-bold mb-2">
        {{ title }}
      </h2>
    </NuxtLink>
    <h2 v-else class="heading__title text-title-1 font-weight-bold mb-2">
      {{ title }}
    </h2>

    <!-- Centred as a block too, not only its lines: at 75% of the column a
         centred heading's subtitle otherwise hangs off its left edge. Its
         lines are balanced, so the last is not one or two words alone. -->
    <div
      v-if="subtitle"
      class="text-body-2 text-medium-emphasis mb-4 w-100 w-md-75"
      :class="{ 'mx-auto heading__subtitle--center': center }"
    >
      {{ subtitle }}
    </div>
  </div>
</template>

<script setup lang="ts">
defineProps<{
  title: string;
  subtitle?: string;
  center?: boolean;
  to?: string;
}>();
</script>

<style scoped>
/* A section title under the page's h1, at the size it had as an h1: no
   stylesheet defines text-title-1, so the browser's own 2em was its size. */
.heading__title {
  font-size: 2em;
}

/* Below 960 px the page's headline is smaller than that, and a section's
   title stays under it. */
@media (max-width: 959.98px) {
  .heading__title {
    font-size: 1.5rem;
    line-height: 2rem;
  }
}

@media (max-width: 599.98px) {
  .heading__title {
    font-size: 1.25rem;
    line-height: 1.75rem;
  }
}

.heading__subtitle--center {
  text-wrap: balance;
}
</style>
