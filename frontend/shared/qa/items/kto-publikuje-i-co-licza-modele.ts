import type { QaItem } from "../../qa";

export default {
  id: "kto-publikuje-i-co-licza-modele",
  title: "Kto publikuje strony i co liczą modele",
  description:
    "Strona główna, /pomoc i /o-nas nie mówią już, że publikuje zawsze człowiek: robi to redakcja albo automat, według stałych reguł. FAQ opisuje każdy model oceny, a „Suma ocen” nazywa się teraz „Wynik”.",
  steps: [
    "Otwórz na /pomoc pytanie „Co liczą Wasze modele?”: ma opisywać dziewięć modeli oceny i mówić, kto publikuje.",
    "Po zalogowaniu otwórz tabelę osób i menu sortowania: zamiast „Suma ocen” ma być „Wynik”.",
  ],
  link: "/pomoc#faq",
  area: "public",
  fixes: ["cEF1Mg7xRtR2iWuyyC70"],
} satisfies QaItem;
