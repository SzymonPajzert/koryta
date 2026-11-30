import type { QaItem } from "../../qa";

export default {
  id: "tabela-instytucje-z-serwera",
  title: "Pole „Instytucje” w /eksploruj/tabela podpowiada z serwera",
  description:
    "Tabela nie pobiera już listy wszystkich instytucji przy otwarciu strony. Pole „Instytucje” w filtrach podpowiada po wpisaniu co najmniej dwóch liter (do 50 trafień, największe najpierw), a wybrane instytucje i stare linki z `krs=` dalej działają.",
  steps: [
    "Otwórz /eksploruj/tabela, w filtrach wpisz w „Instytucje” fragment nazwy szpitala: lista podpowiedzi pojawia się po chwili i zawiera pasujące instytucje.",
    "Wybierz jedną: tabela zawęża się do jej osób, a chip na pasku i lista „Wybrane firmy” pod tabelą pokazują jej nazwę.",
    "Odśwież stronę z wybraną instytucją w adresie: chip i nazwa w tabeli wracają bez wpisywania.",
  ],
  area: "public",
} satisfies QaItem;
