import type { QaItem } from "../../qa";

export default {
  id: "tagi-partii",
  title: "Partie osoby zmieniasz na jej stronie",
  description:
    "Po zalogowaniu partia przy nazwisku jest menu: ustawisz ją jako własną (pełny kolor) albo tylko powiązanie (blady), lub usuniesz. „+” dodaje partię. Ołówek też to umie.",
  steps: [
    "Jako zwykły użytkownik kliknij na stronie osoby partię przy nazwisku i wybierz „tylko powiązanie”: powstaje propozycja, a partia jest blada.",
    "Kliknij ołówek: partia jest teraz w „Powiązaniach z partiami”.",
    "Kliknij „+” i dodaj partię. U admina obie zmiany wchodzą od razu.",
  ],
  area: "contributor",
} satisfies QaItem;
