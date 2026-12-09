import type { QaItem } from "../../qa";

export default {
  id: "wspolna-lista-daje-jedna-partie",
  title: "Wspólna lista daje jedną partię, gdy wiadomo którą",
  description:
    "Kandydat ze wspólnej listy, np. Trzeciej Drogi albo PO-PiS z 2002, ma tylko partię, którą wskazuje jego oświadczenie w PKW lub jego własne listy. Obie partie ma tylko wtedy, gdy nic nie wskazuje jednej.",
  steps: [
    "Otwórz /osoba/domicela-katarzyna-kopaczewska-HF8C0CrsS9s01oFFaVLN: przy nazwisku jest PO, nie ma PiS.",
    "Otwórz /osoba/miroslaw-szemla-E4FO1QwWfzuJJ4wVsmf4: jest PSL, nie ma Polski 2050.",
  ],
  link: "/osoba/domicela-katarzyna-kopaczewska-HF8C0CrsS9s01oFFaVLN",
  area: "public",
} satisfies QaItem;
