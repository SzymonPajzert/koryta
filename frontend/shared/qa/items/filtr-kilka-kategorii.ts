import type { QaItem } from "../../qa";

export default {
  id: "filtr-kilka-kategorii",
  title: "Filtr „Typ podmiotu” przyjmuje kilka kategorii",
  description:
    "Sektory się sumują, a „Skarb Państwa”, „W likwidacji” i „W upadłości” je zawężają: „Energetyka” i „Skarb Państwa” razem to spółki energetyczne z udziałem państwa. Wybór działa po zamknięciu listy.",
  steps: [
    "W tabeli otwórz „Filtry” i zaznacz „Energetyka” i „Koleje”. Po zamknięciu listy na pasku są dwa żetony, każdy ze swoją ikoną, a osób jest więcej niż przy jednym z nich.",
    "Dodaj „Skarb Państwa”: osób jest mniej. Krzyżyk na żetonie zdejmuje tylko tę jedną kategorię.",
    "To samo na /eksploruj/nowe.",
  ],
  link: "/eksploruj/tabela",
  area: "public",
} satisfies QaItem;
