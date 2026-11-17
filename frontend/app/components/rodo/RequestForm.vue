<template>
  <v-sheet border rounded="lg" class="rodo-form pa-5 pa-sm-6">
    <div v-if="sent" class="py-4" data-rodo-sent>
      <v-icon :icon="mdiCheckCircleOutline" color="ink-success" size="32" />
      <h2 class="text-h6 font-weight-bold mt-3 mb-2">Wniosek przyjęty</h2>
      <p class="text-body-1 mb-2">
        Odpowiemy na adres <strong>{{ sentTo }}</strong>
        <template v-if="sent.dueAt"> do {{ longDate(sent.dueAt) }}</template
        >.
      </p>
      <p v-if="sent.id" class="text-body-2 text-medium-emphasis mb-0">
        Numer wniosku: <span class="rodo-form__number">{{ sent.id }}</span>
      </p>
    </div>

    <v-form v-else @submit.prevent="submit">
      <h2 class="text-h6 font-weight-bold mb-4">Złóż wniosek</h2>

      <div v-if="person" class="mb-4" data-rodo-person>
        <div class="rodo-form__label mb-1">Dotyczy</div>
        <v-chip
          :to="person.url"
          label
          :prepend-icon="mdiAccountOutline"
          class="rodo-form__person"
        >
          {{ person.name }}
        </v-chip>
      </div>
      <v-text-field
        v-else
        v-model="subject"
        label="Kogo dotyczy wniosek"
        hint="Imię i nazwisko albo link do strony"
        persistent-hint
        variant="outlined"
        class="mb-4"
        data-rodo-subject
      />

      <div class="rodo-form__label mb-1">Czego żądasz</div>
      <v-chip-group
        v-model="type"
        selected-class="rodo-form__type--on"
        column
        class="mb-2"
        data-rodo-types
      >
        <v-chip
          v-for="value in GDPR_REQUEST_TYPES"
          :key="value"
          :value="value"
          variant="outlined"
          filter
        >
          {{ gdprRequestLabels[value] }}
        </v-chip>
      </v-chip-group>

      <v-textarea
        v-model="message"
        :label="type ? messageLabels[type] : 'Treść wniosku'"
        variant="outlined"
        rows="4"
        auto-grow
        counter="4000"
        maxlength="4000"
        class="mb-2"
        data-rodo-message
      />

      <v-text-field
        v-model="contact"
        label="E-mail do odpowiedzi"
        type="email"
        autocomplete="email"
        variant="outlined"
        :rules="[emailRule]"
        validate-on="blur"
        class="mb-2"
        data-rodo-contact
      />

      <!-- Honeypot: hidden from people, irresistible to form-filling bots.
           Not `display: none`, which the better bots skip. -->
      <label class="rodo-form__honeypot" aria-hidden="true">
        Nie wypełniaj tego pola
        <input v-model="website" type="text" tabindex="-1" autocomplete="off" />
      </label>

      <v-alert
        v-if="error"
        type="error"
        variant="tonal"
        density="compact"
        class="mb-4"
      >
        {{ error }}
      </v-alert>

      <v-btn
        type="submit"
        color="primary"
        variant="flat"
        size="large"
        block
        :loading="sending"
        :disabled="!ready"
        data-rodo-submit
      >
        Wyślij wniosek
      </v-btn>

      <p class="rodo-form__fine text-caption text-medium-emphasis mt-4 mb-0">
        Odpowiemy w ciągu miesiąca. Adresu i treści użyjemy tylko do tej sprawy
        i zachowamy je, by wykazać, jak ją załatwiliśmy (art. 6 ust. 1 lit. c
        RODO). Możesz też napisać na
        <a href="mailto:kontakt@koryta.pl">kontakt@koryta.pl</a>.
      </p>
    </v-form>
  </v-sheet>
</template>

<script setup lang="ts">
import { mdiAccountOutline, mdiCheckCircleOutline } from "@mdi/js";
import { submitFeedback, type FeedbackCreated } from "~/composables/feedback";
import { useAuthState } from "~/composables/auth";
import { longDate } from "~~/shared/dates";
import { GDPR_REQUEST_TYPES } from "~~/shared/gdprRequest";
import { gdprRequestLabels } from "~~/shared/model";
import type { GdprRequestType } from "~~/shared/model";

