<template>
  <!-- One root: a mismatch inside a fragment makes Vue draw the fragment a
       second time after the first instead of mending it. -->
  <div class="blog-article">
    <component
      :is="titleTag"
      class="text-h4 font-weight-bold mt-4 mb-2 blog-post__title"
    >
      {{ post.title }}
    </component>
    <BlogPostMeta :post="post" class="mb-6" />
    <p class="mb-8 blog-post__lead">
      {{ post.description }}
    </p>

    <!-- Keyed by the post: its embeds read their attributes once, so another
       post is a new body rather than this one handed new attributes. -->
    <BlogBody :key="post.slug" :post="post" />
  </div>
</template>

<script setup lang="ts">
import type { BlogPost } from "~~/shared/blog";

/** A post as a reader sees it: the title, the line over it, the lead and the
 * text. Its page titles it with the h1; the editor's preview, under a heading
 * of its own, with a `p` of the same look. */
withDefaults(defineProps<{ post: BlogPost; titleTag?: "h1" | "p" }>(), {
  titleTag: "h1",
});
</script>

<style scoped>
.blog-post__title {
  line-height: 1.25;
}

/* The body's face, tracking and ink, one size up: Vuetify's text-h6 spaced
   and tinted it until it read as a second font (decision on 2026-12-06). */
.blog-post__lead {
  color: rgb(var(--v-theme-ink-strong));
  font-size: 1.25rem;
  font-weight: 400;
  line-height: 1.55;
}
</style>
