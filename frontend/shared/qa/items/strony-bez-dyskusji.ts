import type { QaItem } from "../../qa";

export default {
  id: "strony-bez-dyskusji",
  title: "Strony bez sekcji „Dyskusja”",
  description:
    "Sekcja z komentarzami zniknęła ze stron osób, instytucji i artykułów, a z nią strona /leads. Uwagi wpisuj w „Notatki”.",
  steps: [
    "Zaloguj się i otwórz stronę osoby, instytucji i artykułu: na końcu żadnej nie ma „Dyskusja”.",
  ],
  area: "contributor",
} satisfies QaItem;
