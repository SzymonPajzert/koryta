import type { QaItem } from "../../qa";

export default {
  id: "daty-z-samym-rokiem-lub-miesiacem",
  title: "Funkcja, której datę znamy co do roku lub miesiąca",
  description:
    "Skład instytucji pisał „od brak daty”, teraz „od grudnia 2025” albo „od 2019”. Wyszukiwarka przy zakończonej pisze „do 2026”, a nie jak przy obecnej.",
  steps: [
    "Otwórz Koleje Mazowieckie: w „Obecnym składzie” przy jednej osobie jest „od grudnia 2025”.",
  ],
  link: "/instytucja/koleje-mazowieckie-km-warszawa-PytDQfN9cUZb71c9BaWM",
  area: "public",
} satisfies QaItem;
