import type { QaItem } from "../../qa";

export default {
  id: "opublikowani-bez-szansy-publikacji",
  title: "Opublikowani bez szansy publikacji",
  description:
    "Modele nie oceniają już stron scalonych z inną ani osób opublikowanych lub ocenionych, także przez ich drugą stronę. Działa po nocnym przeliczeniu.",
  steps: [
    "Otwórz link bez logowania i kliknij wynik kilku pierwszych osób: w „Skąd ten wynik” nie ma „Szansa publikacji”.",
  ],
  link: "/eksploruj/tabela?sortBy=stats.votes.interesting&sortDesc=true",
  area: "public",
} satisfies QaItem;
