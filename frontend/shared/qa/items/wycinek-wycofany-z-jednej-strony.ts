import type { QaItem } from "../../qa";

export default {
  id: "wycinek-wycofany-z-jednej-strony",
  title: "Wycinek wycofuje się z jednej strony",
  description:
    "Oświadczenia imiennika nie dało się dotąd zdjąć ze strony. Teraz można, a na stronie, z której datą się zgadza, zostaje.",
  steps: [
    "Na /admin/oswiadczenia, w „Inna data niż na stronie”, rozwijaj pierwsze wiersze, aż trafisz na wycinek ze zdaniem „To wycinek innej strony: zgadza się z jej datą.”. Jedyny przycisk pod nim to „Wycofaj wycinek”. Nie wycofuj na próbę, działa od razu.",
  ],
  link: "/admin/oswiadczenia#inna-data",
  area: "admin",
} satisfies QaItem;
