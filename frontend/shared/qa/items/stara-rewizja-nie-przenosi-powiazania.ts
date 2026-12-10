import type { QaItem } from "../../qa";

export default {
  id: "stara-rewizja-nie-przenosi-powiazania",
  title: "Zatwierdzenie starej rewizji nie przenosi powiązania",
  description:
    "Zatwierdzenie rewizji sprzed scalenia albo rozdzielenia stron cofało powiązanie na stronę, z której je przeniesiono. Teraz zostaje tam, gdzie jest.",
  steps: [
    "Na /admin/rewizje/<id> strony, z którą scalono inną, otwórz w „Powiązaniach” przeniesione powiązanie i zatwierdź rewizję sprzed scalenia: po odświeżeniu powiązanie ma dalej być na tej stronie.",
  ],
  link: "/admin/rewizje",
  area: "admin",
} satisfies QaItem;
