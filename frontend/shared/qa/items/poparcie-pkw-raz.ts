import type { QaItem } from "../../qa";

export default {
  id: "poparcie-pkw-raz",
  title: "Poparcie z PKW bladym kolorem",
  description:
    "Własna partia ma pełny kolor, a ta, która tylko poparła kandydaturę, blady. Stowarzyszenie jest szare. Każda partia jest w wierszu raz, a opis strony w Google pomija tę z samego poparcia.",
  steps: [
    "Na stronie Barbary Kamińskiej PO ma pełny kolor, a PSL blady. Na telefonie dotknij PSL: powie, skąd jest.",
    "Kandydatura Pawła Długosza do sejmiku w 2024 ma Polskę 2050 raz, a Hanny Zdanowskiej na prezydenta w 2018 PO raz.",
    "Na stronie Witolda Duszyńskiego kandydatura do rady miasta w 2018 ma szare „Porozumienie Jarosława Gowina”.",
  ],
  link: "/osoba/9Wp0FozK4aiokVSnizop",
  area: "public",
  fixes: ["PyrBm0euRqfxwtvvke0y", "oZnzplLDwUko3XAm8nhO"],
} satisfies QaItem;
