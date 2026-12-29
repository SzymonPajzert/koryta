import type { QaItem } from "../../qa";

export default {
  id: "partia-glowna-formularz",
  title: "Formularz osoby: partia główna i powiązania z partiami",
  description:
    "W zmianie danych osoby są dwa nowe pola: „Partie: poparcie, relacja” i „Partia główna”, gdy jest z czego wybrać.",
  steps: [
    "Na stronie osoby z dwiema partiami kliknij ołówek: pod „Partie: bezpośrednie powiązanie” są „Partie: poparcie, relacja” i „Partia główna”.",
    "Partii, którą osoba ma wprost, nie da się dodać do powiązań.",
    "U osoby z jedną partią pola „Partia główna” nie ma.",
  ],
  area: "contributor",
} satisfies QaItem;
