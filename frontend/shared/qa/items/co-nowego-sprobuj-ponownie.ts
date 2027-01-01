import type { QaItem } from "../../qa";

export default {
  id: "co-nowego-sprobuj-ponownie",
  title: "„Co nowego” mówi, gdy nie uda się go pobrać",
  description:
    "Po nieudanym kliknięciu przycisk „Pokaż więcej” znikał bez słowa. Teraz można spróbować ponownie.",
  steps: [
    "Na stronie głównej zjedź do „Co nowego”, wyłącz internet i klikaj „Pokaż więcej”, aż zobaczysz „Nie udało się pobrać danych.” i przycisk „Spróbuj ponownie”.",
    "Włącz internet i kliknij „Spróbuj ponownie”: dochodzą kolejne stanowiska.",
  ],
  link: "/",
  area: "public",
} satisfies QaItem;
