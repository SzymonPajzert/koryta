import type { QaItem } from "../../qa";

export default {
  id: "partia-glowna-formularz",
  title: "Formularz osoby: partia główna i powiązania z partiami",
  description:
    "W zmianie danych osoby są dwa nowe pola: „Powiązania z partiami”, przez inną osobę, i „Partia główna”, gdy jest z czego wybrać.",
  steps: [
    "Na stronie osoby z dwiema partiami kliknij ołówek: pod „Przynależność partyjna” są „Powiązania z partiami” i „Partia główna”.",
    "Partii, którą osoba ma wprost, nie da się dodać do powiązań.",
    "U osoby z jedną partią pola „Partia główna” nie ma.",
  ],
  area: "contributor",
} satisfies QaItem;
