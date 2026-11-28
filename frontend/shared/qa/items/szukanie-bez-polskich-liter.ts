import type { QaItem } from "../../qa";

export default {
  id: "szukanie-bez-polskich-liter",
  title: "Wyszukiwarka znajduje nazwy wpisane bez polskich liter",
  description:
    "„bialystok” znajduje Białystok, „wisniewski” Wiśniewskich. Słowo wpisane z polską literą znajduje tylko nazwy z tą literą.",
  steps: [
    "Wpisz w wyszukiwarkę „bialystok”: na górze jest Białystok.",
    "Wpisz „jelenia gora”: na górze jest Jelenia Góra.",
    "Wpisz „wisniewski”: na liście są osoby o nazwisku Wiśniewski.",
  ],
  link: "/",
  area: "public",
} satisfies QaItem;
