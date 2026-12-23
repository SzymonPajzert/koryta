import type { QaItem } from "../../qa";

export default {
  id: "gminy-o-tej-samej-nazwie",
  title: "Gminy o tej samej nazwie mają w nawiasie powiat",
  description: "Dwie różne „Gmina Piaski” wyglądały na listach tak samo.",
  steps: [
    "Wpisz „gmina piaski” w wyszukiwarkę - jedna ma w nawiasie „powiat świdnicki”, druga „powiat gostyński”.",
    "To samo w tabeli, w filtrze „Region osoby”.",
    "I na stronie osoby, po kliknięciu „Dodaj powiązanie”.",
  ],
  link: "/region/gmina-piaski-teryt0617033",
  area: "public",
} satisfies QaItem;
