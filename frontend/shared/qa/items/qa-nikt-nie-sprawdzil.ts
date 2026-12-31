import type { QaItem } from "../../qa";

export default {
  id: "qa-nikt-nie-sprawdzil",
  title: "„Nikt nie sprawdził” na /qa",
  description:
    "Na /qa można zobaczyć same zmiany, których nikt jeszcze nie ocenił. „Do sprawdzenia” pokazuje jak dotąd te bez Twojej oceny.",
  steps: [
    "Na /qa wybierz „Nikt nie sprawdził” i oceń jeden wpis: ma zniknąć z tej listy.",
  ],
  link: "/qa",
  area: "contributor",
} satisfies QaItem;
