import type { QaItem } from "../../qa";

export default {
  id: "kolejka-i-autograf-od-razu",
  title: "Kolejka i Autograf otwierają się od razu",
  description:
    "Przejście do kolejki „Eksploruj nowe” albo do Autografu zostawiało na ekranie poprzednią stronę, dopóki serwer nie odpowiedział. Teraz strona otwiera się od razu i wczytuje osoby na miejscu.",
  steps: [
    "W tabeli kliknij „Pomóż sprawdzać”: kolejka pojawia się od razu z napisem „Ładowanie...”, a osoba dochodzi po chwili.",
    "Na stronie „Eksploruj dane” kliknij „Autograf”: strona otwiera się od razu z paskiem ładowania, a wykres dochodzi po chwili.",
  ],
  link: "/eksploruj",
  area: "contributor",
} satisfies QaItem;
