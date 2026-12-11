<template>
  <div class="rodo">
    <h1 class="text-h5 text-sm-h4 font-weight-bold mb-2 rodo__title">
      Informacja dla osób, których dane dotyczą
    </h1>
    <p class="text-body-1 text-medium-emphasis rodo__measure mb-8">
      Opisujemy osoby na stanowiskach w spółkach i instytucjach publicznych. Tu
      piszemy, skąd mamy ich dane i jak je poprawić.
    </p>

    <div class="rodo__grid">
      <!-- Apart from the rest and first, as art. 21 ust. 4 RODO asks of the
           right to object. -->
      <section class="rodo__objection" data-rodo-objection>
        <h2 class="text-subtitle-1 font-weight-bold mb-1">
          Prawo do sprzeciwu
        </h2>
        <p class="text-body-1 mb-0">
          Możesz w każdej chwili sprzeciwić się publikacji swoich danych z
          powodu swojej szczególnej sytuacji. Wtedy je zdejmiemy, chyba że
          wykażemy ważniejsze, prawnie uzasadnione podstawy (art. 21 RODO).
        </p>
      </section>

      <div class="rodo__form">
        <RodoRequestForm :person="person" />
      </div>

      <dl class="rodo__ledger" data-rodo-ledger>
        <div class="rodo__row">
          <dt>Administrator</dt>
          <dd>
            Osoba fizyczna prowadząca serwis koryta.pl,
            <a href="mailto:kontakt@koryta.pl">kontakt@koryta.pl</a>.
          </dd>
        </div>
        <div class="rodo__row">
          <dt>Skąd mamy dane</dt>
          <dd>
            Ze źródeł publicznych: Krajowego Rejestru Sądowego (także przez
            rejestr.io), Państwowej Komisji Wyborczej, Biuletynów Informacji
            Publicznej, w tym oświadczeń majątkowych, artykułów prasowych i
            Wikipedii. Część informacji dodają czytelnicy.
          </dd>
        </div>
        <div class="rodo__row">
          <dt>Jakie dane</dt>
          <dd>
            Imię i nazwisko, data urodzenia, stanowiska w spółkach i
            instytucjach, starty w wyborach, przynależność partyjna i powiązania
            z innymi osobami opisane w mediach.
          </dd>
        </div>
        <div class="rodo__row">
          <dt>Po co</dt>
          <dd>
            Żeby było jawne, kto zajmuje stanowiska w spółkach i instytucjach
            publicznych i jakie ma powiązania polityczne.
          </dd>
        </div>
        <div class="rodo__row">
          <dt>Podstawa</dt>
          <dd>
            Prawnie uzasadniony interes, czyli jawność życia publicznego (art. 6
            ust. 1 lit. f RODO). Przynależność partyjną bierzemy z danych, które
            osoba sama upubliczniła, np. z list wyborczych PKW (art. 9 ust. 2
            lit. e RODO).
          </dd>
        </div>
        <div class="rodo__row">
          <dt>Kto je widzi</dt>
          <dd>
            Opublikowane strony widzi każdy, a szkice zalogowani użytkownicy.
            Dane przechowują dla nas dostawcy hostingu.
          </dd>
        </div>
        <div class="rodo__row">
          <dt>Jak długo</dt>
          <dd>Dopóki służą temu celowi, także dane o dawnych stanowiskach.</dd>
        </div>
        <div class="rodo__row">
          <dt>Pomyłki</dt>
          <dd>
            Część danych łączymy i publikujemy automatycznie, więc przy osobach
            o tym samym imieniu i nazwisku zdarzają się pomyłki. Poprawiamy je
            na wniosek.
          </dd>
        </div>
        <div class="rodo__row">
          <dt>Twoje prawa</dt>
          <!-- The complaint stays, shortened (decision on 2026-12-09): art. 14
               ust. 2 lit. e RODO asks this notice to name it. -->
          <dd>
            Możesz żądać kopii swoich danych, ich poprawienia, usunięcia albo
            ograniczenia przetwarzania i złożyć skargę do
            <a href="https://uodo.gov.pl" target="_blank" rel="noopener"
              >Prezesa UODO</a
            >.
          </dd>
        </div>
      </dl>
    </div>

    <p class="text-caption text-medium-emphasis mt-8 mb-0">
      Stan na {{ longDate(NOTICE_DATE) }}.
    </p>
  </div>
