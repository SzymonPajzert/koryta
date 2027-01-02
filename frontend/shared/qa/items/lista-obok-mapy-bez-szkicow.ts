import type { QaItem } from "../../qa";

export default {
  id: "lista-obok-mapy-bez-szkicow",
  title: "Lista osób obok mapy jest taka sama po zalogowaniu",
  description:
    "Po zalogowaniu lista osób z powiatu miała też szkice i była kilka razy dłuższa, niż mówiła mapa. Teraz każdy widzi na niej te osoby, które liczy mapa.",
  steps: [
    "Zaloguj się, na komputerze najedź na powiat na mapie i kliknij go: podpowiedź i „Zobacz cały region” podają tę samą liczbę, różną najwyżej o zmiany z tego dnia.",
    "Kliknij „Zobacz cały region”: tabela otwiera się z filtrem „Tylko opublikowane”. Ma trochę więcej osób, bo liczy też powiązania, które są szkicem.",
  ],
  link: "/?widok=mapa",
  area: "contributor",
  fixes: ["TDgZKGXtmuNMbn2Slyxi"],
} satisfies QaItem;
