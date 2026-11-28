import type { QaItem } from "../../qa";

export default {
  id: "wyszukiwarka-kolejnosc-wedlug-liczby-osob",
  title: "Wyszukiwarka: najpierw partie i kategorie z największą liczbą osób",
  description:
    "W pustym polu partie i kategorie są jedną listą, od tej, która ma w tabeli najwięcej osób. Liczby przelicza noc, więc kolejność widać od dnia po wdrożeniu.",
  steps: [
    "Kliknij puste pole wyszukiwarki: pod „Lista wszystkich osób” są najpierw wpisy z największą liczbą osób, np. „Skarb Państwa”, PiS i PO, a „Inne” jest na końcu.",
    "Kliknij „Skarb Państwa”, a potem „Konfederacja”: w tabeli pierwszego jest więcej osób.",
  ],
  link: "/",
  area: "public",
} satisfies QaItem;
