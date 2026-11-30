import type { QaItem } from "../../qa";

export default {
  id: "glosy-notatki-profil-przez-api",
  title: "Głosy, notatki, profil i oceny QA zapisują się przez serwer",
  description:
    "Przeglądarka nie pisze już sama do bazy: głos, notatka, ustawienia na /profil i ocena na /qa idą przez serwer, który pilnuje tych samych zasad co dotąd (jeden głos na osobę, wartości od -5 do 5, notatkę zmienia tylko autor). Wygląd się nie zmienia; liczniki i strzałki mają działać jak wcześniej.",
  steps: [
    "Zaloguj się, otwórz osobę w /eksploruj/nowe i kliknij strzałkę głosu: liczba zmienia się od razu i zostaje po odświeżeniu strony.",
    "Na stronie osoby dodaj notatkę ze źródłem i zapisz: po odświeżeniu notatka jest na miejscu.",
    "Na /profil przełącz „Pokaż moją nazwę w statystykach i w aktywności” i jedno powiadomienie: po odświeżeniu przełączniki są tak, jak je zostawiłeś.",
    "Na /qa oceń dowolny wpis: po odświeżeniu ocena jest zapisana.",
  ],
  link: "/profil",
  area: "contributor",
} satisfies QaItem;
