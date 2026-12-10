import type { QaItem } from "../../qa";

export default {
  id: "gminy-licza-sie-w-powiecie",
  title: "Osoby z gminy liczą się w jej powiecie",
  description:
    "Mapa na stronie głównej, lista obok niej i tabela powiatu pomijały osoby związane tylko z jego gminą. Teraz je mają, każdą raz.",
  steps: [
    "Otwórz /eksploruj/tabela?teryt=2478 (Zabrze): są tam wszyscy z /eksploruj/tabela?teryt=2478011 (Gmina Zabrze).",
    "Dzień po wdrożeniu, bez logowania: na mapie Zabrze ma tyle osób, ile powiązań podaje lista obok.",
  ],
  link: "/eksploruj/tabela?teryt=2478",
  area: "public",
} satisfies QaItem;
