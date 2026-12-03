import type { QaItem } from "../../qa";

export default {
  id: "strony-nie-podskakuja-przy-ladowaniu",
  title: "Strony nie podskakują przy ładowaniu",
  description:
    "Google zgłaszał przesunięcia układu na wszystkich stronach: chwilę po " +
    "załadowaniu podmieniał się pasek u góry, a stopka i linijka o " +
    "oświadczeniach spychały treść. Teraz są na swoich miejscach od " +
    "pierwszej chwili.",
  steps: [
    "Na komputerze otwórz stronę osoby: pasek ma od razu Tematy, Blog, O nas i Działaj z nami, a wyszukiwarka nie przesuwa się w bok.",
    "Z głównej kliknij osobę: strona nie przesuwa się w bok, a stopka nie mignie w połowie ekranu.",
    "Na stronie osoby z oświadczeniem majątkowym linijka pod faktami jest od razu, nie wskakuje po chwili.",
  ],
  area: "public",
} satisfies QaItem;
