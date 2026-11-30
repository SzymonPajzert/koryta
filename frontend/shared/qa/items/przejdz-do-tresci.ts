import type { QaItem } from "../../qa";

export default {
  id: "przejdz-do-tresci",
  title: "Pierwszy Tab na stronie przenosi prosto do treści",
  description:
    "Na początku każdej strony jest ukryty link „Przejdź do treści”, widoczny dopiero po naciśnięciu Tab. Enter przeskakuje pasek, wyszukiwarkę i pasek zespołu.",
  steps: [
    "Otwórz /eksploruj/tabela i naciśnij Tab: w lewym górnym rogu pojawia się „Przejdź do treści”.",
    "Naciśnij Enter, potem Tab: fokus trafia w treść strony (filtry tabeli), a nie w menu.",
  ],
  link: "/eksploruj/tabela",
  area: "public",
} satisfies QaItem;
