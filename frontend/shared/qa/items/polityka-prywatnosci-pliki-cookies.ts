import type { QaItem } from "../../qa";

export default {
  id: "polityka-prywatnosci-pliki-cookies",
  title: "Polityka prywatności o plikach cookies",
  description:
    "Polityka mówi teraz, co strona zapisuje w przeglądarce i że statystyki nie używają cookies.",
  steps: [
    "Otwórz politykę prywatności: punkt 6 wymienia, co strona zapisuje w przeglądarce, a punkt 2 nie mówi już o plikach cookies.",
  ],
  link: "/plik/polityka_prywatnosci",
  area: "public",
} satisfies QaItem;
