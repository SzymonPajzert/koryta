import type { QaItem } from "../../qa";

export default {
  id: "zarobki-trzecia-droga-i-polska-2050-na-mozaice",
  title: "Trzecia Droga i Polska 2050 podpisane na mozaice",
  description:
    "Na mozaice w zakładce „Zarobki” Trzecia Droga i Polska 2050 mają nazwę na swoim polu, jak KO, PSL i Lewica, a nie w legendzie pod mozaiką.",
  steps: [
    "Otwórz stronę główną na komputerze: w prawym dolnym rogu mozaiki pola Trzeciej Drogi i Polski 2050 mają swoje nazwy, a pod mozaiką nie ma już legendy.",
    "Zwęż okno poniżej 1280 px: nazwy dalej mieszczą się w swoich polach.",
  ],
  link: "/",
  area: "public",
} satisfies QaItem;
