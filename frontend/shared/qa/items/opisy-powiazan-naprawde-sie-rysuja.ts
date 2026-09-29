import type { QaItem } from "../../qa";

export default {
  id: "opisy-powiazan-naprawde-sie-rysuja",
  title: "„Opisy powiązań” w grafie wreszcie coś rysują",
  description:
    "Przełącznik „Opisy powiązań” działał od strony przycisku, ale podpisy " +
    "nigdy się nie pojawiały: biblioteka grafu decyduje raz, przy pierwszym " +
    "rysowaniu, czy w ogóle zakłada warstwę podpisów - a przy wyłączonym " +
    "przełączniku jej nie zakładała i późniejsze włączenie nie miało już " +
    "czego pokazać. Teraz warstwa jest zawsze, a wyłączony przełącznik po " +
    "prostu nic w niej nie rysuje.",
  steps: [
    "Otwórz stronę osoby z grafem, np. /osoba/boguslaw-nadolnik-aiEctjVbbp5CngABStah.",
    "Zaznacz „Opisy na liniach”.",
    "Nad liniami mają pojawić się podpisy, np. „Zatrudniony” albo „Startował w wyborach”.",
    "Odznacz „Opisy na liniach” - podpisy znikają, a graf się nie przeładowuje.",
  ],
  link: "/osoba/boguslaw-nadolnik-aiEctjVbbp5CngABStah",
  area: "public",
} satisfies QaItem;
