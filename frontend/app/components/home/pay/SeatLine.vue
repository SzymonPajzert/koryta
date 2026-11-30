<template>
  <!-- The seat a one-line row names, and how many more paid the person in
       2025: the figure beside it sums them all, and a reader who opens that
       one company's report should not expect the whole of it there. -->
  <span>{{ text }}</span>
</template>

<script setup lang="ts">
import type { PayRow } from "~~/shared/coalitionPay";

const { row } = defineProps<{ row: PayRow }>();

const text = computed(() => {
  const others =
    row.pay > 0
      ? row.person.seats.filter((seat) => seat.pay > 0).length - 1
      : 0;
  const more =
    others > 0
      ? ` +${others}\u00a0${plural(others, "posada", "posady", "posad")}`
      : "";
  return glue(`${row.company.name} · ${row.seat.role}${more}`);
});

/** Keeps a one-letter word („w likwidacji”) off the end of a line, as Polish
 * type does. */
function glue(text: string): string {
  const once = (value: string) =>
    value.replace(/(^|\s)([aiouwzAIOUWZ]) /g, "$1$2\u00a0");
  return once(once(text));
}
</script>