/** A request from a person the site describes: what they ask for, about
 * whom, and where the answer goes. It is stored with the rest of the
 * feedback as kind `gdpr`, which only the owner reads, with a deadline the
 * server sets (shared/gdprRequest.ts). */
const props = defineProps<{
  /** The page the request is about, when the person came from it. */
  person?: { id: string; name: string; url: string };
}>();

const messageLabels: Record<GdprRequestType, string> = {
  correction: "Co jest błędne i jak powinno brzmieć?",
  objection: "Co w Twojej sytuacji przemawia przeciw publikacji?",
  erasure: "Które dane usunąć i dlaczego?",
  access: "Uwagi (nieobowiązkowe)",
};

const { user } = useAuthState();

const type = ref<GdprRequestType | undefined>();
const subject = ref("");
const message = ref("");
const contact = ref(user.value?.email ?? "");
const website = ref("");
const sending = ref(false);
const error = ref("");
const sent = ref<FeedbackCreated | null>(null);
const sentTo = ref("");

// The account is known only once Firebase has restored it, after the page
// rendered; an address typed in the meantime stays.
watch(user, (account) => {
  if (!contact.value && account?.email) contact.value = account.email;
});

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const emailRule = (value: string) =>
  EMAIL.test(value.trim()) || "Podaj adres, na który odpowiemy.";

const ready = computed(
  () =>
    Boolean(type.value) &&
    EMAIL.test(contact.value.trim()) &&
    (Boolean(props.person) || subject.value.trim().length > 0) &&
    (type.value === "access" || message.value.trim().length > 0),
);

async function submit() {
  if (!ready.value || !type.value) return;
  sending.value = true;
  error.value = "";
  const to = contact.value.trim();
  try {
    // Sent without the account, whoever is signed in: the request carries
    // its own address, and nothing else is needed to answer it. The route
    // is the page the request is about, so the panel and Slack link to it.
    sent.value = await submitFeedback(
      {
        kind: "gdpr",
        message: message.value,
        contact: to,
        website: website.value || undefined,
        request: {
          type: type.value,
          ...(props.person ? {} : { subject: subject.value.trim() }),
        },
        context: props.person
          ? {
              route: props.person.url,
              nodeId: props.person.id,
              pageTitle: props.person.name,
            }
          : { route: "/rodo" },
      },
      { attribute: false },
    );
    sentTo.value = to;
  } catch (failure) {
    console.error("Failed to send a data request", failure);
    error.value =
      "Nie udało się wysłać. Spróbuj jeszcze raz albo napisz na kontakt@koryta.pl.";
  } finally {
    sending.value = false;
  }
}
</script>

<style scoped>
/* The small label over a group, in the szyna's fact style: 12px, sentence
   case, the neutral ink. */
.rodo-form__label {
  color: rgb(var(--v-theme-ink-neutral));
  font-size: 0.75rem;
  font-weight: 500;
}

/* A long double-barrelled name wraps rather than running out of the column
   on a phone. */
.rodo-form__person {
  height: auto;
  min-height: 32px;
  padding-block: 4px;
}

.rodo-form__person :deep(.v-chip__content) {
  white-space: normal;
}

.rodo-form__type--on {
  border-color: rgb(var(--v-theme-ink-sage));
  color: rgb(var(--v-theme-ink-sage));
}

/* The site's link ink for the address in the small print. Not every `a` in
   the form: the „Dotyczy” chip is a link too, and keeps the chip's colours. */
.rodo-form__fine a {
  color: rgb(var(--v-theme-ink-info));
}

.rodo-form__number {
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  overflow-wrap: anywhere;
}

/* Off-screen rather than hidden: bots that skip display:none still fill it. */
.rodo-form__honeypot {
  position: absolute;
  left: -9999px;
  width: 1px;
  height: 1px;
  overflow: hidden;
}
</style>
