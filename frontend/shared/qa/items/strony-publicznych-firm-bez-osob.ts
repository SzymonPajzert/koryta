import type { QaItem } from "../../qa";

export default {
  id: "strony-publicznych-firm-bez-osob",
  title: "Publiczne firmy bez osób też mają strony",
  description:
    "Firma dostawała stronę dopiero z pierwszą wysłaną osobą, więc wyszukiwarka nie znajdowała publicznych spółek i instytutów, których ludzi jeszcze nie mamy. Teraz stronę ma każda taka firma z rejestru, poza wykreślonymi i SPZOZ.",
  steps: [
    "Wpisz w wyszukiwarkę „Wojskowy Instytut Łączności” - ma się pojawić jego strona.",
    "Otwórz ją - ma numer KRS, siedzibę i „Instytucja publiczna”, a osób jeszcze nie.",
  ],
  area: "public",
} satisfies QaItem;
