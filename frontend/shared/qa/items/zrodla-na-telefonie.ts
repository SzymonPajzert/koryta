import type { QaItem } from "../../qa";

export default {
  id: "zrodla-na-telefonie",
  title: "Źródła na telefonie pokazują artykuły",
  description:
    "Na telefonie /zrodla pokazywało same nazwy kolumn, bo długi tytuł wypychał resztę wiersza poza ekran. Teraz każdy artykuł ma cały tytuł, datę i tematy.",
  steps: [
    "Otwórz /zrodla na telefonie: pod każdym tytułem jest data, a pod nią tematy, jeśli artykuł je ma.",
  ],
  link: "/zrodla",
  area: "public",
} satisfies QaItem;
