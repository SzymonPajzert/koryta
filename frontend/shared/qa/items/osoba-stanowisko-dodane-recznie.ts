import type { QaItem } from "../../qa";

export default {
  id: "osoba-stanowisko-dodane-recznie",
  title: "Stanowisko dodane ręcznie niezalogowani widzą po zatwierdzeniu",
  description:
    "Niezalogowani widzą stanowisko dodane ręcznie w „Obecnym składzie” instytucji dopiero po zatwierdzeniu. Zalogowani widzą je od razu, jak dotąd.",
  steps: [
    "Gdy dodasz stanowisko osobie z opublikowaną stroną, otwórz stronę instytucji w oknie prywatnym - w składzie ma go jeszcze nie być, a po zalogowaniu ma być.",
  ],
  area: "contributor",
} satisfies QaItem;
