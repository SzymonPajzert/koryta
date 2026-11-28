<template>
  <!-- One span, no wrapper. The <div> this used to be gave `text-overflow`
       below nothing to clip, so the 120px cap /eksploruj/tabela puts on the
       chip on a phone did nothing, and in card/PeopleList's `#append` the
       chips stacked one per line above the chevron rather than sitting beside
       it. Every other caller drops the chip into a flex row, where a block
       root and an inline one lay out the same. -->
  <!-- A space in front of the name, for whatever reads the page as text
       rather than looking at it - a search engine building a snippet, a
       screen reader, a copy and paste. Callers put the chip straight after a
       name, and Google's snippet read "Romuald BosakowskiPO". It is never
       drawn: a space at the start of the chip's own line collapses. -->
  <span
    class="chip"
    :class="kind"
    :style
    :title
    v-on="says ? { click: onClick } : {}"
  >
    <!-- What the pale fill says, for the same readers. -->
    <span v-if="tie" class="d-sr-only">{{
      tie === "backing" ? " poparcie" : " powiązanie"
    }}</span>
    {{ ` ${party}` }}
    <!-- Below: above, on a phone, it lies over the name the chip is by. -->
    <v-tooltip
      v-if="says"
      activator="parent"
      location="bottom"
      max-width="280"
      :open-on-hover="!touch"
      :open-on-click="touch"
      data-testid="party-chip-note"
    >
      {{ says }}
    </v-tooltip>
  </span>
</template>

<script setup lang="ts">
import { computed } from "vue";
import { backingChipPaint, OTHER_PARTY, partyChipPaint } from "~~/shared/misc";
import { ink } from "~~/shared/colors";

const {
  party,
  tie = undefined,
  note = undefined,
  paint = undefined,
} = defineProps<{
  party: string;
  /** The chip's paint, where its label is not a party the site paints: on
   * the home page's 2025 pay tab KO wears PO's colours and Trzecia Droga
   * stripes of PSL's and Polska 2050's (`coalitionPartyPaint`). */
  paint?: { background: string; color: string };
  /** How the person is tied to the party, where it is not the plain way. A
   * full chip is a party of the person's own, one whose list they stood on or
   * that they belong to; a backing PKW recorded, or a tie through somebody
   * else (`Person.connectedParties`), is a pale one with the party's colour
   * down its left edge (decisions on 2026-11-17, 11-28 and 12-10). A backer
   * that is no party is a small grey chip. */
  tie?: "backing" | "connected";
  /** What the chip says when pointed at, focused or tapped. */
  note?: string;
}>();

const kind = computed(() =>
  tie
    ? [`chip--${tie}`, { "chip--backer": !partyChipPaint(party) }]
    : undefined,
);

/** What the chip says of itself, where its look alone does not. */
const says = computed(
  () =>
    note ??
    (tie === "connected"
      ? "Powiązanie z partią, np. przez rodzinę"
      : undefined),
);

// The ink used to be a three-name map of the parties that get white text, with
// a near-black fallback, so Konfederacja's #102440 painted #090707 on navy at
// 1.29:1 and SLD's #D40E20 was one step behind it. `partyChipPaint` measures
// the fill instead, which a colour added to `partyColors` cannot get wrong -
// and it corrects PO too, whose white ink on #fca241 was 2.02:1.
//
// `backgroundColor` is left off entirely for a party `shared/misc` has no
// colour for, so that whatever surface the caller draws on shows through
// rather than being overridden with the string "undefined".
const style = computed(() => {
  if (paint) return paint;
  if (tie) return backingChipPaint(party);
  return partyChipPaint(party) ?? { color: ink.strong };
});

/** „Inne” names no party, so the chip says what it stands for to whoever
 * stops on it. Every other chip is its own explanation, or has a `note`. */
const title = computed(() =>
  !says.value && party === OTHER_PARTY
    ? "Powiązanie polityczne spoza głównych partii"
    : undefined,
);

/** Whether there is nothing to point with, so that a tap opens the note. The
 * server draws no note, and need not know. */
const touch = import.meta.client && matchMedia("(hover: none)").matches;

/** The tap that opens the note must not also follow the link of the row the
 * chip is in. With a mouse the click is the link's. */
function onClick(event: MouseEvent) {
  if (!touch) return;
  event.preventDefault();
  event.stopPropagation();
}
</script>

<style scoped>
.chip {
  /* Inline-block and not inline: an inline box ignores the width a caller caps
   * it at, which is what the ellipsis below needs to have anything to do. */
  display: inline-block;
  /* The chip is its own root now, so in a flex row it is the flex item - and a
   * flex item stretches to the cross axis unless told otherwise. Beside the
   * `text-h5` heading in EntityDetailsCard's `v-card-title` that made the chip
   * as tall as the person's name. It did not show while the root was a <div>
   * wrapping this span: the div stretched and the inline span inside it kept
   * its text height. Ignored outside a flex or grid parent, which is every
   * other caller. */
  align-self: center;
  padding: 0.1rem 0.4rem;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  border-radius: 0.3rem;
  font-weight: 550;
}

/* As tall as a filled chip: the frame takes its width out of the padding, and
   the stripe all but 2px of its own. */
.chip--backing,
.chip--connected {
  border: 1.5px solid;
  border-left-width: 6px;
  padding: calc(0.1rem - 1.5px) calc(0.4rem - 1.5px) calc(0.1rem - 1.5px)
    calc(0.4rem - 4px);
}

/* Smaller than a party's, and on as many lines as it takes: an association's
   name runs to forty letters, which a phone's row cannot hold on one. */
.chip--backer {
  border-width: 0 0 0 5px;
  font-size: 0.75rem;
  font-weight: 500;
  line-height: 1.5;
  overflow-wrap: anywhere;
  padding: 0.1rem 0.4rem 0.1rem calc(0.4rem - 1px);
  white-space: normal;
}

.chip[tabindex] {
  cursor: help;
}

.chip[tabindex]:focus-visible {
  outline: 2px solid rgb(var(--v-theme-ink-neutral));
  outline-offset: 2px;
}
</style>
