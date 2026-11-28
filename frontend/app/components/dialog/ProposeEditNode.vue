<template>
  <!-- With the activator hidden nothing here takes up room - the dialog
       teleports to the body - so the wrapper is no box at all. Left an empty
       inline-block, it was a flex item of its own beside the home page's
       search, worth one more gap: the search stopped 16px short of its line
       on a phone and the button beside it stood 40px off rather than 24. -->
  <div
    :class="{ 'd-inline-block': !hideActivator }"
    :style="hideActivator ? 'display: contents' : undefined"
  >
    <slot
      v-if="!hideActivator"
      name="activator"
      :props="{ onClick: handleActivatorClick }"
    >
      <v-btn
        icon
        border="sm current"
        class="text-none pa-1 me-2"
        color="warning"
        rounded="lg"
        size="44"
        variant="outlined"
        @click="handleActivatorClick"
      >
        <v-icon
          :icon="isCreate ? mdiAccountPlusOutline : mdiPencilOutline"
          color="warning"
        />
        <span
          style="
            position: absolute;
            width: 1px;
            height: 1px;
            padding: 0;
            margin: -1px;
            overflow: hidden;
            clip: rect(0, 0, 0, 0);
            white-space: nowrap;
            border: 0;
          "
          >{{ title }}</span
        >
        <v-tooltip activator="parent" location="top">{{ title }}</v-tooltip>
      </v-btn>
    </slot>

    <v-dialog v-model="dialog" max-width="600">
      <v-card>
        <v-card-title>{{ title }}</v-card-title>
        <v-card-text>
          <!-- Said before the fields, as in the relation dialog: whether the
               change is live on saving or waits for a reviewer is what decides
               how carefully somebody types it. -->
          <p class="mb-4">
            {{
              isCreate
                ? "Zaproponuj nowy wpis. Wystarczy imię i nazwisko, pozostałe pola są opcjonalne. Wpis będzie musiał zostać zatwierdzony."
                : applies
                  ? "Zmiana wchodzi od razu - zatwierdzasz ją sam/a. Poprzednia wersja zostaje w historii zmian."
                  : "Zaproponuj nowe dane dla tego wpisu. Zmiany będą musiały zostać zatwierdzone."
            }}
          </p>
          <v-form ref="form" @submit.prevent="submit">
            <!-- An article's title is a sentence, and half of them are longer
                 than a one-line field is wide - so the end of it, where a
                 scraped title keeps its „| Newsweek”, sat out of sight while
                 it was being corrected. The whole of it shows here. Enter
                 adds no line, since a title is one line wherever it is drawn. -->
            <v-textarea
              v-if="type === 'article'"
              v-model="editData.name"
              label="Tytuł"
              auto-grow
              rows="1"
              max-rows="6"
              required
              class="mb-2"
              data-testid="propose-article-title"
              @keydown.enter.prevent
            />
            <v-text-field
              v-else
              v-model="editData.name"
              label="Nazwa / Imię i nazwisko"
              required
              class="mb-2"
            />
            <template v-if="type === 'person'">
              <v-select
                v-model="editData.parties"
                :items="parties"
                label="Przynależność partyjna"
                multiple
                chips
                clearable
                class="mb-2"
              />
              <v-select
                v-model="editData.connectedParties"
                :items="connectedOptions"
                label="Powiązania z partiami"
                hint="Blade na stronie: przez rodzinę, szefa albo samo poparcie"
                persistent-hint
                multiple
                chips
                clearable
                class="mb-2"
                data-testid="connected-parties"
              />
              <!-- Only where there is a choice: a single party is the main one
                   by itself (`mainPartyOf`). -->
              <v-select
                v-if="mainOptions.length > 1"
                v-model="editData.mainParty"
                :items="mainOptions"
                label="Partia główna"
                hint="Pod nią liczymy osobę na wykresach i mapie"
                persistent-hint
                clearable
                class="mb-2"
                data-testid="main-party"
              />
              <v-text-field
                v-model="editData.birthDate"
                label="Data urodzenia"
                type="date"
                class="mb-2"
              />
              <v-text-field
                v-model="editData.education"
                label="Wykształcenie"
                hint="Tak, jak się je opisuje: np. magister inżynierii środowiska, duchowny prawosławny"
                persistent-hint
                class="mb-2"
              />
              <v-text-field
                v-model="editData.wikipedia"
                label="Link do Wikipedii"
                hint="Pełny link do artykułu"
                persistent-hint
                class="mb-2"
              />
              <v-text-field
                v-model="editData.rejestrIo"
                label="Link do Rejestr.io"
                hint="Pełny link do profilu"
                persistent-hint
                class="mb-2"
              />
              <v-text-field
                v-model="editData.ktomaco"
                label="Link do Kto ma co"
                hint="Pełny link do profilu w ktomaco.pl"
                persistent-hint
                class="mb-2"
              />
            </template>
            <template v-if="type === 'place'">
              <!-- What readers call the company where its register name says
                   something longer: the search box finds it by these too. -->
              <v-combobox
                v-model="editData.aliases"
                v-model:search="aliasDraft"
                label="Inne nazwy"
                hint="Skróty i nazwy potoczne, np. PGE GiEK. Oddziel je przecinkami."
                persistent-hint
                multiple
                chips
                closable-chips
                :delimiters="[',']"
                :rules="[aliasesRule]"
                class="mb-2 propose-aliases"
                data-testid="propose-aliases"
              />
              <v-text-field
                v-model="editData.krsNumber"
                label="Numer KRS"
                hint="Numer w Krajowym Rejestrze Sądowym, jeśli podmiot jest w nim wpisany"
                persistent-hint
                :rules="[identifierRule(isValidKrs, 'KRS')]"
                class="mb-2"
              />
              <v-text-field
                v-model="editData.regonNumber"
                label="Numer REGON"
                hint="9 lub 14 cyfr. Mają go też ministerstwa, urzędy i fundusze, których nie ma w KRS"
                persistent-hint
                :rules="[identifierRule(isValidRegon, 'REGON')]"
                class="mb-2"
              />
              <v-text-field
                v-model="editData.nipNumber"
                label="Numer NIP"
                hint="10 cyfr"
                persistent-hint
                :rules="[identifierRule(isValidNip, 'NIP')]"
                class="mb-2"
              />
              <v-text-field
                v-model="editData.wikipedia"
                label="Link do Wikipedii"
                hint="Pełny link do artykułu o tej instytucji"
                persistent-hint
                :rules="[urlRule]"
                class="mb-2"
              />
              <v-select
                v-model="editData.isPublic"
                :items="ownershipOptions"
                label="Właściciel"
                hint="KRS nie ujawnia akcjonariuszy spółek akcyjnych, a ministerstwa i urzędy nie mają w nim wpisu - dlatego pytamy."
                persistent-hint
                class="mb-2"
              />
              <v-select
                v-model="editData.paidSeats"
                :items="paidSeatsOptions"
                label="Wynagrodzenie za funkcje"
                hint="W zarządzie i komisji rewizyjnej. Diety i ryczałt to też wynagrodzenie."
                persistent-hint
                class="mb-2"
                data-testid="paid-seats"
              />
              <v-textarea
                v-if="editData.paidSeats !== null"
                v-model="editData.paidSeatsReason"
                label="Skąd to wiadomo"
                hint="Paragraf statutu i link do niego"
                persistent-hint
                :rules="[paidSeatsReasonRule]"
                auto-grow
                rows="2"
                class="mb-2"
                data-testid="paid-seats-reason"
              />
              <v-select
                v-model="editData.categories"
                :items="categoryOptions"
                label="Branże"
                hint="Branże wyliczone z kodów PKD spółki albo grup kapitałowych, do których należy."
                persistent-hint
                multiple
                chips
                clearable
                class="mb-2"
              />
            </template>
            <template v-if="type === 'topic'">
              <v-textarea
                v-model="editData.description"
                label="Opis tematu (opcjonalnie)"
                hint="Jedno, dwa zdania o co chodzi w tej sprawie - pokazujemy je na stronie tematu"
                persistent-hint
                auto-grow
                rows="2"
                class="mb-2"
              />
            </template>
            <template v-if="type === 'article'">
              <v-text-field
                v-model="editData.sourceURL"
                label="Adres źródła"
                hint="Pełny link do artykułu, np. https://wiadomosci.wp.pl/..."
                persistent-hint
                :rules="[urlRule]"
                class="mb-2"
              />
              <v-text-field
                v-model="editData.shortName"
                label="Skrócona nazwa (opcjonalnie)"
                hint="np. WP, Onet - używana tam, gdzie tytuł się nie mieści"
                persistent-hint
                class="mb-2"
              />
            </template>
            <v-textarea
              v-model="editData.content"
              label="Treść (opcjonalnie)"
              auto-grow
              rows="5"
            />
          </v-form>
          <v-alert v-if="error" type="error" class="mt-2">
            {{ error }}
            <NuxtLink
              v-if="errorPage"
              :to="errorPage"
              class="d-block mt-2 text-white"
              @click="dialog = false"
              >Otwórz tę stronę</NuxtLink
            >
          </v-alert>
        </v-card-text>
        <v-card-actions>
          <v-spacer />
          <v-btn variant="text" @click="dialog = false">Anuluj</v-btn>
          <v-btn color="primary" :loading="loading" @click="submit">
            {{ applies ? "Zapisz zmianę" : "Zaproponuj" }}
          </v-btn>
        </v-card-actions>
      </v-card></v-dialog
    >

    <DialogLogin
      v-model="loginDialog"
      hide-activator
      @success="onLoginSuccess"
    />
  </div>
