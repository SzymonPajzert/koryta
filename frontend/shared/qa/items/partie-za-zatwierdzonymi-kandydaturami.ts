import type { QaItem } from "../../qa";

export default {
  id: "partie-za-zatwierdzonymi-kandydaturami",
  title: "Partie osoby idą za zatwierdzonymi kandydaturami",
  description:
    "Opublikowana kandydatura dodaje swoją partię do partii osoby, a kandydatura usunięta jako cudza zabiera partię, którą dawała tylko ona.",
  steps: [
    "Opublikuj kandydaturę z partią na stronie osoby (okno publikacji albo /admin/krawedzie): partia pojawia się przy osobie.",
    "Usuń kandydaturę imiennika z powodem „Imiennik…”: partia, którą dawała tylko ona, znika. Przy powodzie „Duplikat” zostaje.",
    "Opublikuj ręcznie stronę z kandydaturą i płatnym stanowiskiem, bez partii: dostaje „Inne”.",
  ],
  link: "/admin/krawedzie",
  area: "admin",
} satisfies QaItem;
