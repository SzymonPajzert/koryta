import type { QaItem } from "../../qa";

export default {
  id: "bez-edit-node",
  title: "Nie ma już strony /edit/node",
  description:
    "Nieużywany formularz dodawania i edycji węzłów zniknął. Podwójne kliknięcie w puste miejsce grafu, które do niego prowadziło, nic już nie otwiera.",
  steps: [
    "Otwórz /edit/node: strony nie ma.",
    "Kliknij dwa razy w puste miejsce grafu na stronie osoby: nic się nie otwiera. Podwójne kliknięcie w węzeł dalej prowadzi na jego stronę.",
  ],
  area: "contributor",
} satisfies QaItem;