</template>

<script setup lang="ts">
import { ref, reactive, computed, watch } from "vue";
import { mdiAccountPlusOutline, mdiPencilOutline } from "@mdi/js";
import { authRequest } from "@/composables/auth";
import { generateEntityUrl } from "~~/shared/slugs";
import { parties } from "~~/shared/misc";
import { asArray, publicSectorKnown, type NodeType } from "~~/shared/model";
import {
  partyFieldsFor,
  partyTags,
  statedPartyFields,
} from "~~/shared/partyTags";
import { companyCategories, isSector } from "~~/shared/companyCategories";
import { isValidKrs, isValidNip, isValidRegon } from "~~/shared/identifiers";
import {
  ALIAS_TOO_LONG,
  MAX_ALIAS_LENGTH,
  MAX_ALIASES,
  TOO_MANY_ALIASES,
} from "~~/shared/api";
import { searchAliases } from "~~/shared/search";
import type { RevisionCreated } from "~~/server/api/revisions/create.post";

const props = defineProps<{
  /** Omitted when proposing a brand new node instead of an edit. */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  entity?: Record<string, any>;
  /** Type of the node to create, only used when there is no `entity`. */
  createType?: NodeType;
  /** Prefills the name when creating, e.g. with the search query it started from. */
  initialName?: string;
  /** Hides the built in activator, for callers that open the dialog via `open()`. */
  hideActivator?: boolean;
  skipRedirect?: boolean;
  /** The person's parties that only a backing PKW recorded ties them to, where
   * the host knows: pale on the page, so the form lists them with the ties. */
  onlyBacked?: string[];
  /** Whether this reader's edit goes live on saving instead of waiting for a
   * reviewer - an admin's, on a page that offers it. `/api/revisions/create`
   * decides either way, honouring `apply` for an admin only, so this is what
   * the dialog promises rather than what it grants. A host that sets it
   * refetches on `submitted`: an applied edit changes the page, and there is
   * no proposal to redirect to. */
  canApply?: boolean;
}>();

