import type { QaItem } from "../../qa";

export default {
  id: "link-do-partii-w-czasie",
  title: "Link do „Partie w czasie” na Facebooku",
  description:
    "Link z Facebooka otwiera wykres z wybranym typem podmiotu i latami.",
  steps: [
    "Wklej adres tej pozycji na Facebooku (bez wysyłania): podgląd to „Stanowiska wg partii: Szpitale” za lata 2014-2026.",
  ],
  link: "/eksploruj/autograf/partie-w-czasie?kategoria=szpitale&od=2014&do=2026",
  area: "public",
} satisfies QaItem;
