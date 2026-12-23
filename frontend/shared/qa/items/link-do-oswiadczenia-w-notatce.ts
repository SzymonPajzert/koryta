import type { QaItem } from "../../qa";

export default {
  id: "link-do-oswiadczenia-w-notatce",
  title: "Link do oświadczenia trafia do Twojej notatki",
  description:
    "Link podany w ramce „Nie mamy oświadczenia majątkowego” zapisuje się w Twojej notatce o tej osobie. W ramce widać go jak dotąd.",
  steps: [
    "Na stronie nieopublikowanej osoby z tą ramką wklej link i kliknij „Dodaj”: jest w ramce jako dodany dziś przez Ciebie, a niżej, w sekcji „Notatki”, jako „Oświadczenie majątkowe”.",
    "W „Notatkach” kliknij „Edytuj”, nie zapisuj, podaj w ramce drugi link i dopiero wtedy zapisz notatkę: są w niej oba.",
    "Usuń jeden z nich z notatki: znika też z ramki.",
  ],
  area: "contributor",
} satisfies QaItem;