</template>

<script setup lang="ts">
import { longDate } from "~~/shared/dates";
import { generateNodeUrl } from "~~/shared/slugs";
import type { Node } from "~~/shared/model";

/** What art. 14 RODO says the people the site describes are owed, and the
 * form for what they may ask (`RodoRequestForm`). A person's page, and the
 * „Zgłoś” dialog opened on it, link here with `?osoba=<id>`, which names the
 * page in the form. NOTICE_DATE changes with the text. */
definePageMeta({
  layout: "gray",
  fullWidth: true,
});

const NOTICE_DATE = "2026-12-09";

useSeoMeta({
  title: "Informacja dla osób, których dane dotyczą",
  description:
    "Skąd mamy dane osób, które opisujemy, na jakiej podstawie je publikujemy i jak złożyć wniosek o poprawkę, usunięcie albo sprzeciw.",
});

const route = useRoute();

/** A node id, as far as the shape goes: what the link put there, or nothing. */
const personId = computed(() => {
  const value = route.query.osoba;
  return typeof value === "string" && /^[\w-]{1,64}$/.test(value)
    ? value
    : undefined;
});

// The page as anybody may read it. A draft or a mistyped id answers 404,
// and the form then asks who the request is about instead.
const { data: personData } = await useFetch<{ node: Node }>(
  () => `/api/nodes/${personId.value}`,
  { immediate: Boolean(personId.value), default: () => undefined },
);

/** The id the page answered with: a merged page answers for its survivor. */
const person = computed(() => {
  const node = personData.value?.node;
  if (!node || node.type !== "person" || !personId.value) return undefined;
  const id = node.id ?? personId.value;
  const url = generateNodeUrl({ ...node, id });
  return url ? { id, name: node.name, url } : undefined;
});
</script>

<style scoped>
.rodo__title {
  text-wrap: balance;
}

/* The site's link ink, not the browser's blue. */
.rodo a {
  color: rgb(var(--v-theme-ink-info));
}

.rodo__measure {
  max-width: 64ch;
}

/* One column on a phone, in the order a person reaches for them: the right
   to object, the form, the rest. Two on a computer: what we do on the left,
   the form beside it for as long as it is read. */
.rodo__grid {
  display: grid;
  gap: 32px;
  grid-template-areas:
    "objection"
    "form"
    "ledger";
}

.rodo__objection {
  border-left: 3px solid rgb(var(--v-theme-ink-strong));
  grid-area: objection;
  max-width: 64ch;
  padding: 2px 0 2px 16px;
}

.rodo__form {
  grid-area: form;
}

.rodo__ledger {
  grid-area: ledger;
  margin: 0;
}

@media (min-width: 960px) {
  .rodo__grid {
    align-items: start;
    column-gap: 48px;
    grid-template-areas:
      "objection form"
      "ledger form";
    grid-template-columns: minmax(0, 1fr) 400px;
  }

  .rodo__form {
    position: sticky;
    top: 88px;
  }
}

/* A register's rubrics: the label in a narrow column, the entry beside it,
   a hairline between them. */
.rodo__row {
  border-top: 1px solid rgba(var(--v-border-color), 0.12);
  display: grid;
  gap: 4px 24px;
  padding: 14px 0;
}

.rodo__row:last-child {
  border-bottom: 1px solid rgba(var(--v-border-color), 0.12);
}

.rodo__row dt {
  color: rgb(var(--v-theme-ink-neutral));
  font-size: 0.875rem;
  font-weight: 500;
}

.rodo__row dd {
  font-size: 1rem;
  line-height: 1.55;
  margin: 0;
  text-wrap: pretty;
}

@media (min-width: 600px) {
  .rodo__row {
    grid-template-columns: 150px minmax(0, 1fr);
  }
}
</style>
