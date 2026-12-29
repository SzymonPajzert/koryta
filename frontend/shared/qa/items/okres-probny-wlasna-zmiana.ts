import type { QaItem } from "../../qa";

export default {
  id: "okres-probny-wlasna-zmiana",
  title: "Zmianę administratora na okresie próbnym zatwierdza ktoś inny",
  description:
    "Administrator na okresie próbnym proponuje zmianę strony i powiązania jak każdy, a zatwierdza ją inny administrator. Cudze propozycje zatwierdza jak dotąd.",
  steps: [
    "Na koncie na okresie próbnym zmień opis osoby - przycisk ma mówić „Zaproponuj”, a na stronie nic się nie zmienia.",
    "Zatwierdź tę propozycję z tego samego konta - ma odmówić, a z Twojego przejść.",
  ],
  area: "admin",
} satisfies QaItem;
