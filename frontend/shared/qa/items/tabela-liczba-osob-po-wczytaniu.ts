import type { QaItem } from "../../qa";

export default {
  id: "tabela-liczba-osob-po-wczytaniu",
  title: "Liczba osób w tabeli dopiero, gdy ją znamy",
  description:
    "Zanim wczytały się wiersze, tabela pokazywała „0 osób”. Teraz liczba pojawia się razem z nimi i niczego nie przesuwa.",
  steps: [
    "Otwórz tabelę: przed wczytaniem wierszy nie ma „0 osób”, a „Sortowanie” stoi w miejscu, gdy pojawia się liczba.",
  ],
  link: "/eksploruj/tabela",
  area: "public",
} satisfies QaItem;
