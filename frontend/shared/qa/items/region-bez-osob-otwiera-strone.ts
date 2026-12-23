import type { QaItem } from "../../qa";

export default {
  id: "region-bez-osob-otwiera-strone",
  title: "Region bez osób otwiera z wyszukiwarki swoją stronę",
  description:
    "Wybrany w wyszukiwarce otwierał pustą tabelę. Region, w którym kogoś mamy, nadal otwiera tabelę.",
  steps: [
    "Wpisz „główczyce” w wyszukiwarkę i wybierz gminę - ma się otworzyć jej strona ze spółką.",
    "Wpisz „gdańsk” i wybierz miasto - nadal ma się otworzyć tabela.",
  ],
  area: "public",
} satisfies QaItem;
