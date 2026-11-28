import type { QaItem } from "../../qa";

export const order = 312;

export default {
  id: "autograf-lzejsza-strona",
  title: "Wizualizacje na /eksploruj/autograf otwierają się szybciej",
  description:
    "Strona nie przesyła już listy wszystkich instytucji i regionów: ma około 80 kB zamiast 14 MB.",
  steps: [
    "Otwórz /eksploruj/autograf/partie-w-czasie: strona otwiera się od razu, także na telefonie.",
    "Przełącz na „Firmy wg powiązań politycznych”: firmy, nagłówek i filtry działają jak wcześniej, a liczba osób przy firmie prowadzi do tabeli.",
  ],
  link: "/eksploruj/autograf/partie-w-czasie",
  area: "public",
} satisfies QaItem;
