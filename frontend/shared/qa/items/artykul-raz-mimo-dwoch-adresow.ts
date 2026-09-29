import type { QaItem } from "../../qa";

export default {
  id: "artykul-raz-mimo-dwoch-adresow",
  title: "Artykuł zapisany pod dwoma adresami jest na liście raz",
  description:
    "Lista artykułów na stronie osoby pokazywała dwa razy artykuł dodany raz z jego adresu, a raz ze strony z komentarzami pod nim. Teraz jest jedna karta, o ile oba wpisy mają ten sam tytuł.",
  steps: [
    "Na stronie Dariusza Bielskiego artykuł z iswinoujscie.pl o podziękowaniu wyborcom ma być wśród artykułów tylko raz.",
  ],
  link: "/osoba/dariusz-bielski-WQgJ49xVVGnKQnlCoDCK",
  area: "public",
} satisfies QaItem;
