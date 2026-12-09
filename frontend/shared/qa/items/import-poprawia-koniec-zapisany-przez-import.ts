import type { QaItem } from "../../qa";

export default {
  id: "import-poprawia-koniec-zapisany-przez-import",
  title: "Import poprawia koniec zatrudnienia zapisany przez import",
  description:
    "Wiosenne importy łączyły kilka okresów osoby w jednej spółce w jedno zatrudnienie, z końcem ostatniego. Teraz import zastępuje datą z rejestru koniec, który zapisał tylko import. Koniec wpisany przez osobę zostaje i trafia do niezapisanych zmian jak dotąd.",
  steps: [
    "Na /admin/procesy otwórz przebieg importu osób z nocy po wdrożeniu: licznik „niezapisanych zmian” spada z ok. 20 na noc do pojedynczych.",
  ],
  link: "/admin/procesy",
  area: "admin",
} satisfies QaItem;
