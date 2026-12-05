<template>
  <NuxtLink
    :to="post.path"
    :data-testid="`blog-post-card-${post.slug}`"
    class="blog-insert"
    :class="{ 'blog-insert--text-only': !hasFigure }"
    :aria-labelledby="`${id}-kicker ${id}-title`"
    :aria-describedby="`${id}-when ${id}-lead ${id}-authors`"
  >
    <!-- The picture is the post's link preview, so it is a chart or a map
         made for sharing: framed rather than bled, because it is a figure
         from the text and not a photograph. Its alt is empty: the title
         beside it already names the link, and a chart read out of context
         says nothing. -->
    <figure
      v-if="hasFigure"
      ref="figure"
      class="blog-insert__figure"
      :class="{ 'blog-insert__figure--whole': letterboxed }"
    >
      <NuxtImg
        :src="post.image"
        alt=""
        width="1200"
        height="630"
        fit="inside"
        sizes="375:82vw 600:40vw lg:450px"
        format="webp"
        loading="lazy"
        decoding="async"
        class="blog-insert__image"
        @load="fitPicture"
        @error="imageFailed = true"
      />
    </figure>

    <!-- The section flag, and the date beside it: the feed is in date order,
         and every card around this one says when before it says anything
         else. -->
    <div class="blog-insert__flag">
      <span :id="`${id}-kicker`" class="blog-insert__kicker text-overline">
        Z bloga
      </span>
      <span :id="`${id}-when`" class="blog-insert__when text-caption">
        <time :datetime="post.date">{{ longDate(post.date) }}</time>
        <template v-if="post.readingMinutes !== null">
          · {{ post.readingMinutes }} min czytania
        </template>
      </span>
      <!-- As /blog marks it. Only ever seen in a local build. -->
      <v-chip v-if="post.draft" size="x-small" variant="tonal">szkic</v-chip>
    </div>

    <!-- An h3: the feed it sits in is headed by „Co nowego”, an h2. -->
    <h3 :id="`${id}-title`" class="blog-insert__title">{{ post.title }}</h3>

    <p :id="`${id}-lead`" class="blog-insert__lead">{{ post.description }}</p>

    <div class="blog-insert__foot">
      <span :id="`${id}-authors`" class="blog-insert__authors text-body-2">
        {{ byline }}
      </span>
      <!-- Said in words as well as by the hover, because half the readers
           are on a phone, where nothing hovers: the cards around this one
           carry an arrow at rest for the same reason. -->
      <span class="blog-insert__go text-body-2">
        Czytaj wpis
        <v-icon :icon="mdiArrowRight" class="blog-insert__go-icon" size="16" />
      </span>
    </div>
  </NuxtLink>
</template>

<script setup lang="ts">
import { mdiArrowRight } from "@mdi/js";
import type { BlogPostSummary } from "~~/shared/blog";
import { longDate } from "~~/shared/dates";

const props = defineProps<{ post: BlogPostSummary }>();

/** Set when the picture the front matter names cannot be loaded, which turns
 * the insert into the text-only one rather than leaving a broken image in a
 * frame. NuxtImg reports a failure that happened before hydration too. */
const imageFailed = ref(false);

const hasFigure = computed(
  () => Boolean(props.post.image) && !imageFailed.value,
);

/** The frame's proportions, those of a link preview (1200x630). */
const FIGURE_RATIO = 1200 / 630;

/** Set once the picture has loaded and turns out to be made to other
 * proportions than the frame's: a portrait, a square or a panorama. Cut to
 * the frame from the centre, a chart like that loses its heading, or the one
 * region it is about, so it is shown whole on the frame's tint instead. One
 * close to the frame's shape (16:9, 2:1) still fills it. The server sends
 * the picture uncropped (`fit="inside"`) so there is something whole to show,
 * and the frame's size never changes, so deciding after the load moves
 * nothing on the page. */
const letterboxed = ref(false);

const figure = useTemplateRef<HTMLElement>("figure");

/** The file's own proportions, from the loaded image. With a srcset the
 * natural size is scaled by the density the browser assumed, but both sides
 * by the same factor, so the ratio is the file's. NuxtImg re-emits a load
 * that happened before hydration as an event with no target, hence the
 * lookup in the figure. */
function fitPicture() {
  const image = figure.value?.querySelector("img");
  if (!image?.naturalHeight) return;
  const ratio = image.naturalWidth / image.naturalHeight;
  letterboxed.value = Math.abs(ratio - FIGURE_RATIO) > 0.2;
}

/** One or two names fit on the foot's line beside „Czytaj wpis”; from three
 * on it names the first and says there are more („i in.”), as the byline
 * under a newspaper piece does. The post's own page lists them all. */
