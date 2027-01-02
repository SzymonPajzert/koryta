<template>
  <!-- The graph on a computer, a button for it on a phone, from one server
       render that cannot tell the two apart: useDisplay() reads a width of 0
       on the server and until hydration ends. So the button is drawn for both
       and hidden from a computer by class, and a computer's first paint
       already holds the panel's place: the graph mounts into it, where it used
       to replace the button a second after the page appeared and push all
       below it down - 0.3 to 0.7 of layout shift on a short page.

       With `on-request` the button is a computer's too, and no place is held
       until it is clicked. -->
  <div
    class="graph-section"
    :class="{
      'graph-section--open': open,
      'graph-section--on-request': onRequest,
      'graph-section--waiting': !settled && (open || !onRequest),
    }"
  >
    <LazyGraphContainer
      v-if="open || (!onRequest && !smAndDown)"
      :key="focusNodeId"
      :focus-node-id="focusNodeId"
      :max-depth="maxDepth"
      :source="source"
      :layout="layout"
      :height="height"
      @settled="onSettled"
    />
    <!-- Its own wrapper for the display class: `d-flex` on the same element
         is `display: flex !important` too, and it won, so a computer showed
         the button. -->
    <div v-if="!open" :class="{ 'hidden-md-and-up': !onRequest }">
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
import type { GraphLayout } from "~~/shared/graph/util";

const {
  focusNodeId,
  maxDepth = 1,
  source = undefined,
  layout = undefined,
  height = 520,
  onRequest = false,
} = defineProps<{
  /** Empty with a `source`, as on GraphContainer. */
  focusNodeId: string;
  maxDepth?: number;
  source?: string;
  /** See `GraphOptions.layout`. */
  layout?: GraphLayout;
  height?: number;
  /** The graph waits for the button on every screen, for one too large to draw
   * for a reader who may not look at it. */
  onRequest?: boolean;
}>();

const { smAndDown } = useDisplay();
/** A reader asked for the graph. A narrow screen is given the button rather
 * than the graph: it is the heaviest thing on the page and a phone shows one
 * node at a time anyway. */
const open = defineModel<boolean>("open", { default: false });
/** The panel's first answer is in. Until then the panel is laid out but not
 * drawn, so it appears whole, its legend in its final shape. Passed on, for
 * what the page draws about the graph under it. */
const settled = ref(false);
const emit = defineEmits<{ settled: [] }>();
function onSettled() {
  settled.value = true;
  emit("settled");
}
/** The least the panel can be (graph/Container.vue): a one-line 49px bar, the
 * canvas, a one-line 40px foot and the border. */
const place = computed(() => `${height + 91}px`);
</script>

<style scoped>
/* A floor, not the panel's size, so the space never outgrows the panel: where
   the bar or the foot wraps, as both do on a phone, the panel takes the rest
   itself. */
@media (min-width: 960px) {
  .graph-section:not(.graph-section--on-request) {
    min-height: v-bind(place);
  }
}

.graph-section--open {
  min-height: v-bind(place);
}

.graph-section--waiting > :deep(.graph-panel) {
  visibility: hidden;
}

/* The wait for a graph asked for is seconds long, so the canvas's own spinner
   (graph/Canvas.vue) shows in the middle of the frame. The spinner alone: the
   canvas around it moves down as the legend over it takes its final shape. */
.graph-section--on-request.graph-section--waiting :deep(.graph-loading) {
  visibility: visible;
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
