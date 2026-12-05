import type { QaItem } from "../../qa";

export default {
  id: "blog-grupa-w-edytorze",
  title: "Grupa osób w edytorze wpisu",
  description:
    "W /admin/blog panel „Grupa” dodaje i usuwa osoby wpisu, także wklejoną listą, i publikuje gotowe.",
  steps: [
    "Otwórz wpis w /admin/blog i przewiń do „Grupa”.",
    "Dodaj osobę z wyszukiwarki z etykietą, potem zmień etykietę kliknięciem.",
    "„Wklej listę”: jedna osoba w wierszu (adres strony albo id, po nim etykieta). Pod listą są wiersze, których nie odczytano.",
    "W podglądzie wpisu lista od razu pokazuje zmiany.",
  ],
  link: "/admin/blog",
  area: "admin",
} satisfies QaItem;
