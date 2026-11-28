import type { QaItem } from "../../qa";

export default {
  id: "wyszukiwarka-gdy-nic-nie-znalazla",
  title: "Wyszukiwarka mówi, gdy nic nie znalazła",
  description:
    "Pusty wynik pokazuje „Nie znaleziono w bazie”, zdanie o tym, czym jest spis, „Lista osób” i podobnie zapisane spółki lub miejsca.",
  steps: [
    "Wylogowany, wpisz nazwisko, którego nie ma w bazie: na górze jest „Nie znaleziono w bazie”, pod nim zdanie z (i), „Lista osób” i wiersze „Dodaj”.",
    "Wpisz „polska spółga”: pod „Nie znaleziono w bazie” jest POLSKA SPÓŁKA GAZOWNICTWA.",
    "Kliknij „Lista osób”: otwiera się tabela osób, a lista wyszukiwarki znika.",
    "Zalogowany, wpisz to samo nazwisko: na górze są wiersze „Dodaj”, bez zdania.",
  ],
  link: "/",
  area: "public",
} satisfies QaItem;
