import type { QaItem } from "../../qa";

export default {
  id: "skarb-panstwa-wsrod-wlascicieli",
  title: "Skarb Państwa, KOWR i KZN wśród właścicieli spółek",
  description:
    "Spółka z wykazu Prokuratorii Generalnej ma wpisany Skarb Państwa także wtedy, gdy KRS nie podaje jej akcjonariuszy. Jeśli udziały trzyma KOWR albo KZN, wpisany jest ten organ.",
  steps: [
    "Kilka nocy po wdrożeniu otwórz stronę PKO BP: właścicielem ma być Skarb Państwa.",
    "Otwórz stronę Stadniny Koni Janów Podlaski: właścicielem ma być Krajowy Ośrodek Wsparcia Rolnictwa.",
  ],
  link: "/instytucja/powszechna-kasa-oszczednosci-bank-polski-warszawa-R7oPxIXkAxpHuhEYWb2u",
  area: "public",
} satisfies QaItem;
