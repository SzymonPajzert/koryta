import type { QaItem } from "../../qa";

export default {
  id: "strona-glowna-osoby-i-instytucje",
  title: "Strona główna: osoby i instytucje na dole",
  description:
    "Pod „Co nowego” są trzy listy nazw: ostatnio dodane osoby, inne osoby i instytucje, a na telefonie same osoby. Zmieniają się co godzinę, żeby Google po kolei trafił na każdą stronę.",
  steps: [
    "Na stronie głównej przewiń pod „Co nowego” i kliknij kilka nazw: każda ma otworzyć swoją stronę.",
    "Zajrzyj po dwóch godzinach: nazwy mają być inne.",
  ],
  link: "/",
  area: "public",
} satisfies QaItem;
