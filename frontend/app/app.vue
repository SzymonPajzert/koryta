<template>
  <v-app>
    <NuxtLayout>
      <NuxtPage />
    </NuxtLayout>
  </v-app>
</template>

<style scoped></style>

<style>
html {
  scroll-behavior: smooth;
}

/* Vuetify's indeterminate loading bar moves its two strips with left and
   right, so every frame of a running bar is a layout shift - too small to
   count alone, but frequent enough to hold Chrome's layout-shift window open:
   two separate jumps seconds apart, with a bar running between them, counted
   as one, 0.54 becoming 0.82 on /eksploruj/tabela on a phone. The same motion
   as a transform, which is never a layout shift: each strip spans the track
   and is scaled to the width Vuetify's offsets give it and moved to where
   they put it, keyframe for keyframe (indeterminate-ltr and
   indeterminate-short-ltr in VProgressLinear.css). A reversed bar keeps
   Vuetify's own; nothing on the site draws one. */
.v-progress-linear:not(.v-progress-linear--reverse)
  .v-progress-linear__indeterminate
  :is(.long, .short) {
  left: 0;
  right: 0;
  /* Nothing to see where the animation does not run (a screenshot with
     animations off), as with Vuetify's 0px-wide strips. */
  transform: scaleX(0);
  transform-origin: left center;
}

.v-progress-linear:not(.v-progress-linear--reverse)
  .v-progress-linear__indeterminate
  .long {
  animation-name: indeterminate-ltr-by-transform;
}

.v-progress-linear:not(.v-progress-linear--reverse)
  .v-progress-linear__indeterminate
  .short {
  animation-name: indeterminate-short-ltr-by-transform;
}

@keyframes indeterminate-ltr-by-transform {
  0%,
  60% {
    transform: translateX(-90%) scaleX(0.9);
  }
  100% {
    transform: translateX(100%) scaleX(0.35);
  }
}

@keyframes indeterminate-short-ltr-by-transform {
  0% {
    transform: translateX(-200%) scaleX(2);
  }
  60%,
  100% {
    transform: translateX(107%) scaleX(0.01);
  }
}

/* Vuetify tints disabled filled buttons by laying a dark overlay over the
   button colour, which turns our sage primary into an unreadable olive.
   Use a neutral grey container + label instead. */
.v-btn--disabled.v-btn--variant-elevated,
.v-btn--disabled.v-btn--variant-flat {
  background: rgba(var(--v-theme-on-surface), 0.12) !important;
  color: rgba(var(--v-theme-on-surface), 0.5) !important;
}

.v-btn--disabled.v-btn--variant-elevated .v-btn__overlay,
.v-btn--disabled.v-btn--variant-flat .v-btn__overlay {
  opacity: 0;
}

/* Vuetify draws a field's label as a `.v-label`, at
   `--v-medium-emphasis-opacity` - 0.6 in the light theme - over the
   rgba(0, 0, 0, 0.87) the app inherits from `.v-application`. That composites
   to #7a7a7a on white, 4.29:1, under the 4.5:1 AA asks for; and the floating
   copy, the one an outlined field shows once it holds a value and the only
   thing then naming the control, is 0.75em - 12px. The palette's neutral ink
   at full opacity measures 6.50:1.

   Global rather than per-page: the label is a Vuetify default, so every form
   on the site carries it. Three classes deep, which leaves Vuetify's own
   four-class `.v-field--error:not(.v-field--disabled) .v-label.v-field-label`
   ahead of it, so an invalid field still labels itself in red. */
.v-field .v-label.v-field-label {
  opacity: 1;
  color: rgb(var(--v-theme-ink-neutral));
}

/* A link that is the row rather than a call to action - an entry name in a
   list, where every row carries one and the browser default turns the whole
   column blue. Reads as body text, underlines only when it is actually being
   pointed at, so the affordance survives without the colour.

   Global because the profile card and the review queue render the same
   proposal and must not drift apart; `.zrodla-link` and `.contributors__link`
   are older, scoped copies of these exact rules. */
.link-plain,
.link-plain:visited {
  color: inherit;
  text-decoration: none;
}

.link-plain:hover,
.link-plain:focus-visible {
  text-decoration: underline;
}

/* ---- the section shell an entity page is made of ----

   A heading (`sec-head`), a sentence under it (`k-lead`), and a stack of cards
   (`k-card`). `PageSection.vue` renders the first two; the third is here
   because the entries in a section are drawn by a *different* component than
   the section itself, so a scoped rule can never reach them. That is the
   mechanical reason five components ended up hand-copying this block - and the
   copies drifted: `k-card` was 10px round in `succession/PersonChanges.vue`
   and 8px in `succession/CompanyChanges.vue`, its sage rail 3px inset in one
   and 4px full-height in the other, `sec-head` centred with an 8px gap in
   four components and baseline-aligned with a 10px one in the fifth, and the
   notes had no card at all - they were a read-only form. A reader reported the
   result twice ("notatki odstają od reszty strony osoby"), which is what a
   fifth copy buys. There is one rule now; a component that needs something
   else says so in a class of its own rather than redefining these. */

/* The site's card: a white surface, a hairline, and a hover that says it is a
   thing rather than a paragraph. Sage is a fill and a border here and never
   ink - `text-primary` on this theme is 1.85:1. */
.k-card {
  background: rgb(var(--v-theme-surface));
  border: 1px solid rgba(var(--v-border-color), 0.16);
  border-radius: 10px;
  /* For the one card whose header carries a tint - the batch strip on a
     company page. Without it that strip squares off the top corners; the
     alternative is rounding the header separately wherever one exists. */
  overflow: hidden;
  position: relative;
  transition:
    border-color 0.2s ease,
    box-shadow 0.2s ease;
}

.k-card:hover {
  border-color: rgba(var(--v-theme-primary), 0.9);
  box-shadow: 0 4px 14px rgba(0, 0, 0, 0.07);
}

/* The sage edge, opt-in: a card that carries a claim about somebody - a
   handover, a board seat, a note a reader signed - takes it, and `k-note`
   never does. Inset top and bottom so it reads as a marker on the card rather
   than as a fourth border. */
.k-card--accent::before {
  background: rgb(var(--v-theme-primary));
  border-radius: 99px;
  bottom: 11px;
  content: "";
  left: 0;
  position: absolute;
  top: 11px;
  width: 3px;
}

/* Not a card: something the section says about itself - what it could not find
   or what it is withholding. Dashed, so it cannot be mistaken for a record. */
.k-note {
  background: rgb(var(--v-theme-surface));
  border: 1px dashed rgba(var(--v-border-color), 0.3);
  border-radius: 8px;
  padding: 12px 16px;
}

.k-note + .k-note {
  margin-top: 12px;
}

/* `flex-wrap` for the company page, whose headings carry a caption beside them
   that has to be allowed to drop to its own line on a phone. */
.sec-head {
  align-items: center;
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.sec-head__icon {
  color: rgba(var(--v-theme-on-surface), 0.38);
}

.k-lead {
  color: rgba(var(--v-theme-on-surface), 0.6);
  font-size: 0.75rem;
  line-height: 1.5;
  margin: 4px 0 12px;
  max-width: 78ch;
}
</style>
