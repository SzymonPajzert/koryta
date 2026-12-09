import type { QaItem } from "../../qa";

export default {
  id: "prosba-o-odczyt-skanow-dla-kazdego",
  title: "Prośba o odczytanie skanów na stronie osoby dla każdego",
  description:
    "Ramkę „Odczytaj skany” nad „Historią powiązań” widzi teraz każdy niezalogowany czytelnik, nie co drugi. Jest na stronie od początku, więc nic pod nią nie podskakuje.",
  steps: [
    "Wyloguj się i otwórz stronę dowolnej osoby w kilku nowych kartach: w każdej od razu jest ramka z liczbą i przyciskiem „Odczytaj skany”, a „Historia powiązań” pod nią się nie przesuwa.",
    "Zaloguj się i odśwież stronę osoby: ramka znika, gdy tylko strona rozpozna konto.",
  ],
  area: "public",
} satisfies QaItem;
