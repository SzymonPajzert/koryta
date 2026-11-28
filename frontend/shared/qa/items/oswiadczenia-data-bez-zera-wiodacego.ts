import type { QaItem } from "../../qa";

export default {
  id: "oswiadczenia-data-bez-zera-wiodacego",
  title: "Pole daty na /oswiadczenia samo dopisuje zero wiodące",
  description:
    "Cyfra, od której nie może zaczynać się ani na której nie może kończyć się dzień lub miesiąc, zamyka go od razu: „4” daje „04.”, „38” daje „03.08.”, a w miesiącu „2” daje „02.”, a „13” daje „01.” i cyfrę 3 w roku. Daty wpisywane z zerem wiodącym działają jak dotąd.",
  steps: [
    "Otwórz /oswiadczenia i wpisz w pole daty „4”: pole pokazuje „04.”, kursor jest w miesiącu.",
    "Wyczyść pole i wpisz „381975”: pole pokazuje „03.08.1975”, a obok etykiety „3 sierpnia 1975”.",
    "Wyczyść pole i wpisz „1513”: pole pokazuje „15.01.3”.",
    "Wyczyść pole i wpisz „31121979”: pole pokazuje „31.12.1979”, jak dotąd.",
  ],
  link: "/oswiadczenia",
  area: "public",
} satisfies QaItem;