const emit = defineEmits<{
  (e: "success"): void;
  /** `duplicate` when the endpoint recognised this as a restatement of a
   * proposal already waiting, and handed back that one instead of filing a
   * second copy. `applied` when it went live instead of to review. */
  (e: "submitted", id: string, duplicate?: boolean, applied?: boolean): void;
  (e: "created", id: string): void;
}>();

const isCreate = computed(() => !props.entity);
const type = computed<NodeType>(
  () => props.entity?.type ?? props.createType ?? "person",
);
/** An edit that is live on saving. Never a new entry: that is reviewed by
 * being published, whoever proposes it. */
const applies = computed(() => !isCreate.value && props.canApply === true);

const createTitles: Record<string, string> = {
  person: "Zaproponuj dodanie osoby",
  place: "Zaproponuj dodanie instytucji",
  article: "Zaproponuj dodanie źródła",
  topic: "Zaproponuj nowy temat",
};

const title = computed(() => {
  if (isCreate.value) {
    return createTitles[type.value] ?? "Zaproponuj dodanie wpisu";
  }
  // Not „Zaproponuj”: nothing is being put to anybody.
  if (applies.value) return "Edytuj wpis";
  return "Zaproponuj zmianę";
});

const dialog = ref(false);
const loginDialog = ref(false);
const loading = ref(false);
const error = ref<string | null>(null);
/** The address of the page an error is about, when the server names one: the
 * company that already has the KRS number typed here. */
const errorPage = ref<string | null>(null);
const user = useCurrentUser();
const router = useRouter();
const route = useRoute();

