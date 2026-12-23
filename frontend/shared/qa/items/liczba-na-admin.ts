import type { QaItem } from "../../qa";

export default {
  id: "liczba-na-admin",
  title: "Przy „Admin” na pasku jest liczba tego, co czeka",
  description:
    "To propozycje i zgłoszenia od innych, na które nikt jeszcze nie odpowiedział, bez propozycji i zgłoszeń właściciela serwisu.",
  steps: [
    "Najedź na „Admin”, a na telefonie otwórz to menu - liczby propozycji i zgłoszeń mają razem dać liczbę na pasku.",
  ],
  link: "/admin",
  area: "admin",
} satisfies QaItem;
