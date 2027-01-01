<template>
  <v-card
    :to="post.path"
    :data-testid="`blog-post-card-${post.slug}`"
    class="blog-card"
    :class="{ 'blog-card--text-only': !hasFigure }"
    :aria-labelledby="`${id}-title`"
    :aria-describedby="`${id}-lead ${id}-meta`"
    flat
    rounded="lg"
  >
    <!-- The picture is the post's link preview, so it is a chart or a map
         made for sharing: framed rather than bled, because it is a figure
         from the text and not a photograph. Its alt is empty: the title
         beside it already names the link, and a chart read out of context
         says nothing. -->
    <figure
      v-if="hasFigure"
      ref="figure"
      class="blog-card__figure"
      :class="{ 'blog-card__figure--whole': letterboxed }"
    >
      <NuxtImg
        :src="post.image"
        alt=""
        width="1200"
        height="630"
        fit="inside"
        sizes="375:90vw 600:41vw lg:460px"
        format="webp"
        loading="lazy"
        decoding="async"
        class="blog-card__image"
        @load="fitPicture"
        @error="imageFailed = true"
      />
    </figure>

    <div class="blog-card__text">
      <!-- An h3: the feed it sits in is headed by „Co nowego”, an h2. -->
      <h3 :id="`${id}-title`" class="blog-card__title">{{ post.title }}</h3>

      <div class="blog-card__rest">
        <p :id="`${id}-lead`" class="blog-card__lead">{{ post.description }}</p>

        <div class="blog-card__foot">
          <!-- „szkic” as /blog marks it. Only ever seen in a local build. -->
          <div :id="`${id}-meta`" class="blog-card__meta">
            <span class="blog-card__when"
              ><time :datetime="post.date">{{ longDate(post.date) }}</time
              >{{ length
              }}<v-chip
                v-if="post.draft"
                size="x-small"
                variant="tonal"
                class="ml-2"
                >szkic</v-chip
              ></span
            >
            <span class="blog-card__authors">{{ byline }}</span>
          </div>
          <!-- Said in words as well as by the hover, because half the readers
               are on a phone, where nothing hovers: the cards around this one
               carry an arrow at rest for the same reason. -->
          <span class="blog-card__go">
            Czytaj wpis
            <v-icon
              :icon="mdiArrowRight"
              class="blog-card__go-icon"
              size="18"
            />
          </span>
        </div>
      </div>
    </div>
  </v-card>
</template>

<script setup lang="ts">
import { mdiArrowRight } from "@mdi/js";
import type { BlogPostSummary } from "~~/shared/blog";
import { longDate } from "~~/shared/dates";

const props = defineProps<{ post: BlogPostSummary }>();

/** Set when the picture the front matter names cannot be loaded, which turns
 * the card into the text-only one rather than leaving a broken image in a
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

/** Nothing where no reading time is stated. */
const length = computed(() => {
  const { readingMinutes } = props.post;
  return readingMinutes === null ? "" : ` · ${readingMinutes} min czytania`;
});

/** One or two names fit on the foot's line beside „Czytaj wpis”; from three
 * on it names the first and says there are more („i in.”), as the byline
 * under a newspaper piece does. The post's own page lists them all. */
const byline = computed(() => {
  const { authors } = props.post;
  return authors.length > 2 ? `${authors[0]} i in.` : authors.join(", ");
});

/** The link is named by the title alone, and described by the lead, the date
 * and the authors. Left to its contents, a screen reader would read the whole
 * card out as the name of one link. The slug is unique on the page, and the
 * same on the server and in the browser. */
const id = computed(() => `blog-card-${props.post.slug}`);
</script>

<style scoped>
/* `CardEmployment`'s card: its surface, hairline, radius and lift on hover, so
   a post reads as one more thing that is new. Without its rail, which marks a
   card as being about a person. */
.blog-card {
  background: rgb(var(--v-theme-surface));
  border: 1px solid rgba(var(--v-border-color), 0.16);
  display: flex;
  flex-direction: column;
  overflow: hidden;
  transition:
    border-color 0.2s ease,
    box-shadow 0.2s ease,
    transform 0.2s ease;
}

.blog-card:hover {
  border-color: rgba(var(--v-theme-primary), 0.9);
  box-shadow: 0 6px 20px rgba(0, 0, 0, 0.09);
  transform: translateY(-2px);
}

/* Inside the card: the feed's scroll container clips anything outside it. */
.blog-card:focus-visible {
  outline: 2px solid rgb(var(--v-theme-ink-sage));
  outline-offset: -2px;
}

/* Vuetify's own hover overlay on top of a near-white surface is a grey wash
   that fights the lift above. */
.blog-card :deep(.v-card__overlay) {
  display: none;
}

/* Set in from the card's edge: run up to it, a chart's title and axis would
   sit on the hairline. The ratio holds the place before the file arrives. */
.blog-card__figure {
  aspect-ratio: 40 / 21;
  background: rgba(var(--v-theme-on-surface), 0.06);
  border-radius: 4px;
  flex: none;
  margin: 12px 12px 0;
  overflow: hidden;
  position: relative;
}

/* The frame, drawn over the picture rather than round it: a chart on a white
   ground has no edge of its own, and a border outside it would sit a pixel
   off the image's corners. */
.blog-card__figure::after {
  border-radius: inherit;
  box-shadow: inset 0 0 0 1px rgba(var(--v-theme-on-surface), 0.1);
  content: "";
  inset: 0;
  pointer-events: none;
  position: absolute;
}

