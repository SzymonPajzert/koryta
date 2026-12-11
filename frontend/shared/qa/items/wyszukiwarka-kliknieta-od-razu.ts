import type { QaItem } from "../../qa";

export default {
  id: "wyszukiwarka-kliknieta-od-razu",
  title: "Wyszukiwarka działa od pierwszego kliknięcia",
  description:
    "Pole kliknięte, zanim strona się wczytała, nie pokazywało podpowiedzi i gubiło wpisany tekst. Teraz podpowiedzi są, a tekst zostaje.",
  steps: [
    "Odśwież stronę główną, od razu kliknij w wyszukiwarkę i wpisz nazwisko: tekst ma zostać, a pod nim mają się pojawić podpowiedzi. Najłatwiej na wolnym łączu.",
  ],
  link: "/",
  area: "public",
} satisfies QaItem;
