import type { QaItem } from "../../qa";

export default {
  id: "nowa-osoba-w-mapie-strony-po-godzinie",
  title: "Nowa osoba jest w mapie strony najpóźniej po godzinie",
  description:
    "Google czyta /sitemap-osoby.xml mniej więcej raz dziennie i dostawał listę sprzed kilku godzin, więc na nowe osoby trafiał dzień później.",
  steps: [
    "Opublikuj osobę i po godzinie otwórz /sitemap-osoby.xml: jest tam jej adres.",
  ],
  area: "admin",
} satisfies QaItem;
