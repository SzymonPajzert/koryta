import type { QaItem } from "../../qa";

export default {
  id: "tagi-partii",
  title: "Partie osoby zmieniasz na jej stronie",
  description:
    "Po zalogowaniu partia przy nazwisku jest menu: „bezpośrednie powiązanie” (pełny kolor), „poparcie, relacja” (blady) albo „Usuń partię”. „+” dodaje partię. Ołówek też to umie.",
  steps: [
    "Jako zwykły użytkownik kliknij na stronie osoby partię przy nazwisku i wybierz „poparcie, relacja”: powstaje propozycja, a partia jest blada.",
    "Kliknij ołówek: partia jest teraz w „Partie: poparcie, relacja”.",
    "Kliknij „+” i dodaj partię: powstaje druga propozycja.",
  ],
  area: "contributor",
} satisfies QaItem;
