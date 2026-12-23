import type { QaItem } from "../../qa";

export default {
  id: "zmiany-na-stanowisku-po-wczytaniu",
  title: "Zmiany na stanowisku po kliknięciu",
  description:
    "Na stronie osoby „Zmiany na stanowisku” są zwinięte i otwiera je przycisk „Pokaż zmiany”. Wiersze „Historii powiązań” nie mają już „Wcześniej:”.",
  steps: [
    "Otwórz stronę osoby: pod „Historią powiązań” jest przycisk „Pokaż zmiany”, a przy wierszach nie ma „Wcześniej:”.",
    "Kliknij „Pokaż zmiany”: pojawia się, kto zajmował te stanowiska przed tą osobą i po niej.",
  ],
  link: "/osoba/marzena-slomka-a8sCGsKrCC6OyVDmkOeg",
  area: "public",
} satisfies QaItem;
