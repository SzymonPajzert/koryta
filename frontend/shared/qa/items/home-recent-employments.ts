import type { QaItem } from "../../qa";

export default {
  id: "home-recent-employments",
  title: "Co nowego na stronie głównej",
  description:
    "Na dole strony głównej jest lista objętych stanowisk, od " +
    "najświeższego. „Pokaż więcej” dokłada następne, a kliknięcie kafelka " +
    "prowadzi do strony osoby, nie firmy.",
  steps: [
    "Wejdź na stronę główną i przewiń na sam dół, do sekcji „Co nowego”.",
    "Sprawdź daty na kafelkach - mają iść od najnowszej w dół, a nie w losowej kolejności.",
    "Porównaj daty na kafelkach: stanowisko wciąż zajmowane („obecnie”) ma mieć datę na zielono, zakończone - na szaro.",
    "Najedź myszą na kafelek - ma się delikatnie unieść, a strzałka po prawej zmienić kolor.",
    "Kliknij „Pokaż więcej” pod listą - ma dojść kolejna porcja.",
    "Kliknij kafelek z osobą - ma otworzyć jej stronę, a nie stronę instytucji.",
    "Zwęź okno do szerokości telefonu - kafelki mają ustawić się w jednej kolumnie zamiast dwóch.",
  ],
  link: "/",
  area: "public",
} satisfies QaItem;
