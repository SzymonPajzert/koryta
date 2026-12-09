import type { QaItem } from "../../qa";

export default {
  id: "menu-wyszukiwarki-nie-skacze",
  title: "Menu wyszukiwarki nie skacze",
  description:
    "Gdy przychodziły wyniki, menu na telefonie i niskim ekranie przesuwało się. Teraz zostaje pod polem.",
  steps: [
    "Na telefonie wpisz „Kowalski” w wyszukiwarkę: menu ma zostać pod polem, nad klawiaturą, a wiersze mają się przewijać.",
  ],
  link: "/",
  area: "public",
} satisfies QaItem;
