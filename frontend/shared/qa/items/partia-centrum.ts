import type { QaItem } from "../../qa";

export default {
  id: "partia-centrum",
  title: "Centrum na liście partii",
  description:
    "Posłowie klubu Centrum mają je jako partię: da się po nim filtrować, a plakietka ma własny kolor.",
  steps: [
    "Na /eksploruj/tabela otwórz „Filtry”, „Więcej filtrów”: w polu „Partia” jest „Centrum”, przed „Inne”.",
    "Na /eksploruj/tabela?party=Centrum plakietka „Centrum” nad tabelą ma własny kolor i czytelny napis.",
    "Wpisz „Centrum” w wyszukiwarkę: jest pozycja „Centrum” z podpisem „Partia”.",
  ],
  link: "/eksploruj/tabela",
  area: "public",
} satisfies QaItem;
