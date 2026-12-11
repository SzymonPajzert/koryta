import type { QaItem } from "../../qa";

export default {
  id: "zrodla-od-najnowszego",
  title: "„Źródła” idą od najnowszego artykułu",
  description: "Listę otwierało 245 starszych artykułów.",
  steps: ["Na /zrodla pierwszy ma być artykuł z najnowszą datą."],
  link: "/zrodla",
  area: "public",
} satisfies QaItem;
