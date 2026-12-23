import type { QaItem } from "../../qa";

export default {
  id: "graf-ze-szkicami-po-odswiezeniu",
  title: "Szkice na /graf także po odświeżeniu strony",
  description:
    "Po odświeżeniu /graf zalogowany widział tylko to, co opublikowane. Teraz szkice dochodzą chwilę po wczytaniu.",
  steps: [
    "Zalogowany otwórz graf PKP i odśwież stronę: po chwili dochodzą osoby, których wylogowany nie widzi.",
  ],
  link: "/graf?miejsce=0qGH8AL9bwUCQvrLNwiO",
  area: "contributor",
} satisfies QaItem;
