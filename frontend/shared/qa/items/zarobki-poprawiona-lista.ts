import type { QaItem } from "../../qa";

export default {
  id: "zarobki-poprawiona-lista",
  title: "„Zarobki”: poprawiona lista osób",
  description:
    "Po sprawdzeniu w PKW i KRS zdjęliśmy 11 osób i poprawiliśmy partię u siedmiu. Opis mówi teraz o osobach związanych z partiami, bo część tylko startowała z ich list. Strona główna znów otwiera się na mapie albo oświadczeniach.",
  steps: [
    "Otwórz stronę główną: na wierzchu jest mapa albo oświadczenia, a „Zarobki” to zakładka obok.",
    "Otwórz „Zarobki”: są 284 osoby. Opis pod (i) zaczyna się od „Osoby związane z partiami koalicji”.",
  ],
  link: "/?widok=zarobki",
  area: "public",
} satisfies QaItem;
