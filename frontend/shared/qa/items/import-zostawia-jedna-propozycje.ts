import type { QaItem } from "../../qa";

export default {
  id: "import-zostawia-jedna-propozycje",
  title: "Import zostawia jedną propozycję na kandydaturę",
  description:
    "Gdy import proponuje zmianę kandydatury, jego starsza propozycja do niej jest odrzucana. Propozycje od ludzi zostają.",
  steps: [
    "Na stronie Huberta Papaja kliknij „Wyślij dane tej osoby” i poczekaj na koniec przebiegu.",
    "Na /admin/rewizje/jzPDzeNZMhPFPD2DH0ut, w „Powiązaniach”, jego kandydatury na prezydenta Jeleniej Góry z 2018 i 2024 mają mieć po jednej oczekującej propozycji. Starsza, z „Samorząd”, ma być odrzucona.",
  ],
  link: "/admin/rewizje/jzPDzeNZMhPFPD2DH0ut",
  area: "admin",
} satisfies QaItem;
