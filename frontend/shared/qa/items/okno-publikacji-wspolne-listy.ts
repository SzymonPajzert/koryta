import type { QaItem } from "../../qa";

export default {
  id: "okno-publikacji-wspolne-listy",
  title: "Okno publikacji zna partie wspólnych list",
  description:
    "Kandydatura ze wspólnej listy, np. Trzeciej Drogi, nie miała w oknie publikacji żadnej partii, więc okno nie ostrzegało przed partiami imiennika. Teraz ma obie.",
  steps: [
    "Na /admin/oswiadczenia rozwiń osobę wstrzymaną za „kandydatura w dwóch miejscach naraz”, która kandydowała z Trzeciej Drogi, i kliknij „Opublikuj ręcznie”.",
    "W bloku „dwa miejsca naraz” ta kandydatura ma „PSL, Polska 2050”. Jeśli partię na stronie daje tylko ona, pod blokiem jest ostrzeżenie. Zamknij okno bez publikacji.",
  ],
  link: "/admin/oswiadczenia",
  area: "admin",
} satisfies QaItem;
