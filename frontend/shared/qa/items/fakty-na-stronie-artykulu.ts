import type { QaItem } from "../../qa";

export default {
  id: "fakty-na-stronie-artykulu",
  title: "Strona artykułu pokazuje fakty mimo inaczej zapisanego adresu",
  description:
    "Na ponad 60 stronach brakowało faktów, które przyszły z inaczej zapisanym adresem, na przykład bez https://. Pięć artykułów bez adresu pokazywało cudze fakty.",
  steps: [
    "Zalogowany otwórz artykuł z linku i rozwiń „Wydobyte fakty” - ma ich być kilkanaście, a nie 0.",
  ],
  link: "/artykul/psl-bierze-agencje-rolne-lada-dzien-poleca-glowy-dyrektorow-PcSEPZJjXWvxLB8jgvfh",
  area: "contributor",
} satisfies QaItem;
