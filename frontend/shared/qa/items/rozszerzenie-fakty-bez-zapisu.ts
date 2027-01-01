import type { QaItem } from "../../qa";

export default {
  id: "rozszerzenie-fakty-bez-zapisu",
  title:
    "Rozszerzenie pokazuje fakty także z artykułu, którego nikt nie zapisał",
  description:
    "Większość artykułów przeczytał automat. Rozszerzenie pytało o ich fakty dopiero wtedy, gdy ktoś stronę zapisał.",
  steps: [
    "Kontem z uprawnieniem datascience pobierz aktualny folder extension i przeładuj rozszerzenie na chrome://extensions.",
    "Otwórz https://sztafeta.pl/2024/06/03/kto-zasiadzie-w-miejskich-komisjach-spor-o-komisje-rewizyjna i kliknij ikonę rozszerzenia - ma wypisać fakty z tej strony.",
  ],
  link: "/rozszerzenie",
  area: "admin",
} satisfies QaItem;