const byline = computed(() => {
  const { authors } = props.post;
  return authors.length > 2 ? `${authors[0]} i in.` : authors.join(", ");
});

/** The link is named by the flag and the title alone, and described by the
 * date, the lead and the authors. Left to its contents, a screen reader would
 * read the whole insert out as the name of one link. The slug is unique on the
 * page, and the same on the server and in the browser. */
const id = computed(() => `blog-insert-${props.post.slug}`);
</script>

<style scoped>
/* An insert, not a card. Everything else in the feed is a white box about one
   person; a post is writing, and it is set the way a newspaper sets a piece
   that breaks into a page of listings: no box, no lift, a rule over its head.
   The rule is the top bar's .2 at twice the bar's weight: with no box it is
   the only edge the insert has, and it has to hold its own against the
   cards' hairlines from across the page. Nothing rules it off below. The
   next card's own box closes it, and two posts in a row read as two stories
   under two rules rather than a stutter of parallel lines. Its text is inset
   by the cards' 20px, so it lines up with what is written in them rather
   than with their outer edge. */
.blog-insert {
  border-top: 2px solid rgba(var(--v-border-color), 0.2);
  color: inherit;
  display: grid;
  grid-template-areas:
    "figure"
    "flag"
    "title"
    "lead"
    "foot";
  grid-template-columns: minmax(0, 1fr);
  padding: 16px 20px;
  text-decoration: none;
  transition: background-color 0.2s ease;
}

/* Drawn inside the insert: it spans the scroll container's full width, which
   clips anything outside it. Square, because the rule is. */
.blog-insert:focus-visible {
  outline: 2px solid rgba(var(--v-theme-on-surface), 0.87);
  outline-offset: -2px;
}

.blog-insert__figure {
  aspect-ratio: 40 / 21;
  background: rgba(var(--v-theme-on-surface), 0.06);
  border-radius: 8px;
  grid-area: figure;
  margin: 0 0 16px;
  overflow: hidden;
  position: relative;
}

/* The frame, drawn over the picture rather than round it: a chart on a white
   ground has no edge of its own, and a border outside it would sit a pixel
   off the image's corners. */
.blog-insert__figure::after {
  border-radius: inherit;
  box-shadow: inset 0 0 0 1px rgba(var(--v-theme-on-surface), 0.1);
  content: "";
  inset: 0;
  pointer-events: none;
  position: absolute;
}

.blog-insert__image {
  display: block;
  height: 100%;
  object-fit: cover;
  width: 100%;
}

.blog-insert__figure--whole .blog-insert__image {
  object-fit: contain;
}

.blog-insert__flag {
  align-items: center;
  column-gap: 12px;
  display: flex;
  flex-wrap: wrap;
  grid-area: flag;
  margin-bottom: 8px;
  row-gap: 4px;
}

/* Vuetify's overline, as the filter panels head their groups, in the site's
   ink. Its own line is twice the type's height, which would push the title
   away from the flag it belongs to. */
.blog-insert__kicker {
  color: rgb(var(--v-theme-ink-sage));
  line-height: 1rem;
}

.blog-insert__when {
  color: rgba(var(--v-theme-on-surface), 0.7);
  line-height: 1rem;
}

/* One step above a person's name at every width, and below the section's
   own heading. Set in rem, as the text around it is, so a reader who raises
   the browser's font size keeps the step between the two. Clamped to three
   lines as a guard only: a headline is written to fit in two. The underline
   is there at rest in a transparent colour, so hovering only inks it in and
   the title never shifts by a pixel. */
.blog-insert__title {
  -webkit-box-orient: vertical;
  color: rgba(var(--v-theme-on-surface), 0.87);
  display: -webkit-box;
  font-size: 1.375rem;
  font-weight: 700;
  grid-area: title;
  letter-spacing: -0.01em;
  -webkit-line-clamp: 3;
  line-clamp: 3;
  line-height: 1.75rem;
  margin: 0;
  overflow: hidden;
  overflow-wrap: anywhere;
  text-decoration-color: transparent;
  text-decoration-line: underline;
  text-decoration-thickness: 2px;
  text-underline-offset: 0.12em;
  text-wrap: balance;
  transition: text-decoration-color 0.2s ease;
}

/* In the grey the cards give a person's role, at reading size. Three lines
   hold a lead written to the length of a link preview; a longer one is cut,
   and the post itself has the rest. */
.blog-insert__lead {
  -webkit-box-orient: vertical;
  color: rgba(var(--v-theme-on-surface), 0.72);
  display: -webkit-box;
  font-size: 1rem;
  grid-area: lead;
  -webkit-line-clamp: 3;
  line-clamp: 3;
  line-height: 1.5;
  margin: 8px 0 0;
  overflow: hidden;
  overflow-wrap: anywhere;
  text-wrap: pretty;
}

