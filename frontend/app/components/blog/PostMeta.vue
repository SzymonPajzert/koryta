<template>
  <!-- A div, not a p: the chip draws a div, and a browser ends a p at a div,
       so the page it builds no longer matches the one Vue hydrates. -->
  <div class="text-body-2 text-medium-emphasis">
    <time :datetime="post.date">{{ longDate(post.date) }}</time>
    · {{ post.authors.join(", ")
    }}<template v-if="post.readingMinutes !== null">
      · {{ post.readingMinutes }} min czytania
    </template>
    <v-chip v-if="post.draft" size="x-small" variant="tonal" class="ml-1">
      szkic
    </v-chip>
  </div>
</template>

<script setup lang="ts">
import type { BlogPostSummary } from "~~/shared/blog";
import { longDate } from "~~/shared/dates";

/** The line over a post: when, who, how long - where a reading time is
 * stated. A draft says so - it is only ever seen in a local build. */
defineProps<{ post: BlogPostSummary }>();
</script>
