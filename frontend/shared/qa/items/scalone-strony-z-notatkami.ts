import type { QaItem } from "../../qa";

export default {
  id: "scalone-strony-z-notatkami",
  title: "Scalenie dwóch stron zabiera też notatki i fakty z artykułów",
  description:
    "Dotąd zostawały przy stronie, która znika, więc na tej, która zostaje, nikt ich nie widział. Teraz przechodzą na nią. Twoje notatki z obu stron łączą się w jedną.",
  steps: [
    "Scal dwie strony jednej osoby tak, żeby zniknęła ta z Twoją notatką.",
    "Na stronie, która została, jest ta notatka.",
  ],
  link: "/eksploruj/tabela",
  area: "admin",
} satisfies QaItem;
