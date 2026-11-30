import type { QaItem } from "../../qa";

export default {
  id: "miniatury-linkow-na-x",
  title: "Miniatury linków na X",
  description:
    "X nie pobierał miniatur mimo osobnej grupy w robots.txt, więc linki do osób, instytucji i „Partie w czasie” nie miały tam obrazka. Teraz robots.txt ich nie blokuje, a z wyszukiwarek trzyma je noindex.",
  steps: [
    "Otwórz /robots.txt: nie ma w nim „/_og”.",
    "Wklej na X (bez wysyłania) link do osoby z dopiskiem ?x=1: podgląd ma obrazek, nie sam tytuł.",
  ],
  link: "/robots.txt",
  area: "public",
} satisfies QaItem;