const handleActivatorClick = () => {
  if (user.value) {
    dialog.value = true;
  } else {
    loginDialog.value = true;
  }
};

const onLoginSuccess = () => {
  dialog.value = true;
};

// Lets a parent open the dialog without rendering an activator of its own,
// while keeping the "log in first" gating in one place.
defineExpose({ open: handleActivatorClick });

/** `null` is "we still don't know", which is the honest answer for most places
 * and the one the scrapers cannot distinguish from "privately owned". */
const ownershipOptions = [
  { title: "Nie wiem", value: null },
  { title: "Skarb państwa lub samorząd", value: true },
  { title: "Podmiot prywatny", value: false },
];

/** `null` is nobody having said, which leaves the site's rule by the legal
 * form: a hospital's rada społeczna unpaid, every other seat paid. */
const paidSeatsOptions = [
  { title: "Nie wiem", value: null },
  { title: "Płatne", value: true },
  { title: "Bez wynagrodzenia", value: false },
];

/** A changed answer needs a new reason: the server's rule, said before the
 * request is made. */
function paidSeatsReasonRule(value: string): true | string {
  const stored = props.entity ?? {};
  const changed =
    editData.paidSeats !== null && editData.paidSeats !== stored.paidSeats;
  if (!changed) return true;
  const reason = value.trim();
  return (
    (reason !== "" && reason !== (stored.paidSeatsReason ?? "")) ||
    "Podaj, skąd to wiadomo"
  );
}

/** The sectors the filter on /eksploruj offers, which is the whole of what may
 * be proposed: a value off this list would file the company under a category
 * nothing can ever filter on. Its owner, „Skarb Państwa”, and its status, „W
 * likwidacji” or „W upadłości”, are left out: they follow Prokuratoria's list
 * and the register rather than anybody's edit, and `/api/revisions/create`
 * keeps whatever the entry carries (`withRegisterFactsFrom`). */
const categoryOptions = companyCategories
  .filter((category) => isSector(category.value))
  .map((category) => ({ title: category.title, value: category.value }));

const editData = reactive({
  name: "",
  content: "",
  aliases: [] as string[],
  parties: [] as string[],
  mainParty: "",
  connectedParties: [] as string[],
  birthDate: "",
  education: "",
  wikipedia: "",
  rejestrIo: "",
  krsNumber: "",
  regonNumber: "",
  nipNumber: "",
  isPublic: null as boolean | null,
  paidSeats: null as boolean | null,
  paidSeatsReason: "",
  categories: [] as string[],
  ktomaco: "",
  sourceURL: "",
  shortName: "",
  description: "",
});

/** A party held directly is not also a connected one. */
const connectedOptions = computed(() =>
  parties.filter((party) => !editData.parties.includes(party)),
);

/** The main party is one of the person's: direct or connected. */
const mainOptions = computed(() => [
  ...new Set([...editData.parties, ...editData.connectedParties]),
]);

watch(
  () => editData.parties,
  (held) => {
    editData.connectedParties = editData.connectedParties.filter(
      (party) => !held.includes(party),
    );
  },
);
watch(mainOptions, (options) => {
  if (editData.mainParty && !options.includes(editData.mainParty)) {
    editData.mainParty = "";
  }
});

/** An article is identified by its address, so a typo there creates a second
 * copy of a source rather than pointing at the one already stored. */
const urlRule = (value: string) =>
  !value || URL.canParse(value) || "Podaj pełny adres, razem z https://";

/** A company's other name being typed, not yet a chip. */
const aliasDraft = ref("");

/** The limits `companyEditSchema` holds the list to, said before the request. */
const aliasesRule = (value: string[]) => {
  if (value.length > MAX_ALIASES) return TOO_MANY_ALIASES;
  if (value.some((alias) => alias.trim().length > MAX_ALIAS_LENGTH)) {
    return ALIAS_TOO_LONG;
  }
  return true;
};

/** Says so before the request rather than after it, since the server rejects
 * a wrong number anyway. */
const identifierRule =
  (isValid: (value: string) => boolean, register: string) => (value: string) =>
    !value || isValid(value) || `Numer ${register} jest niepoprawny`;

/** Identifiers are sent as typed, so clearing a wrong number really clears it -
 * but only once there is something to say, or an institution outside a register
 * would gain a blank field it never had. */
const identifierFields = ["krsNumber", "regonNumber", "nipNumber"] as const;

/** Fields that are one answer: the two party lists settle all the party fields
 * between them, and whether a seat is paid comes with its reason. */
