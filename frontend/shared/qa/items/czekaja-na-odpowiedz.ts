import type { QaItem } from "../../qa";

export default {
  id: "czekaja-na-odpowiedz",
  title: "Panel administracyjny: kto czeka na odpowiedź",
  description:
    "Na górze /admin jest lista osób, których propozycje i zgłoszenia czekają na decyzję, od najdłużej czekających. Własnych nikt na niej nie ma, a propozycji i zgłoszeń właściciela serwisu nie widzi nikt.",
  steps: [
    "Na /admin kliknij liczbę propozycji przy osobie - ma otworzyć się kolejka tylko z jej propozycjami.",
    "Kliknij liczbę zgłoszeń - na /admin/opinie mają zostać tylko jej zgłoszenia, a po zamknięciu „Tylko:” mają wrócić wszystkie.",
  ],
  link: "/admin",
  area: "admin",
} satisfies QaItem;
