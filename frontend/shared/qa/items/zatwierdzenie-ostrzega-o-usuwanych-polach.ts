import type { QaItem } from "../../qa";

export default {
  id: "zatwierdzenie-ostrzega-o-usuwanych-polach",
  title: "Zatwierdzenie pyta, zanim usunie pola",
  description:
    "Zatwierdzenie starej propozycji kasowało pola, które doszły do wpisu później, np. datę urodzenia. Teraz najpierw wymienia je w oknie i czeka na potwierdzenie, także gdy wiersz już pokazuje usunięcie.",
  steps: [
    "Na /admin/rewizje/<id> osoby z datą urodzenia otwórz oczekującą wersję bez tej daty i kliknij „Zatwierdź”: okno ma wymienić datę urodzenia.",
    "Kliknij „Anuluj”: wpis i wersja zostają bez zmian.",
  ],
  link: "/admin/rewizje#kolejka",
  area: "admin",
} satisfies QaItem;
