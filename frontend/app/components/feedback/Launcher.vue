<template>
  <ClientOnly>
    <!-- The same button at every width. Phones used to get the icon alone, but
         the label's slot was still there, and VBtn draws a default slot in
         place of its icon even when the slot renders nothing - so a phone got
         a blank disc, reported as „a dot with no Zgłoś on it”. The label says
         what the button is for; the aria-label says a little more. -->
    <v-btn
      :prepend-icon="mdiMessageAlertOutline"
      color="primary"
      position="fixed"
      location="bottom end"
      class="feedback-fab"
      aria-label="Zgłoś brak osoby, błąd lub pomysł"
      @click="openOnMissingPerson"
    >
      Zgłoś
    </v-btn>

    <FeedbackDialog v-model="open" />
  </ClientOnly>
</template>

<script setup lang="ts">
import { mdiMessageAlertOutline } from "@mdi/js";
import {
  useFeedbackDialog,
  useFeedbackDialogKind,
} from "~/composables/feedbackDialog";

// Shared, so the card on /pomoc opens this dialog rather than a second one of
// its own.
const open = useFeedbackDialog();
const opensOn = useFeedbackDialogKind();
const openOnMissingPerson = () => {
  opensOn.value = "person";
  open.value = true;
};
</script>

<style scoped>
/* Clear of the footer's bottom edge and of Vuetify's default FAB inset. */
.feedback-fab {
  margin: 0 16px 16px 0;
  z-index: 1005;
}
</style>
