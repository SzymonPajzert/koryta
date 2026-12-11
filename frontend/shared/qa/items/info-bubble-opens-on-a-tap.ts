import type { QaItem } from "../../qa";

export default {
  id: "info-bubble-opens-on-a-tap",
  title: "Dymek (i) otwiera się na telefonie",
  description:
    "Na telefonie stuknięcie w (i) otwierało dymek i od razu go zamykało. Teraz dymek zostaje otwarty, tak samo opis statusu propozycji na /profil.",
  steps: [
    "Na telefonie wejdź na /pomoc i stuknij (i) przy „Możesz sprawdzać osoby” - dymek ma zostać otwarty, a stuknięcie obok ma go zamknąć.",
  ],
  link: "/pomoc",
  area: "public",
} satisfies QaItem;
