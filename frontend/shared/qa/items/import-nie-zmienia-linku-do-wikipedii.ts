import type { QaItem } from "../../qa";

export default {
  id: "import-nie-zmienia-linku-do-wikipedii",
  title: "Import nie zmienia linku do Wikipedii poprawionego ręcznie",
  description:
    "Link do Wikipedii, który ktoś poprawił albo usunął na stronie osoby lub firmy, zostaje taki po imporcie.",
  steps: [
    "Popraw link do Wikipedii na stronie osoby przez „Zaproponuj zmianę”, zatwierdź zmianę i kliknij „Wyślij dane tej osoby”. Po wysyłce odśwież stronę - link ma zostać Twój.",
  ],
  area: "admin",
} satisfies QaItem;
