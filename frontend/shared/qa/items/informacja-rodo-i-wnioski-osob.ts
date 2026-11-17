import type { QaItem } from "../../qa";

export default {
  id: "informacja-rodo-i-wnioski-osob",
  title: "Informacja RODO i wnioski od osób, które opisujemy",
  description:
    "Osoba, którą opisujemy, czyta na /rodo, skąd mamy jej dane, i składa tam wniosek o poprawkę, sprzeciw, usunięcie albo kopię danych. Wniosek trafia do panelu z terminem odpowiedzi.",
  steps: [
    "Na końcu strony dowolnej osoby jest „Jesteś tą osobą? Poproś o poprawkę lub zgłoś sprzeciw”. Link otwiera /rodo z tą osobą w formularzu.",
    "Na telefonie przewiń stronę osoby do końca: przycisk „Zgłoś” nie zasłania tego linku.",
    "Na stronie osoby kliknij „Zgłoś”: nad rodzajami jest „Piszesz o sobie? Złóż wniosek RODO”. Link otwiera /rodo z tą osobą.",
    "Kliknij „Zgłoś” na stronie spółki albo na /o-nas: jest ta sama linijka, a link otwiera /rodo bez osoby.",
    "W stopce, w „Informacjach prawnych”, jest „Informacja RODO”.",
    "Na /rodo wybierz rodzaj i wpisz treść, ale nie wysyłaj: bez adresu e-mail przycisk „Wyślij wniosek” jest wyłączony.",
  ],
  link: "/rodo",
  area: "public",
} satisfies QaItem;
