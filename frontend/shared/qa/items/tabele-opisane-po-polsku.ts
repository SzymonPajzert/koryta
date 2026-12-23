import type { QaItem } from "../../qa";

export default {
  id: "tabele-opisane-po-polsku",
  title: "Strony tabel opisane po polsku",
  description:
    "Pod tabelami było „1-10 of 4717”, a czytniki ekranu słyszały „Next page”. Teraz jest „1-10 z 4717” i „Następna strona”.",
  steps: ["Pod tabelą numery wierszy są po polsku, tak samo na /zrodla."],
  link: "/eksploruj/tabela",
  area: "public",
} satisfies QaItem;
