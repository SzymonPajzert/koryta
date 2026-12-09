import type { QaItem } from "../../qa";

export default {
  id: "duzy-artykul-nie-zawiesza-strony",
  title: "Artykuł z setkami nazwisk nie zawiesza przeglądarki",
  description:
    "Graf na takiej stronie blokował ją na minuty. Teraz rysuje się po kliknięciu „Pokaż graf powiązań”.",
  steps: [
    "Otwórz „Listę wstydu Platformy Obywatelskiej” - strona ma się od razu dać przewijać i klikać.",
    "Kliknij „Pokaż graf powiązań” - graf ma się pojawić po kilku sekundach.",
  ],
  link: "/artykul/lista-wstydu-platformy-obywatelskiej-EgNya8pttH3eEI1TFLnY",
  area: "public",
} satisfies QaItem;
