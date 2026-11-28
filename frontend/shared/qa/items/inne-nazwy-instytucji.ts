import type { QaItem } from "../../qa";

export default {
  id: "inne-nazwy-instytucji",
  title: "Wyszukiwarka zna inne nazwy instytucji, np. „PGE GiEK”",
  description:
    "Instytucja ma pole „Inne nazwy”: skróty i nazwy potoczne, których nie ma w nazwie z KRS. Wyszukiwarka znajduje ją po nich, a gdy wpisano całą taką nazwę, pokazuje ją na górze.",
  steps: [
    "Wpisz w wyszukiwarkę „pge giek”: na górze jest PGE GÓRNICTWO I ENERGETYKA KONWENCJONALNA, a pod nazwą „PGE GiEK”.",
    "Wpisz „pge”: na górze dalej jest PGE POLSKA GRUPA ENERGETYCZNA.",
    "Otwórz stronę PGE GiEK: pod nazwą jest „Inne nazwy: PGE GiEK, GiEK”.",
    "Zaloguj się, na stronie instytucji kliknij „Zaproponuj zmianę” i wpisz nazwę w „Inne nazwy”. Enter albo przecinek zamienia ją w etykietę.",
  ],
  link: "/",
  area: "public",
} satisfies QaItem;
