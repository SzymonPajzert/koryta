import type { QaItem } from "../../qa";

export default {
  id: "oceny-bez-glosow-o-niczym",
  title: "„Oceny” bez głosów o niczym",
  description:
    "Kafelek „Oceny” liczył też 296 głosów sprzed 2025, które nie wskazują żadnej strony.",
  steps: ["Otwórz link: „Oceny” to około 1800, a nie 2100."],
  link: "/eksploruj/statystyki",
  area: "public",
} satisfies QaItem;
