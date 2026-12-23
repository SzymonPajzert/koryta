import type { QaItem } from "../../qa";

export default {
  id: "nazwy-instytucji-bez-wersalikow",
  title: "Nazwy instytucji nie są już pisane samymi wielkimi literami",
  description:
    "Tak pisze je KRS. Skróty, cyfry rzymskie i nazwy w cudzysłowie zostają bez zmian, a gdy nie znamy któregoś krótkiego słowa - cała nazwa. Obecne strony zmieni migracja po wdrożeniu.",
  steps: [
    "Po migracji otwórz stronę Tramwajów Warszawskich - ma się nazywać „Tramwaje Warszawskie (Warszawa)”.",
    "Zajrzyj na strony innych instytucji - zgłoś nazwę ze skrótem pisanym małymi literami.",
  ],
  link: "/instytucja/tramwaje-warszawskie-warszawa-NzLZ1CSLl8nnDgTvSOQQ",
  area: "public",
  fixes: ["VKr9NpRjvSuhwbvvbMdZ"],
} satisfies QaItem;
