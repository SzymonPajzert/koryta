import type { QaItem } from "../../qa";

export default {
  id: "okragly-staz-w-instytucjach-publicznych",
  title: "Okrągły staż w instytucjach publicznych",
  description:
    "Strona /eksploruj/staz pokazywała, komu w tym miesiącu mija okrągła liczba lat pracy w instytucjach publicznych. Już jej nie ma.",
  steps: ["Otwórz /eksploruj/staz: przenosi na /eksploruj."],
  link: "/eksploruj",
  area: "public",
} satisfies QaItem;
