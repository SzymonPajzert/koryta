import type { QaItem } from "../../qa";

export default {
  id: "wykres-oswiadczen-do-30-listopada",
  title: "Wykres oświadczeń na stronie głównej kończy się 30 listopada",
  description:
    "Kilka osób opublikowanych pod koniec grudnia rozciągało wykres o miesiąc pustych dni. Teraz kończy się on 30 listopada, a wszystkie dni są na /oswiadczenia/postep.",
  steps: [
    "Na stronie głównej otwórz zakładkę „Oświadczenia”: ostatni dzień na wykresie to 30 listopada.",
  ],
  link: "/?widok=oswiadczenia",
  area: "public",
} satisfies QaItem;
