import type { QaItem } from "../../qa";

export default {
  id: "usuniecie-czeka-na-administratora",
  title: "Usunięcie tematu, wzmianki albo źródła czeka na administratora",
  description:
    "To, co widać na stronie, zdejmuje od razu tylko administrator. Usunięcie od innej osoby jest propozycją, a strona się nie zmienia. Szkic usuwasz jak dotąd.",
  steps: [
    "Jako zwykły użytkownik otwórz artykuł i usuń opublikowaną osobę z „Wspomniane osoby i instytucje”: zostaje, a niżej jest „Usunięcie czeka na administratora.”.",
    "Otwórz „Źródła powiązania” przy opublikowanym powiązaniu i odepnij artykuł: zostaje, z tym samym zdaniem.",
    "Dodaj do artykułu osobę i usuń ją: znika od razu, bo to szkic.",
  ],
  area: "contributor",
} satisfies QaItem;
