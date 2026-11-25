import type { QaItem } from "../../qa";

export default {
  id: "mail-potwierdzajacy-adres-po-polsku",
  title: "Mail z linkiem potwierdzającym adres jest po polsku",
  description:
    "Mail wysyłany po założeniu konta, po „tak” na pytanie o newsletter i przyciskiem na /profil jest po polsku. Strona, którą otwiera link, ma przycisk powrotu na /profil.",
  steps: [
    "Załóż konto na /login na nowy adres: przychodzi mail po polsku.",
    "Kliknij link w mailu: adres jest potwierdzony, a przycisk na tej stronie prowadzi na /profil.",
  ],
  link: "/login",
  area: "contributor",
} satisfies QaItem;
