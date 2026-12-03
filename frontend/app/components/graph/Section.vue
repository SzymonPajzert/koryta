<template>
  <!-- The graph on a computer, a button for it on a phone, from one server
       render that cannot tell the two apart: useDisplay() reads a width of 0
       on the server and until hydration ends. So the button is drawn for both
       and hidden from a computer by class, and a computer's first paint
       already holds the panel's place: the graph mounts into it, where it used
       to replace the button a second after the page appeared and push all
       below it down - 0.3 to 0.7 of layout shift on a short page. -->
  <div
    class="graph-section"
    :class="{
      'graph-section--open': open,
      'graph-section--waiting': !settled,
    }"
  >
    <LazyGraphContainer
      v-if="!smAndDown || open"
      :key="focusNodeId"
      :focus-node-id="focusNodeId"
      :max-depth="maxDepth"
      @settled="settled = true"
    />
    <!-- Its own wrapper for the display class: `d-flex` on the same element
         is `display: flex !important` too, and it won, so a computer showed
         the button. -->
    <div v-if="!open" class="hidden-md-and-up">
      <div class="d-flex justify-center">
        <!-- Flat, not tonal: tonal draws the label in the theme's pale sage
             on a wash of the same sage, which is 1.73:1. Flat is black on
             sage. -->
        <v-btn
          color="primary"
          variant="flat"
          :prepend-icon="mdiGraphOutline"
          text="Pokaż graf powiązań"
          @click="open = true"
        />
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { mdiGraphOutline } from "@mdi/js";
import { useDisplay } from "vuetify";

const { focusNodeId, maxDepth } = defineProps<{
  focusNodeId: string;
  maxDepth: number;
}>();

const { smAndDown } = useDisplay();
/** A phone reader asked for the graph. A narrow screen is given the button
 * rather than the graph: it is the heaviest thing on the page and a phone
 * shows one node at a time anyway. */
const open = ref(false);
/** The panel's first answer is in. Until then the panel is laid out but not
 * drawn, so it appears whole, its legend in its final shape. */
const settled = ref(false);
</script>

<style scoped>
/* The least the panel can be (graph/Container.vue): a one-line 49px bar, the
   520px canvas, a one-line 40px foot and the border. A floor, not its size,
   so the space never outgrows the panel: where the legend or the foot wraps,
   the panel takes the rest itself, on a phone the 52-70px it is taller. */
@media (min-width: 960px) {
  .graph-section {
    min-height: 611px;
  }
}

.graph-section--open {
  min-height: 611px;
}

.graph-section--waiting > :deep(.graph-panel) {
  visibility: hidden;
}

/* Until the panel is drawn its frame holds the place (decision on
   2026-12-03): the border, and on a computer the bar and foot tinted. An inset
   shadow rather than a border, so the frame takes no room. A phone gets the
   border only: there the legend wraps and the bar is taller than 49px. */
@media (min-width: 960px) {
  .graph-section--waiting {
    border-radius: 8px;
    box-shadow: inset 0 0 0 1px rgba(var(--v-border-color), 0.18);
    background:
      linear-gradient(
          rgba(var(--v-theme-on-surface), 0.03),
          rgba(var(--v-theme-on-surface), 0.03)
        )
        top / 100% 49px no-repeat,
      linear-gradient(
          rgba(var(--v-theme-on-surface), 0.03),
          rgba(var(--v-theme-on-surface), 0.03)
        )
        bottom / 100% 40px no-repeat;
  }
}

.graph-section--waiting.graph-section--open {
  border-radius: 8px;
  box-shadow: inset 0 0 0 1px rgba(var(--v-border-color), 0.18);
}
</style>
