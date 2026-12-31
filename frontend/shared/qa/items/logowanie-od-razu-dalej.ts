import type { QaItem } from "../../qa";

export default {
  id: "logowanie-od-razu-dalej",
  title: "Po zalogowaniu od razu dalej",
  description:
    "Po zalogowaniu na /login od razu otwiera się strona, na którą ktoś chciał wejść, a nie dopiero po pięciu sekundach. Powitanie z odliczaniem zostaje dla nowych kont i niepotwierdzonych adresów e-mail.",
  steps: [
    "Wyloguj się, wejdź na /login?redirect=%2Fo-nas i zaloguj się na konto z potwierdzonym adresem: od razu otwiera się „O nas”.",
  ],
  link: "/login?redirect=%2Fo-nas",
  area: "contributor",
} satisfies QaItem;
