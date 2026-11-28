import type { QaItem } from "../../qa";

export default {
  id: "wyszukiwarka-bez-formy-prawnej",
  title: "Wyszukiwarka pomija „S.A.” i „sp. z o.o.”",
  description:
    "Nazwy spółek są u nas zwykle bez formy prawnej, więc „huta łabędy s.a.” nie znajdowała nic.",
  steps: [
    "Wpisz w wyszukiwarkę „huta łabędy s.a.”: na liście jest HUTA ŁABĘDY.",
    "Wpisz „grupa przemysłowa baltic sp. z o.o.”: na liście jest GRUPA PRZEMYSŁOWA BALTIC.",
    "Wpisz „jan sa”: lista dalej pokazuje osoby o nazwisku na „Sa”.",
  ],
  link: "/",
  area: "public",
} satisfies QaItem;
