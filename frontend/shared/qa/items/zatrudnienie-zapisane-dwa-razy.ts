import type { QaItem } from "../../qa";

export default {
  id: "zatrudnienie-zapisane-dwa-razy",
  title: "„Obecny skład” bez osób, które już odeszły",
  description:
    "Starsze importy zapisywały jedno zatrudnienie dwa razy: raz z datą końca, raz bez. Zostaje zapis z datą, a import dopisuje koniec do każdej kopii.",
  steps: [
    "Po uruchomieniu migracji: w „Obecnym składzie” Zarządu Pałacu Kultury i Nauki nie ma osoby, która odeszła z rady nadzorczej 25.09.2026.",
  ],
  link: "/entity/place/57TBl8MXikZoeSVAzBOJ",
  area: "public",
} satisfies QaItem;
