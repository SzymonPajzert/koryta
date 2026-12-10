import type { QaItem } from "../../qa";

export default {
  id: "opis-spolki-bez-osob",
  title: "Opis spółki bez osób podaje właściciela i KRS",
  description:
    "Google i podgląd linku liczyły siedzibę i właściciela spółki jako „powiązania z osobami publicznymi”.",
  steps: [
    'Wklej link do strony w komunikatorze - podgląd ma mówić: „GDN AIRPORT SERVICES (Gdańsk). Właściciel: PRZEDSIĘBIORSTWO PAŃSTWOWE "PORTY LOTNICZE" (Warszawa). KRS 0000047341.”',
  ],
  link: "/instytucja/gdn-airport-services-gdansk-Ud7ofd6Kf5bMucWklDzX",
  area: "public",
} satisfies QaItem;