const oneAnswer = [
  ["parties", "connectedParties", "confirmedParties", "mainParty"],
  ["paidSeats", "paidSeatsReason"],
];

const formState = () =>
  Object.fromEntries(
    Object.entries(editData).map(([field, value]) => [
      field,
      JSON.stringify(value),
    ]),
  );

/** The form as it opened. That need not be the stored page: a signed in reader
 * is given its newest revision, approved or not. */
let prefilled = formState();

watch(dialog, (val) => {
  if (!val) return;
  error.value = null;
  errorPage.value = null;
  // Prefill from the edited entity, or from `initialName` when proposing a new one
  const entity = props.entity ?? {};
  editData.name = entity.name || props.initialName || "";
  editData.content = entity.content || "";
  editData.aliases = searchAliases(entity);
  aliasDraft.value = "";
  // The two lists are the page's full and pale tags.
  const tags = partyTags(entity, props.onlyBacked);
  editData.parties = tags.filter((tag) => !tag.tie).map((tag) => tag.party);
  editData.connectedParties = tags
    .filter((tag) => tag.tie)
    .map((tag) => tag.party);
  editData.mainParty =
    typeof entity.mainParty === "string" ? entity.mainParty : "";
  editData.birthDate = entity.birthDate || "";
  editData.education = entity.education || "";
  editData.wikipedia = entity.wikipedia || "";
  editData.rejestrIo = entity.rejestrIo || "";
  editData.krsNumber = entity.krsNumber || "";
  editData.regonNumber = entity.regonNumber || "";
  editData.nipNumber = entity.nipNumber || "";
  // A scraped `false` prefills as "nie wiem": it means KRS had nothing to say,
  // so offering it back as an answer would launder a gap into a fact.
  editData.isPublic = publicSectorKnown(entity) ? !!entity.isPublic : null;
  editData.paidSeats =
    typeof entity.paidSeats === "boolean" ? entity.paidSeats : null;
  editData.paidSeatsReason = entity.paidSeatsReason || "";
  // Read through `asArray` because a node written before 2026-07-28 stores its
  // arrays as `{"0": "koleje"}` maps. A stored value the site no longer offers
  // is dropped rather than shown, since the select cannot render an option it
  // has no entry for - and submitting the form would then silently delete it
  // either way, so dropping it visibly is the honest version. The owner is
  // left out with it, and that one is not deleted: the server keeps it.
  editData.categories = asArray<string>(entity.categories).filter(isSector);
  editData.ktomaco = entity.ktomaco || "";
  editData.sourceURL = entity.sourceURL || "";
  editData.shortName = entity.shortName || "";
  editData.description = entity.description || "";
  prefilled = formState();
});

/** A changed answer starts with an empty reason rather than the old one, which
 * argued the other way; going back to the stored answer brings its reason
 * back. */
watch(
  () => editData.paidSeats,
  (answer) => {
    const stored = props.entity ?? {};
    const storedReason = stored.paidSeatsReason ?? "";
    if (answer !== stored.paidSeats) {
      if (editData.paidSeatsReason === storedReason) {
        editData.paidSeatsReason = "";
      }
    } else if (!editData.paidSeatsReason) {
      editData.paidSeatsReason = storedReason;
    }
  },
);

