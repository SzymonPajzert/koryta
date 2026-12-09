import type { QaItem } from "../../qa";

export default {
  id: "poparcie-pkw-raz",
  title: "Poparcie z PKW pokazane raz",
  description:
    "Kandydatura nie powtarza partii z listy jako poparcia, a poparcie z grupy „Inne” ma swoją nazwę. Opis strony w Google pomija partię znaną tylko z poparcia.",
  steps: [
    "Na stronie Pawła Długosza kandydatura do sejmiku w 2024 ma Polskę 2050 raz.",
    "Na stronie Witolda Duszyńskiego kandydatura do rady miasta w 2018 ma „poparcie Porozumienie Jarosława Gowina”.",
  ],
  link: "/osoba/JCvnDv8OcxcDsOaJyAee",
  area: "public",
  fixes: ["PyrBm0euRqfxwtvvke0y", "oZnzplLDwUko3XAm8nhO"],
} satisfies QaItem;