.blog-card__image {
  display: block;
  height: 100%;
  object-fit: cover;
  width: 100%;
}

.blog-card__figure--whole .blog-card__image {
  object-fit: contain;
}

/* The neighbours' padding, so the text starts where a person's card does. */
.blog-card__text {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  gap: 8px;
  justify-content: center;
  min-width: 0;
  padding: 16px 16px 16px 20px;
}

/* At every width between a person's name (16px) and the section's own heading
   (20, 24 and 32px). Clamped as a guard only: a headline is written to fit in
   two lines. */
.blog-card__title {
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 3;
  display: -webkit-box;
  font-size: 1.125rem;
  font-weight: 700;
  letter-spacing: -0.005em;
  line-clamp: 3;
  line-height: 1.5rem;
  margin: 0;
  overflow: hidden;
  overflow-wrap: anywhere;
  text-wrap: balance;
}

.blog-card__rest {
  display: flex;
  flex-direction: column;
  gap: 12px;
  min-width: 0;
}

/* The lead and the foot in `text-body-2`'s size and tracking, as the cards
   around this one set a role and a company. The lines hold a lead of a link
   preview's length; a longer one is cut, and the post has the rest. */
.blog-card__lead {
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 4;
  color: rgba(var(--v-theme-on-surface), 0.72);
  display: -webkit-box;
  font-size: 0.875rem;
  letter-spacing: 0.0178571429em;
  line-clamp: 4;
  line-height: 1.5;
  margin: 0;
  overflow: hidden;
  overflow-wrap: anywhere;
  text-wrap: pretty;
}

/* Two lines: when, then by whom, with „Czytaj wpis” at the end of the last. */
.blog-card__foot {
  align-items: end;
  color: rgba(var(--v-theme-on-surface), 0.6);
  column-gap: 16px;
  display: grid;
  font-size: 0.875rem;
  grid-template-areas:
    "when when"
    "authors go";
  grid-template-columns: minmax(0, 1fr) auto;
  letter-spacing: 0.0178571429em;
  line-height: 1.25rem;
  row-gap: 4px;
}

.blog-card__meta {
  display: contents;
}

.blog-card__when {
  grid-area: when;
}

.blog-card__authors {
  grid-area: authors;
  overflow-wrap: anywhere;
}

.blog-card__go {
  align-items: center;
  color: rgba(var(--v-theme-on-surface), 0.87);
  display: inline-flex;
  flex: none;
  font-weight: 500;
  gap: 4px;
  grid-area: go;
  transition: color 0.2s ease;
  white-space: nowrap;
}

.blog-card__go-icon {
  opacity: 0.6;
  transition:
    opacity 0.2s ease,
    transform 0.2s ease;
}

.blog-card:hover .blog-card__go,
.blog-card:focus-visible .blog-card__go {
  color: rgb(var(--v-theme-ink-sage));
}

.blog-card:hover .blog-card__go-icon,
.blog-card:focus-visible .blog-card__go-icon {
  opacity: 1;
  transform: translateX(3px);
}

/* Beside the text from a tablet up: across the whole card the picture would
   be taller than three cards about people. */
@media (min-width: 600px) {
  .blog-card {
    flex-direction: row;
  }

  .blog-card__figure {
    align-self: flex-start;
    flex: 0 0 42%;
    margin: 16px 0 16px 16px;
  }

  .blog-card__title {
    font-size: 1.25rem;
    line-height: 1.625rem;
  }

  /* No longer than reads well on one line. */
  .blog-card--text-only .blog-card__lead {
    max-width: 36rem;
  }
}

@media (min-width: 960px) {
  .blog-card__figure {
    align-self: center;
    flex-basis: 38%;
  }

  .blog-card__text {
    padding: 24px 16px 24px 28px;
  }

  .blog-card__title {
    font-size: 1.5rem;
    letter-spacing: -0.01em;
    line-height: 1.875rem;
  }

  .blog-card__rest {
    gap: 16px;
  }

  .blog-card__lead {
    -webkit-line-clamp: 3;
    font-size: 1rem;
    line-clamp: 3;
  }

  /* One line, and where two long names do not fit, it wraps as one. */
  .blog-card__foot {
    display: flex;
    justify-content: space-between;
  }

  .blog-card__meta {
    display: block;
    min-width: 0;
  }

  .blog-card__authors::before {
    content: "\00a0· ";
  }

  /* Without a picture the title takes its place and the rest stays where it
     is in a post that has one, so two posts in a row read as two of a kind. */
  .blog-card--text-only .blog-card__text {
    align-items: center;
    display: grid;
    gap: 0;
    grid-template-columns: calc(38% + 16px) minmax(0, 1fr);
    padding: 0;
  }

  .blog-card--text-only .blog-card__title {
    -webkit-line-clamp: 4;
    line-clamp: 4;
    margin: 24px 28px 24px 20px;
  }

  .blog-card--text-only .blog-card__rest {
    align-self: stretch;
    border-left: 1px solid rgba(var(--v-border-color), 0.16);
    justify-content: center;
    margin-block: 16px;
    padding: 8px 16px 8px 28px;
  }

  .blog-card--text-only .blog-card__lead {
    max-width: none;
  }
}

@media (prefers-reduced-motion: reduce) {
  .blog-card:hover,
  .blog-card:hover .blog-card__go-icon,
  .blog-card:focus-visible .blog-card__go-icon {
    transform: none;
  }
}
</style>
