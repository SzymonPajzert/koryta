import type { QaItem } from "../../qa";

export default {
  id: "rada-spoleczna-zamknietego-szpitala",
  title: "Rada społeczna zamkniętego szpitala też nie jest płatną posadą",
  description:
    "W szpitalu wykreślonym z rejestru członek rady ma teraz podpis „Rada Społeczna”, a jego miejsce nie liczy się jako płatna posada, tak jak w czynnym szpitalu. Zamknięty szpital publiczny jest też oznaczony jako publiczny.",
  steps: [
    "Kilka nocy po wdrożeniu otwórz stronę Zespołu Zakładów Opieki Zdrowotnej w Żywcu: członkowie rady mają mieć podpis „Rada Społeczna”.",
    "Otwórz stronę Szpitala Wojewódzkiego we Włocławku: pod nazwą ma być „Instytucja publiczna”.",
  ],
  link: "/instytucja/zespol-zakladow-opieki-zdrowotnej-w-zywcu-w-likwidacji-zywiec-MOFFfSSMjbGdZPPLA86V",
  area: "public",
} satisfies QaItem;
