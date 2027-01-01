import type { QaItem } from "../../qa";

export default {
  id: "jeden-naglowek-i-powiaty-obok-mapy",
  title: "Strona główna: nowy nagłówek i powiaty obok mapy",
  description:
    "Nagłówek to jedno zdanie, z wyszukiwarką tuż pod nim, a mapa zaczyna się wyżej. Obok mapy jest dziesięć powiatów z największą liczbą osób, na telefonie pięć pod mapą. Staż osób z powiatu jest w pełnych latach.",
  steps: [
    "Otwórz stronę główną na mapie: nagłówek to „Sprawdzamy, którymi stanowiskami w publicznych spółkach podzielili się politycy”.",
    "Obok mapy kliknij „Kraków”: na mapie dostaje obrys, a w miejscu listy są jego osoby, jak po kliknięciu na mapie.",
    "Kliknij ✕ przy nazwie: wraca lista powiatów.",
    "Kliknij „PiS” nad mapą: lista liczy osoby z tą partią.",
  ],
  link: "/?widok=mapa",
  area: "public",
} satisfies QaItem;
