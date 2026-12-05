import type { QaItem } from "../../qa";

export default {
  id: "blog-grupa-osob",
  title: "Lista osób i ich powiązań we wpisie",
  description:
    "Wpis może pokazać grupę osób: przy każdej, ile osób jest z nią powiązanych, i najważniejsze powiązanie obok. Lista odświeża się sama.",
  steps: [
    "Otwórz wpis z listą osób.",
    "Kliknij liczbę przy osobie: rozwijają się pozostałe powiązania.",
    "Kliknij „i N osób bez znanych powiązań”: pokazują się ich nazwiska.",
    "Zalogowany widzi też szkice, oznaczone „szkic”.",
  ],
  link: "/blog",
  area: "public",
} satisfies QaItem;
