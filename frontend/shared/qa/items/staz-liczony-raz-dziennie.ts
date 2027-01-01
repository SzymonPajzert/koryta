import type { QaItem } from "../../qa";

export default {
  id: "staz-liczony-raz-dziennie",
  title: "Okrągłe staże liczone raz dziennie",
  description:
    "Karty okrągłego stażu liczyły się raz na dobę zamiast co godzinę. Już ich nie ma.",
  steps: ["Na stronie głównej w „Co nowego” nie ma kart stażu."],
  link: "/",
  area: "public",
} satisfies QaItem;
