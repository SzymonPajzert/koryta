import type { QaItem } from "../../qa";

export default {
  id: "trzecia-partia-na-liscie-osob",
  title: "Trzecia partia na liście osób nie jest ucięta",
  description: "Znaczek w drugiej linii tracił dolny brzeg.",
  steps: [
    "Na stronie głównej kliknij Warszawę na mapie - przy osobie z trzema partiami wszystkie znaczki mają być całe.",
  ],
  link: "/",
  area: "public",
} satisfies QaItem;
