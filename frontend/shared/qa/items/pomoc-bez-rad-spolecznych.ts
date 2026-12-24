import type { QaItem } from "../../qa";

export default {
  id: "pomoc-bez-rad-spolecznych",
  title: "Rada społeczna szpitala to nie posada na liście zadań",
  description:
    "W „Mające oświadczenie majątkowe” na /pomoc były też osoby, które mają tylko bezpłatne miejsce w radzie społecznej szpitala. Teraz ich tam nie ma.",
  steps: [
    "Dzień po wdrożeniu otwórz /pomoc: przy „Mające oświadczenie majątkowe” zostaje około 1000 z 3000 osób.",
  ],
  link: "/pomoc",
  area: "public",
} satisfies QaItem;
