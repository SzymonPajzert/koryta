<template>
  <!-- Polite, so a screen reader hears the date it typed said back without
       being cut off mid-word by the next key. -->
  <p
    class="ow-reading"
    :class="[`ow-reading--${tone}`, { 'ow-reading--compact': compact }]"
    aria-live="polite"
    data-testid="declaration-reading"
  >
    <v-icon
      v-if="tone === 'ok' || tone === 'warning'"
      :icon="tone === 'warning' ? mdiAlertOutline : mdiCheck"
      size="16"
      class="ow-reading__icon"
    />
    <span class="ow-reading__words">{{ words }}</span>
    <!-- The hidden full stop keeps a screen reader from running the date
         into the hint („2024Osoba”). -->
    <span
      v-if="warning"
      class="ow-reading__warning"
      data-testid="declaration-reading-warning"
      ><span class="d-sr-only">. </span>{{ warning }}</span
    >
  </p>
</template>

<script setup lang="ts">
import { mdiAlertOutline, mdiCheck } from "@mdi/js";
import { readTyped } from "~/utils/declarationReading";

/** The line beside a date field that says back what it understood: „15 lipca
 * 1979”, or why what was typed is not a date yet.
 *
 * A problem is said once all eight digits are typed, once the reader stops
 * typing short of them, or once the reader tried to save - not on every key
 * of a date still being typed, when it would only flicker. Until then the
 * line is empty: the field's own „dd.mm.rrrr” says how to type a date, and no
 * examples stand under the field. */
const props = withDefaults(
  defineProps<{
    text: string;
    /** The reader tried to save: a problem now stops the save, so it says
     * so in the danger ink rather than as a hint. */
    attempted?: boolean;
    /** The reader stopped typing short of the whole date, so what is missing
     * is worth saying: „Pomiń” stays until it is typed, and this says why. */
    stalled?: boolean;
    compact?: boolean;
    /** The day the date is held against for an age that cannot be
     * (`readingReference`); today when not given. */
    reference?: string | null;
  }>(),
  { attempted: false, stalled: false, compact: false, reference: null },
);

const reading = computed(() =>
  props.reference
    ? readTyped(props.text, new Date(), props.reference)
    : readTyped(props.text),
);

/** An age nobody on a council can be: said, never in the way of saving. */
const warning = computed(() =>
  reading.value.state === "ok" ? (reading.value.warning ?? "") : "",
);

const tone = computed<"idle" | "ok" | "warning" | "hint" | "error">(() => {
  const r = reading.value;
  if (r.state === "ok") return r.warning ? "warning" : "ok";
  if (r.state === "empty") return "idle";
  if (props.attempted) return "error";
  return r.whole || props.stalled ? "hint" : "idle";
});

const words = computed(() => {
  const r = reading.value;
  if (r.state === "ok") return r.words;
  // Nothing typed is no problem: the button skips the crop then.
  if (r.state === "empty" || tone.value === "idle") return "";
  return r.words;
});
</script>

<style scoped>
.ow-reading {
  align-items: center;
  color: rgb(var(--v-theme-ink-neutral));
  display: flex;
  font-size: 0.875rem;
  flex-wrap: wrap;
  gap: 2px 6px;
  line-height: 1.25rem;
  margin: 0;
  min-height: 1.25rem;
}

/* The date stays on one line; on a phone the hint goes under it whole
   rather than squeezing it into a column. */
.ow-reading__words {
  white-space: nowrap;
}

.ow-reading--compact {
  font-size: 0.8125rem;
}

.ow-reading--ok,
.ow-reading--warning {
  color: rgb(var(--v-theme-ink-strong));
  font-weight: 500;
}

.ow-reading__icon {
  color: rgb(var(--v-theme-ink-success));
}

.ow-reading--warning .ow-reading__icon,
.ow-reading__warning {
  color: rgb(var(--v-theme-ink-warning));
}

.ow-reading--error {
  color: rgb(var(--v-theme-ink-danger));
}
</style>
