import type { QaItem } from "../../qa";

export default {
  id: "scalanie-odmawia-dwoch-wpisow-rejestr-io",
  title: "Nie da się scalić stron z różnymi wpisami rejestr.io",
  description:
    "Jeden wpis w rejestr.io to jedna osoba. Gdy strony linkują różne wpisy, okno scalania podaje oba i odmawia. Błędny link trzeba najpierw poprawić.",
  steps: [
    "Na stronie Mariana Janickiego otwórz „Ta strona to duplikat”, wybierz drugiego Mariana Janickiego, wpisz powód i kliknij „Sprawdź, co się stanie”. Okno ma podać numery obu wpisów, a „Scal na stałe” zostaje nieaktywne.",
  ],
  link: "/osoba/marian-janicki-2yhmwzzD24Mi96RjGW8m",
  area: "admin",
} satisfies QaItem;
