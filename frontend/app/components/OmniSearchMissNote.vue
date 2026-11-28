<template>
  <!-- What the list is, and that a reader may propose what it lacks through
       the add rows under it (copy decided on 2026-11-28, board round
       search-miss-menu-r1). The visible line has to stand alone: the (i) only
       ever adds to it. -->
  <div
    class="omni-miss-note"
    data-testid="omni-search-miss-note"
    @mousedown.prevent
  >
    To spis posad w&nbsp;publicznych spółkach i&nbsp;instytucjach, nie spis
    polityków. Ciągle aktualizujemy, możesz zaproponować dodanie.
    <InfoBubble label="spis posad">
      Posady spisujemy z&nbsp;Krajowego Rejestru Sądowego, innych publicznych
      rejestrów i&nbsp;artykułów prasowych. Są tu przede wszystkim osoby, które
      znaleźliśmy na takich posadach. Brak wyniku niczego nie przesądza.
    </InfoBubble>
  </div>
</template>

<style scoped>
.omni-miss-note {
  /* Takes the width the rows give the menu instead of asking for more: left to
     itself a sentence wants the whole 520px. */
  min-width: 100%;
  /* Keeps the (i)'s larger target inside the note: past its edge it would make
     the menu scroll, or lie over the row below. */
  overflow: hidden;
  text-wrap: pretty;
  width: 0;
}

/* The bubble's 18px is a finger's width short of what a phone can hit. */
.omni-miss-note :deep(.sec-head__info) {
  position: relative;
}

.omni-miss-note :deep(.sec-head__info)::after {
  content: "";
  inset: -13px;
  position: absolute;
}
</style>
