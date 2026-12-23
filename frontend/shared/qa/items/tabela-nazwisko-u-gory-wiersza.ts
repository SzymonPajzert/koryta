import type { QaItem } from "../../qa";

export default {
  id: "tabela-nazwisko-u-gory-wiersza",
  title: "Nazwisko u góry wiersza tabeli na telefonie",
  description:
    "Na telefonie nazwisko stało w połowie wiersza, nieraz pod całym ekranem spółek. Teraz wiersz się od niego zaczyna, a w kolejce nazwisko nie łamie się już w środku wyrazu.",
  steps: [
    "Na telefonie otwórz tabelę Warszawy: każde nazwisko stoi obok pierwszej spółki.",
    "Po zalogowaniu otwórz na telefonie /eksploruj/nowe: nazwisko w tabeli łamie się tylko między wyrazami.",
  ],
  link: "/eksploruj/tabela?teryt=1465",
  area: "public",
} satisfies QaItem;
