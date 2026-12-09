import type { QaItem } from "../../qa";

export default {
  id: "wycofana-strona-znika-po-szesciu-godzinach",
  title: "Strona wycofana z publikacji znika najpóźniej po sześciu godzinach",
  description:
    "Serwery, które miały wycofaną stronę w pamięci, podawały ją dalej aż do " +
    "restartu. Teraz najpóźniej po sześciu godzinach przestają ją podawać.",
  steps: [
    "Wycofaj z publikacji stronę osoby i po sześciu godzinach otwórz ją w oknie prywatnym: zamiast pełnej strony ma być „W trakcie weryfikacji”, także po kilku odświeżeniach.",
  ],
  area: "admin",
} satisfies QaItem;
