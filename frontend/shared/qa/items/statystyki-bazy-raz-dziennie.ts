import type { QaItem } from "../../qa";

export default {
  id: "statystyki-bazy-raz-dziennie",
  title: "Statystyki bazy liczone raz dziennie",
  description:
    "Liczby na /eksploruj i /eksploruj/statystyki odświeżają się raz dziennie, a nie co sześć godzin.",
  steps: [
    "Wejdź na /eksploruj. Pod kafelkami jest data stanu bazy i „Odświeżamy je raz dziennie.”",
    "Wejdź na /eksploruj/statystyki. Liczba osób jest taka sama.",
  ],
  link: "/eksploruj",
  area: "public",
} satisfies QaItem;
