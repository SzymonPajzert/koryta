import type { QaItem } from "../../qa";

export default {
  id: "qa-w-kolejnosci-wdrozen",
  title: "Lista na /qa w kolejności wdrożeń",
  description:
    "Zmiany na /qa idą od tych, które najpóźniej trafiły na stronę, tak jak wiersze „Nowa wersja strony” na /aktywnosc. Wcześniej szły w kolejności dopisania wpisu.",
  steps: [
    "Otwórz /qa i wybierz „Wszystkie”: na górze mają być te same zmiany, co w najnowszym wierszu „Nowa wersja strony” na /aktywnosc.",
  ],
  link: "/qa",
  area: "contributor",
} satisfies QaItem;
