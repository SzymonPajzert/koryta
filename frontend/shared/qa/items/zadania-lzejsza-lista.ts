import type { QaItem } from "../../qa";

export default {
  id: "zadania-lzejsza-lista",
  title: "Zadania: lista otwiera się szybciej",
  description:
    "Strona pobiera samą listę, a treść i historię zadania dopiero, gdy je otworzysz. Stronę widzi tylko właściciel serwisu.",
  steps: [
    "Na /admin/zadania otwórz zadanie, na liście i na mapie - zaraz ma się pokazać jego treść i historia, a „Edytuj” i „Kopiuj dla czatu” mają działać jak wcześniej.",
    "Wyszukaj słowo, które pada tylko w treści zamkniętego zadania - ma się znaleźć wśród zamkniętych.",
  ],
  link: "/admin/zadania",
  area: "admin",
} satisfies QaItem;
