import type { QaItem } from "../../qa";

export default {
  id: "partia-przy-nazwisku-w-co-nowego",
  title: "Partia przy nazwisku w „Co nowego”",
  description:
    "Na kartach stanowisk na stronie głównej partia jest przy nazwisku, jak na stronie osoby. Znacznika „Instytucja publiczna” już tam nie ma.",
  steps: [
    "Otwórz stronę główną i przewiń do „Co nowego”.",
    "Znajdź osobę z partią: jej znacznik jest przy nazwisku, a pod firmą są tylko daty i branża.",
  ],
  link: "/",
  area: "public",
} satisfies QaItem;
