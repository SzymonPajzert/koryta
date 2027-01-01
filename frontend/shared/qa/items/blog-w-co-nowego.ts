import type { QaItem } from "../../qa";

export default {
  id: "blog-w-co-nowego",
  title: "Wpisy z bloga w „Co nowego”",
  description:
    "Nowy wpis na blogu pojawia się na stronie głównej, między stanowiskami i stażami, na całą szerokość.",
  steps: [
    "Otwórz stronę główną i przewiń do „Co nowego”.",
    "Wpis ma kartę jak stanowiska obok. Obrazek, jeśli jest, stoi po lewej, a na telefonie nad tytułem.",
    "Kliknij wpis: otwiera się jego strona.",
  ],
  link: "/",
  area: "public",
} satisfies QaItem;
