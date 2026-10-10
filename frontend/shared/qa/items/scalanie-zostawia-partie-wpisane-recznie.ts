import type { QaItem } from "../../qa";

export default {
  id: "scalanie-zostawia-partie-wpisane-recznie",
  title: "Scalanie stron nie zmienia partii wpisanych ręcznie",
  description:
    "Scalenie dwóch stron jednej osoby dopisywało partie duplikatu do listy, którą ktoś poprawił ręcznie. Teraz taka lista na stronie, która zostaje, się nie zmienia, a lista poprawiona tylko na duplikacie zastępuje tę z importu - razem z partią główną i powiązaniami.",
  steps: [
    "Scal („Ta strona to duplikat”) stronę z inną partią w stronę, której partie ktoś poprawił ręcznie - po „Scal na stałe” jej partie są takie jak przedtem.",
  ],
  area: "admin",
} satisfies QaItem;
