import type { QaItem } from "../../qa";

export default {
  id: "inna-data-wedlug-osob",
  title: "„Inna data niż na stronie” pokazuje osoby, publiczne na górze",
  description:
    "Lista na /admin/oswiadczenia pokazywała 20 najnowszych wycinków. Teraz jest na niej każda osoba, której oświadczenie podaje inną datę urodzenia niż jej strona: najpierw te, których daty nie potwierdza żadne oświadczenie, publiczne przed szkicami.",
  steps: [
    "Na /admin/oswiadczenia przejdź do „Inna data niż na stronie”. Pierwsze wiersze mają znaczek „publiczna” i mówią, ile oświadczeń podaje inną datę.",
    "Rozwiń wiersz: są w nim oświadczenia tej osoby z wycinkami i decyzjami. Nie podejmuj decyzji na próbę, działają od razu.",
    "Kliknij „Pokaż wszystkie”: lista się rozwija, a jej liczba jest taka jak przy „inna data na stronie” u góry.",
  ],
  link: "/admin/oswiadczenia#inna-data",
  area: "admin",
} satisfies QaItem;