async function submit() {
  if (!editData.name.trim()) {
    error.value =
      type.value === "article" ? "Tytuł jest wymagany" : "Nazwa jest wymagana";
    return;
  }
  const paidSeatsCheck = paidSeatsReasonRule(editData.paidSeatsReason);
  if (type.value === "place" && paidSeatsCheck !== true) {
    error.value = paidSeatsCheck;
    return;
  }

  loading.value = true;
  error.value = null;
  errorPage.value = null;

  try {
    let body: Record<string, unknown> = {
      name: editData.name,
      content: editData.content,
    };

    if (isCreate.value) {
      body.type = type.value;
    } else {
      body.node_id = props.entity!.id;
    }

    if (type.value === "person") {
      const fields = partyFieldsFor(
        props.entity,
        { full: editData.parties, pale: editData.connectedParties },
        props.onlyBacked,
      );
      // "" clears a stored main party.
      Object.assign(
        body,
        statedPartyFields(props.entity, {
          ...fields,
          mainParty: editData.mainParty,
        }),
      );
      body.birthDate = editData.birthDate;
      body.education = editData.education;
      body.wikipedia = editData.wikipedia;
      body.rejestrIo = editData.rejestrIo;
      body.ktomaco = editData.ktomaco;
    }

    if (type.value === "place") {
      // A name still being typed is one the contributor meant to add. Put on
      // the list rather than only sent, as an applied edit sends the fields
      // that changed.
      const draft = aliasDraft.value.trim();
      if (draft) {
        editData.aliases = [...editData.aliases, draft];
        aliasDraft.value = "";
      }
      // On the identifiers' terms below: a company with no other names gains
      // no empty list.
      if (
        editData.aliases.length > 0 ||
        asArray(props.entity?.aliases).length > 0
      ) {
        body.aliases = [...editData.aliases];
      }
      for (const field of identifierFields) {
        if (editData[field] || props.entity?.[field]) {
          body[field] = editData[field];
        }
      }
      // Sent on the identifiers' terms: once there is something to say, so a
      // wrong link can be cleared but a company with none gains no blank field.
      if (editData.wikipedia || props.entity?.wikipedia) {
        body.wikipedia = editData.wikipedia;
      }
      // Left out when unanswered, so that "nie wiem" does not get recorded as
      // somebody having decided the place is private.
      if (editData.isPublic !== null) {
        body.isPublic = editData.isPublic;
      }
      // On the same terms, and with its reason: `/api/revisions/create` turns
      // down a changed answer that does not say where it comes from.
      if (editData.paidSeats !== null) {
        body.paidSeats = editData.paidSeats;
        body.paidSeatsReason = editData.paidSeatsReason;
      }
      // Always sent, unlike the ownership answer: an empty selection is a real
      // claim - "this company is in none of these sectors" - and it is the only
      // way to take a category off a company the pipelines got wrong. Stating
      // it is what marks the field `categoriesSource: "manual"`, so a
      // deliberately empty set stays empty through the next upload.
      body.categories = [...editData.categories];
    }

    if (type.value === "article") {
      body.sourceURL = editData.sourceURL;
      if (editData.shortName) body.shortName = editData.shortName;
    }

    if (type.value === "topic") {
      body.description = editData.description;
    }

    if (applies.value) {
      // Only what the admin changed, since nobody compares the rest with the
      // page before it goes live. The server keeps what it is not sent.
      const state = formState();
      const changed = (field: string) => state[field] !== prefilled[field];
      const sent = Object.entries(body).filter(([field]) => {
        const answer = oneAnswer.find((fields) => fields.includes(field));
        if (answer) return answer.some(changed);
        return !(field in state) || changed(field);
      });
      body = { ...Object.fromEntries(sent), apply: true };
    }

    const response = await authRequest<RevisionCreated>(
      "/api/revisions/create",
      {
        method: "POST",
        body,
      },
    );
    dialog.value = false;
    emit("success");

    if (response.id) {
      emit(
        "submitted",
        response.id,
        response.duplicate === true,
        response.applied === true,
      );
      if (isCreate.value && response.node_id) {
        emit("created", response.node_id);
      }

      // When skipRedirect is set, the parent handles showing the revision
      // (e.g., the tabela side panel shows the link inline). An applied edit
      // has nothing to preview either: `?revisionId=` renders a page as a
      // proposal would leave it, and this one already does.
      if (!props.skipRedirect && response.applied !== true) {
        // A newly created node lives under its own url, an edit stays in place
        const path =
          isCreate.value && response.node_id
            ? generateEntityUrl(type.value, response.node_id, editData.name)
            : route.path;
        router.push({
          path,
          query: isCreate.value
            ? { revisionId: response.id }
            : { ...route.query, revisionId: response.id },
        });
      }
    }
  } catch (e: unknown) {
    // `data.message` first: h3 puts the server's sentence there, and a
    // FetchError's own `message` wraps it in the method and the url - so a
    // reader who proposed a change that changes nothing was being told
    // `[POST] "/api/revisions/create": 400 ...` rather than why.
    const answer = (
      e as { data?: { message?: string; data?: { url?: string } } } | null
    )?.data;
    error.value =
      answer?.message || (e instanceof Error ? e.message : "Wystąpił błąd");
    errorPage.value = answer?.data?.url ?? null;
  } finally {
    loading.value = false;
  }
}
</script>

<style scoped>
/* A name longer than the field ends in an ellipsis on its chip rather than
   being cut mid-letter, and the button that removes it stays in view. */
.propose-aliases :deep(.v-chip__content) {
  display: block;
  overflow: hidden;
  text-overflow: ellipsis;
}
</style>
