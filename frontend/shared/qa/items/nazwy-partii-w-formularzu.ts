import type { QaItem } from "../../qa";

export default {
  id: "nazwy-partii-w-formularzu",
  title: "Formularz osoby nazywa partie jak menu przy nazwisku",
  description:
    "Pola „Przynależność partyjna” i „Powiązania z partiami” to teraz „Partie: bezpośrednie powiązanie” i „Partie: poparcie, relacja”.",
  steps: [
    "Na stronie osoby kliknij partię przy nazwisku, a potem ołówek: menu i formularz używają tych samych nazw.",
  ],
  area: "contributor",
} satisfies QaItem;
