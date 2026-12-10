import type { QaItem } from "../../qa";

export default {
  id: "komentarz-nie-kasuje-oceny-faktu",
  title: "Komentarz nie kasuje oceny faktu",
  description:
    "Ocena z komentarzem przepadała, a fakt zostawał „Bez rozstrzygnięcia”.",
  steps: [
    "Skopiuj adres karty, dodaj komentarz (dymek) i kliknij „Dobry”.",
    "Po minucie otwórz skopiowany adres - na karcie ma być „Potwierdzony”.",
  ],
  link: "/ekstrakcje/kategoryzacja",
  area: "contributor",
} satisfies QaItem;
