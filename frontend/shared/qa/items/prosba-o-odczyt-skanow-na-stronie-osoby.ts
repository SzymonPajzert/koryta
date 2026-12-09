import type { QaItem } from "../../qa";

export default {
  id: "prosba-o-odczyt-skanow-na-stronie-osoby",
  title: "Na stronie osoby prośba o odczytanie kilku skanów oświadczeń",
  description:
    "Nad „Historią powiązań” niezalogowany czytelnik widzi, ile osób strona opublikowała automatycznie w ostatnich 30 dniach, i przycisk „Odczytaj skany” do /oswiadczenia.",
  steps: [
    "Wyloguj się i otwórz stronę dowolnej osoby: nad „Historią powiązań” jest ramka z liczbą, „Strony jak ta powstały dzięki czytelnikom” i przyciskiem „Odczytaj skany”.",
    "Kliknij „Odczytaj skany”: otwiera się /oswiadczenia.",
    "Zaloguj się: ramki nie ma.",
  ],
  area: "public",
} satisfies QaItem;
