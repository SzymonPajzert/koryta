import type { QaItem } from "../../qa";

export default {
  id: "numer-krs-ma-juz-inna-strona",
  title: "Jedna firma ma jedną stronę: zajęty numer KRS jest odrzucany",
  description:
    "Numer KRS, który ma już inna strona, jest odrzucany z linkiem do niej. Numer wpisany krócej albo ze spacją, np. 81135, zapisuje się jako 0000081135.",
  steps: [
    "Zalogowany wpisz w wyszukiwarce „Therma testowa”, wybierz „Dodaj instytucję lub spółkę” i podaj KRS 81135 - okno odmawia i daje link do strony „Therma”.",
    "Wpisz tam jako KRS „brak” - pole pokazuje „Numer KRS jest niepoprawny”.",
  ],
  area: "contributor",
} satisfies QaItem;
