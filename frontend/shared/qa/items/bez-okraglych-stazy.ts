import type { QaItem } from "../../qa";

export default {
  id: "bez-okraglych-stazy",
  title: "Nie ma już okrągłych staży",
  description:
    "Zniknęły z „Co nowego” na stronie głównej i z /eksploruj, razem ze swoją stroną. Zajmowały miejsce nowych stanowisk.",
  steps: [
    "Na stronie głównej zjedź do „Co nowego”: nie ma kart okrągłego stażu, są nowe stanowiska i wpisy z bloga, od najświeższego.",
    "Otwórz /eksploruj: nie ma karty „Okrągły staż”.",
    "Otwórz /eksploruj/staz: przenosi na /eksploruj.",
  ],
  link: "/",
  area: "public",
} satisfies QaItem;
