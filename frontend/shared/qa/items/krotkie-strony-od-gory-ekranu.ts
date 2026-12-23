import type { QaItem } from "../../qa";

export default {
  id: "krotkie-strony-od-gory-ekranu",
  title: "Krótkie strony zaczynają się u góry ekranu",
  description:
    "Strona krótsza niż okno, np. /crawler, adres osoby, której nie ma, albo blog na wysokim ekranie, stała w połowie jego wysokości. Teraz zaczyna się tuż pod paskiem, a w poziomie dalej jest na środku.",
  steps: [
    "Otwórz /crawler, a potem /blog w wysokim oknie albo oddalony (Ctrl i minus): treść zaczyna się tuż pod paskiem, a puste miejsce jest tylko nad stopką.",
  ],
  link: "/crawler",
  area: "public",
} satisfies QaItem;
