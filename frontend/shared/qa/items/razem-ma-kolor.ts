import type { QaItem } from "../../qa";

export default {
  id: "razem-ma-kolor",
  title: "Razem ma swój kolor",
  description:
    "Razem jest bordowy jak na swoim logo: plakietka, kropka i legenda grafu. Mapa i wykresy partii pokażą go osobno po nocnym przeliczeniu.",
  steps: [
    "Otwórz /osoba/jacek-wezgraj-k4iTw02AOBKGtDCKrUJq - plakietka „Razem” jest bordowa z białym napisem, w grafie jego kropka też, a legenda wymienia Razem.",
    "Dzień po wdrożeniu: na mapie na stronie głównej Razem jest do wyboru w przełączniku partii.",
  ],
  link: "/osoba/jacek-wezgraj-k4iTw02AOBKGtDCKrUJq",
  area: "public",
} satisfies QaItem;
