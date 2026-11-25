import type { QaItem } from "../../qa";

export default {
  id: "mail-potwierdzajacy-adres-po-polsku",
  title: "Mail z linkiem potwierdzającym adres przychodzi od koryta.pl",
  description:
    "Mail wysyłany po założeniu konta, po „tak” na pytanie o newsletter i przyciskami na /login i /profil przychodzi od koryta.pl, jak newsletter, a nie od Firebase, więc rzadziej trafia do spamu. Jest po polsku, a strona, którą otwiera link, ma przycisk powrotu na /profil.",
  steps: [
    "Załóż konto na /login na nowy adres: przychodzi mail „Potwierdź adres e-mail na koryta.pl” od koryta.pl.",
    "Zaraz potem kliknij na /profil „Wyślij email weryfikacyjny”: strona mówi, że link już wysłaliśmy.",
    "Kliknij link w mailu: adres jest potwierdzony, a przycisk na tej stronie prowadzi na /profil.",
  ],
  link: "/login",
  area: "contributor",
} satisfies QaItem;
