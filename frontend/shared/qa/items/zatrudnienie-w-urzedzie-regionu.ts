import type { QaItem } from "../../qa";

export default {
  id: "zatrudnienie-w-urzedzie-regionu",
  title:
    "Na stronie osoby można dodać stanowisko w urzędzie gminy, powiatu lub województwa",
  description:
    "Po wybraniu regionu w „Dodaj powiązanie” jest teraz, obok kandydowania, „pracował/a w urzędzie lub jednostce podległej”. Podpowiadamy urząd tego regionu z numerem REGON - przy powiecie także urzędy jego gmin - a jeśli nie ma go jeszcze w bazie, dodajemy go jako propozycję razem z powiązaniem.",
  steps: [
    "Na stronie osoby kliknij „Dodaj powiązanie”, wyszukaj „Gmina Wejherowo” i wybierz „pracował/a w urzędzie lub jednostce podległej” - ma się pokazać Urząd Miejski w Wejherowie z numerem REGON.",
    "Wpisz stanowisko, np. „zastępca prezydenta”, i zapisz - po odświeżeniu urząd ma być na liście powiązań tej osoby.",
    "Zamiast gminy wybierz „Powiat wejherowski” - pod starostwem mają być urzędy gmin tego powiatu, podpisane nazwą gminy.",
  ],
  area: "contributor",
  fixes: ["a4osK51MCaYodiebX6Fg"],
} satisfies QaItem;
