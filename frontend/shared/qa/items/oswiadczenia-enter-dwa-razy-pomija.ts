import type { QaItem } from "../../qa";

export default {
  id: "oswiadczenia-enter-dwa-razy-pomija",
  title: "Enter w pustym polu daty pomija wycinek dopiero za drugim razem",
  description:
    "Pierwszy Enter w pustym polu daty na /oswiadczenia nie pomija już wycinka, tylko pokazuje obok etykiety „Enter jeszcze raz = pomiń”. Drugi Enter w ciągu dwóch sekund, bez wpisywania niczego pomiędzy, pomija wycinek. Przycisk „Pomiń” działa jak dotąd.",
  steps: [
    "Otwórz /oswiadczenia i przy pustym polu daty naciśnij Enter: wycinek zostaje, obok etykiety „Data urodzenia” widać „Enter jeszcze raz = pomiń”.",
    "Naciśnij Enter jeszcze raz w ciągu dwóch sekund: pojawia się następny wycinek.",
    "Naciśnij Enter, odczekaj ponad dwie sekundy i naciśnij znowu: podpowiedź znika, a drugi Enter znowu tylko ją pokazuje.",
  ],
  link: "/oswiadczenia",
  area: "public",
} satisfies QaItem;