/* The authors and the jump line share one line, the jump line at its end,
   whatever the byline holds. Two long names wrap inside their own column,
   and the jump line stays on the first one rather than dropping under them
   into a staircase. */
.blog-insert__foot {
  align-items: baseline;
  column-gap: 16px;
  display: flex;
  grid-area: foot;
  margin-top: 12px;
}

.blog-insert__authors {
  color: rgba(var(--v-theme-on-surface), 0.7);
  flex: 1 1 auto;
  font-weight: 500;
  min-width: 0;
  overflow-wrap: anywhere;
}

.blog-insert__go {
  align-items: center;
  color: rgba(var(--v-theme-on-surface), 0.87);
  display: inline-flex;
  flex: none;
  font-weight: 500;
  gap: 4px;
  white-space: nowrap;
}

/* Side by side from a tablet up: the text on the left, the figure on the
   right, both hung from the rule, the flag on the figure's top edge. The
   byline follows the lead, as a newspaper runs it straight under the
   standfirst. The empty last row takes whatever height the figure adds, so
   a short lead leaves its spare height under the byline as air, and not as
   a hole in the middle of the text. */
@media (min-width: 600px) {
  .blog-insert {
    column-gap: 32px;
    grid-template-areas:
      "flag figure"
      "title figure"
      "lead figure"
      "foot figure"
      ". figure";
    grid-template-columns: minmax(0, 3fr) minmax(0, 2fr);
    grid-template-rows: auto auto auto auto 1fr;
    padding-block: 20px;
  }

  .blog-insert__figure {
    align-self: start;
    margin: 0;
  }

  /* The column is narrow here, and a headline of an ordinary length needs a
     line more than it does beside a desktop's figure. */
  .blog-insert__title {
    -webkit-line-clamp: 4;
    line-clamp: 4;
  }

  .blog-insert__foot {
    margin-top: 16px;
  }

  /* Without a picture the lead takes the figure's place, set off by a column
     rule, as a standfirst is: the insert keeps its proportions, and there is
     no empty frame waiting for an image. The gap is the picture layout's and
     the rule opens the lead's column, so it falls on the line the figure
     starts on in a post above or below. The flag runs over both columns, so
     the lead starts on the title's line. */
  .blog-insert--text-only {
    grid-template-areas:
      "flag flag"
      "title lead"
      "foot lead"
      ". lead";
    grid-template-rows: auto auto auto 1fr;
  }

  /* Moved down onto the title's first baseline, so the two columns start as
     one line. Grid's own baseline alignment does not reach an item spanning
     rows, so the step is the measured difference between the two first
     baselines at these sizes, in rem as they are. */
  .blog-insert--text-only .blog-insert__lead {
    border-left: 1px solid rgba(var(--v-border-color), 0.16);
    -webkit-line-clamp: 4;
    line-clamp: 4;
    margin: 0.25rem 0 0;
    padding-left: 16px;
  }
}

@media (min-width: 960px) {
  .blog-insert {
    column-gap: 40px;
    padding-block: 24px;
  }

  .blog-insert__flag {
    margin-bottom: 12px;
  }

  /* Three lines of this size already stand taller than the figure beside
     them. */
  .blog-insert__title {
    font-size: 1.75rem;
    letter-spacing: -0.015em;
    -webkit-line-clamp: 3;
    line-clamp: 3;
    line-height: 2.125rem;
  }

  .blog-insert__lead {
    margin-top: 12px;
  }

  .blog-insert--text-only .blog-insert__lead {
    margin-top: 0.5625rem;
    padding-left: 20px;
  }
}

/* With no box to lift, the pointer and the finger get the insert's whole
   area washed in instead, which draws the link's extent under the rule. A
   tap also inks the title in, the only other feedback a phone gets. */
.blog-insert:active {
  background-color: rgba(var(--v-theme-on-surface), 0.06);
}

.blog-insert:active .blog-insert__title,
.blog-insert:focus-visible .blog-insert__title {
  text-decoration-color: currentColor;
}

@media (hover: hover) {
  .blog-insert:hover {
    background-color: rgba(var(--v-theme-on-surface), 0.03);
  }

  .blog-insert:hover .blog-insert__title {
    text-decoration-color: currentColor;
  }
}

/* The arrow steps forward, the same step the cards' arrow takes. The picture
   stays still: zooming it would crop the chart it is there to show whole. */
@media (hover: hover) and (prefers-reduced-motion: no-preference) {
  .blog-insert__go-icon {
    transition: transform 0.2s ease;
  }

  .blog-insert:hover .blog-insert__go-icon {
    transform: translateX(3px);
  }
}
</style>
