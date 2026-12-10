import type { QaItem } from "../../qa";

export default {
  id: "koniec-mandatu",
  title: "Kandydatura mówi, kiedy skończył się mandat",
  description:
    "Kto oddał lub stracił mandat przed końcem kadencji, ma przy kandydaturze dzień i powód, a „Wybrany” jest szare. Kto objął mandat z listy po kimś innym, ma dzień objęcia. Dane KBW przychodzą przez kilka nocy po wdrożeniu.",
  steps: [
    "Na stronie Pawła Ściubisza przy wyborach z 2024 r. jest „Mandat do 2024-10-31” i powód.",
    "Wpisz jego nazwisko w wyszukiwarce: pod nim jest obecna funkcja, nie rada z 2024 r.",
    "Na stronie Marcina Kierwińskiego przy wyborach do Sejmu z 2023 r. jest „Mandat do 2024-06-10”.",
    "Po zalogowaniu kliknij ołówek przy wygranej kandydaturze: w „Mandat do” i „Powód” dopiszesz też odwołanie wójta.",
  ],
  link: "/osoba/pawel-sciubisz-Mp6hWmPdM6IyJjujIvbt",
  area: "public",
} satisfies QaItem;
