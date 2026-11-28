import type { QaItem } from "../../qa";

export default {
  id: "wyszukiwanie-stron-z-serwera",
  title:
    "Wizualizacje, wybór artykułu i ostrzeżenie o duplikacie szukają na serwerze",
  description:
    "Trzy miejsca pobierały przy otwarciu wszystkie instytucje, artykuły albo osoby z bazy i szukały w przeglądarce. Teraz pytają serwer o to, co wpisano: pole „Instytucje” w /eksploruj/autograf działa jak w tabeli, wybór artykułu przy powiązaniu szuka po tytule albo wklejonym linku, a formularz nowej strony podpowiada podobne wpisy z wyszukiwarki.",
  steps: [
    "Otwórz /eksploruj/autograf/spolki-partie, w filtrach wpisz w „Instytucje” fragment nazwy szpitala: podpowiedzi pojawiają się po chwili, a wybrana instytucja zawęża wykres.",
    "Na wykresie kliknij „(x z y osób)” pod paskiem firmy: otwiera się tabela tej firmy.",
    "Na stronie artykułu dodaj powiązanie z innym artykułem i wpisz fragment jego tytułu, potem wklej jego link: w obu przypadkach artykuł jest na liście.",
    "Zalogowany, utwórz nową stronę osoby i wpisz nazwisko kogoś, kto już jest w bazie: pod polem pojawiają się „Podobne wpisy”.",
  ],
  area: "contributor",
} satisfies QaItem;
