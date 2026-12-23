import type { QaItem } from "../../qa";

export default {
  id: "notatki-tylko-od-ludzi",
  title: "Notatki są tylko od ludzi",
  description:
    "Automat nie dopisuje już notatek o innej dacie urodzenia: te osoby są na liście „Inna data niż na stronie”, a stare notatki usuwa migracja. Szkic bez głosu i bez notatki od człowieka nie liczy się jako sprawdzony.",
  steps: [
    "Po uruchomieniu migracji: na /admin/notatki wyszukaj „Automatyczne porównanie” - nic nie ma, a na /admin czeka kilkadziesiąt notatek, nie 2600.",
    "Na /eksploruj/statystyki osób, które „ktoś już sprawdził”, jest o około 3 punkty procentowe mniej niż wcześniej.",
  ],
  link: "/admin/notatki",
  area: "admin",
} satisfies QaItem;
