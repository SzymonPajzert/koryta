import type { QaItem } from "../../qa";

export default {
  id: "scalona-strona-po-zalogowaniu",
  title: "Link do scalonej strony prowadzi do właściwej także po zalogowaniu",
  description:
    "Po scaleniu dwóch stron jednej osoby stary link pokazywał zalogowanym nieaktualną kopię.",
  steps: [
    "Zaloguj się i kliknij link przy tym wpisie: otwiera się strona „Marcin Piotr Kierwiński”, a adres zmienia się na jej własny.",
  ],
  link: "/osoba/8DJ3NbeAtnJ8PStVtzFk",
  area: "public",
} satisfies QaItem;
