import type { QaItem } from "../../qa";

export default {
  id: "tabela-z-wyszukiwarki-od-razu",
  title: "Tabela wybrana w wyszukiwarce otwiera się od razu",
  description:
    "Po wyborze kategorii albo partii w wyszukiwarce na ekranie zostawała poprzednia strona, dopóki serwer nie odpowiedział. Teraz od razu widać tabelę, która wczytuje osoby.",
  steps: [
    "Na stronie głównej wybierz w wyszukiwarce „Szpitale”: tabela pojawia się od razu z napisem „Ładowanie...”, a osoby dochodzą po chwili.",
  ],
  link: "/",
  area: "public",
} satisfies QaItem;
