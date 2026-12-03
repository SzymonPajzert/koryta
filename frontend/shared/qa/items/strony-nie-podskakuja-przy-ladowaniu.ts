import type { QaItem } from "../../qa";

export default {
  id: "strony-nie-podskakuja-przy-ladowaniu",
  title: "Strony nie podskakują przy ładowaniu",
  description:
    "Google zgłaszał przesunięcia układu na wszystkich stronach: chwilę po " +
    "załadowaniu podmieniał się pasek u góry, a stopka, graf, wiersze " +
    "tabeli i linijka o oświadczeniach spychały treść. Teraz mają swoje " +
    "miejsca od pierwszej chwili.",
  steps: [
    "Na komputerze otwórz stronę osoby: pasek ma od razu Tematy, Blog, O nas i Działaj z nami, a wyszukiwarka nie przesuwa się w bok.",
    "Z głównej kliknij osobę: strona nie przesuwa się w bok, a stopka nie mignie w połowie ekranu.",
    "Na stronie osoby z oświadczeniem majątkowym linijka pod faktami jest od razu, nie wskakuje po chwili.",
    "Na komputerze otwórz stronę osoby lub spółki: zanim wczyta się graf, w jego miejscu stoi ramka, a nic pod nią nie zjeżdża w dół.",
    "Otwórz /eksploruj/tabela: do pierwszych wierszy tabela zajmuje ekran, a stopka i to, co pod tabelą, pojawiają się razem z wierszami.",
  ],
  area: "public",
} satisfies QaItem;
