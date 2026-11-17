<template>
  <v-icon
    class="flex-0-0"
    size="small"
    :icon="feedbackKindConfig[item.kind].icon"
    :color="`ink-${feedbackKindTone[item.kind]}`"
    :title="feedbackKindConfig[item.kind].title"
  />
  <span
    v-if="item.adminStatus === 'in_progress'"
    class="fb-tag bg-surface-warning text-ink-warning text-caption"
  >
    W trakcie
  </span>
  <!-- A request's deadline, on the line itself: it is what decides which
       one is answered first. -->
  <span
    v-if="due"
    class="fb-tag text-caption"
    :class="
      due.pressing
        ? 'bg-surface-danger text-ink-danger font-weight-bold'
        : 'bg-surface-muted text-ink-neutral'
    "
    :title="`Odpowiedź do ${longDate(item.dueAt)}`"
    data-gdpr-due-tag
  >
    {{ due.label }}
  </span>
  <span class="fb-where text-caption text-medium-emphasis" :title="where">
    {{ where }}
  </span>
  <span class="fb-message text-body-2" :title="item.message">
    {{ item.message }}
  </span>
  <v-icon
    v-if="fixState"
    class="flex-0-0"
    size="small"
    :icon="fixStateConfig[fixState].icon"
    :color="fixStateConfig[fixState].color"
    :title="`Poprawka: ${fixStateConfig[fixState].label}`"
    :aria-label="`Poprawka: ${fixStateConfig[fixState].label}`"
    role="img"
    aria-hidden="false"
    data-fix-state-icon
  />
</template>

<script setup lang="ts">
import { computed } from "vue";
import {
  feedbackKindConfig,
  feedbackKindTone,
  fixStateConfig,
} from "~/composables/feedback";
import { longDate, shortDate } from "~~/shared/dates";
import { isSettled } from "~~/shared/feedbackQueue";
import { GDPR_DUE_SOON_DAYS, gdprDaysLeft } from "~~/shared/gdprRequest";
import type { FixState } from "~~/shared/feedbackFixes";
import type { Feedback } from "~~/shared/model";

/** What a report is, in one line - enough to tell reports apart in a list:
 * the rows of ordering mode, and the line of a report row that opens. The
 * full text is in the tooltip and in the open row.
 *
 * The kind's colour is ink rather than fill: a bare icon on white has to carry
 * it alone, and the fills the chips use are too pale for that. */
const props = defineProps<{
  item: Feedback;
  /** Where a fix the code claims for it stands, when there is one. */
  fixState?: FixState | null;
}>();

/** Where it was written. Two reports can say the same few words - a QA
 * verdict with no note arrives as "Zgłoszono problem bez opisu." - and this
 * is what tells them apart. */
const where = computed(() =>
  props.item.context.qa
    ? `QA: ${props.item.context.qa.title}`
    : props.item.context.pageTitle ||
      // A request from /rodo that names its person in words.
      props.item.request?.subject ||
      props.item.context.route,
);

/** An open request's deadline: „do 21.11”, red within a week. */
const due = computed(() => {
  const { dueAt } = props.item;
  if (!dueAt || isSettled(props.item)) return null;
  const days = gdprDaysLeft(dueAt);
  return {
    label: days < 0 ? "po terminie" : `do ${shortDate(dueAt).slice(0, 5)}`,
    pressing: days <= GDPR_DUE_SOON_DAYS,
  };
});
</script>

<style scoped>
.fb-tag {
  flex: none;
  padding: 0 6px;
  border-radius: 4px;
}

.fb-where {
  flex: 0 1 auto;
  max-width: 35%;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.fb-message {
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* The row wraps on a phone (see `OrderList`); the text takes a full line of
 * its own under everything else, two lines at most. */
@media (max-width: 599.98px) {
  .fb-where {
    max-width: none;
    flex: 1 1 0;
  }

  .fb-message {
    order: 1;
    flex-basis: 100%;
    margin: 0 0 6px 28px;
    white-space: normal;
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
  }
}
</style>
