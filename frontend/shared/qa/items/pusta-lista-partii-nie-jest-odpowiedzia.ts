import type { QaItem } from "../../qa";

export default {
  id: "pusta-lista-partii-nie-jest-odpowiedzia",
  title: "Nieruszone pole partii nie znaczy „bez partii”",
  description:
    "Osoba dodana lub poprawiona bez ruszania partii dostawała pustą listę oznaczoną jako podana przez człowieka, więc import nie dopisywał jej partii z PKW. Teraz oznaczenie dostaje tylko lista z partią albo taka, z której ktoś usunął ostatnią.",
  steps: [
    "Zaproponuj dodanie osoby, nie ruszając pola partii, i otwórz /admin/rewizje/<id nowej strony> - w tabeli nie ma wiersza partiesSource.",
    "Zaproponuj zmianę osoby z partią i usuń ją z pola - w nowej rewizji partiesSource ma wartość „manual”.",
  ],
  area: "admin",
} satisfies QaItem;
