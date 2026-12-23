import type { QaItem } from "../../qa";

export default {
  id: "okres-mandatu",
  title: "Wygrana kandydatura pokazuje, jak długo trwał mandat",
  description:
    "Wygrana kandydatura ma okres jak praca: od wyborów do końca kadencji, a w tej kadencji „obecnie”. Kto oddał lub stracił mandat wcześniej, ma okres do tego dnia, a kto objął go z listy po kimś innym, od dnia objęcia. Gdy nikt nie podaje dnia końca, zostaje sam dzień wyborów.",
  steps: [
    "Na stronie Pawła Ściubisza wybory z 2024 r. mają „2024-04-07 - 2024-10-31”.",
    "Na stronie posła z tej kadencji wybory z 2023 r. mają „2023-10-15 - obecnie”, a z 2019 r. „2019-10-13 - 2023-11-12”.",
  ],
  link: "/osoba/pawel-sciubisz-Mp6hWmPdM6IyJjujIvbt",
  area: "public",
} satisfies QaItem;
