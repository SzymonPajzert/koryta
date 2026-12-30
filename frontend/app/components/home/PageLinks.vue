<template>
  <HomeSection v-if="lists.length > 0" data-testid="home-page-links">
    <div class="page-links">
      <section
        v-for="list in lists"
        :key="list.title"
        :class="`page-links__${list.type}`"
      >
        <h2 class="text-body-1 font-weight-bold mb-1">{{ list.title }}</h2>
        <ul>
          <li v-for="page in list.pages" :key="page.id">
            <NuxtLink
              :to="generateEntityUrl(list.type, page.id, page.name)"
              class="link-plain"
            >
              {{ page.name }}
            </NuxtLink>
          </li>
        </ul>
      </section>
    </div>
  </HomeSection>
</template>

<script setup lang="ts">
import { generateEntityUrl } from "~~/shared/slugs";
import type { HomeLinks } from "~~/server/api/nodes/homeLinks.get";

// Not awaited, and still in the server's html, as the feed above. A failed
// call leaves the page without these names and nothing else.
const { data } = useFetch<HomeLinks>("/api/nodes/homeLinks", {
  key: "home-links",
});

const lists = computed(() => {
  const { newest = [], people = [], places = [] } = data.value ?? {};
  return [
    { title: "Ostatnio dodane", type: "person" as const, pages: newest },
    { title: "Inne osoby", type: "person" as const, pages: people },
    { title: "Instytucje", type: "place" as const, pages: places },
  ].filter(({ pages }) => pages.length > 0);
});
</script>

<style scoped>
/* A row a list, its names one after another (decision on 2027-01-01). */
.page-links section {
  border-top: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
  padding: 12px 0 10px;
}

.page-links ul {
  column-gap: 24px;
  display: flex;
  flex-wrap: wrap;
  list-style: none;
}

.page-links a {
  display: block;
  font-size: 0.875rem;
  line-height: 20px;
  overflow-wrap: anywhere;
  padding: 5px 0;
}

/* Easier to hit with a thumb. The institutions are not drawn here, where each
   takes a line of its own or two, but stay in the html for Google. */
@media (max-width: 599.98px) {
  .page-links a {
    padding: 7px 0;
  }

  .page-links__place {
    display: none;
  }
}

/* The title beside its names. */
@media (min-width: 960px) {
  .page-links section {
    display: grid;
    grid-template-columns: 176px minmax(0, 1fr);
  }

  .page-links h2 {
    line-height: 20px;
    padding: 5px 0;
  }
}
</style>
