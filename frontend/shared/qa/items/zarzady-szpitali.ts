import type { QaItem } from "../../qa";

export default {
  id: "zarzady-szpitali",
  title: "Zarządy szpitali obok ich rad",
  description:
    "Strona o szpitalach pokazuje też, kto nimi kieruje: zarząd spółki albo dyrektor. Przełącznik mówi od razu, kto kieruje, kto nadzoruje, a kto tylko opiniuje.",
  steps: [
    "Otwórz /eksploruj/szpitale i kliknij „Zarządy”: wykres pokazuje partie osób, które kierują szpitalami.",
    "Podziel według szpitala: pod nazwą jest „Zarząd” albo „Dyrektor”, a opis mówi, ile szpitali jest na liście.",
    "W „W skrócie” kafelek „Miejsca w zarządach” ma tę samą liczbę co opis wykresu.",
  ],
  link: "/eksploruj/szpitale",
  area: "public",
  fixes: ["Qanv1f9iZiA0xtvInZmm"],
} satisfies QaItem;
