import type { QaItem } from "../../qa";

export default {
  id: "graf-instytucji-bez-osob",
  title: "Graf instytucji, w której nikogo nie znamy",
  description:
    "Na stronie takiej instytucji graf pokazywał samą siedzibę. Teraz jest na nim ona sama i jej otoczenie: właściciele, spółki zależne i siedziba.",
  steps: [
    "Otwórz stronę „Polania w likwidacji”: na grafie jest spółka, jej trzej właściciele i Powiat gnieźnieński.",
    "Kliknij „2 kroki”: dochodzi człowiek z Protektora, a spółka i jej właściciele zostają. Kliknij go i „Rozwiń”: dalej tam są.",
  ],
  link: "/instytucja/polania-w-likwidacji-gniezno-Mkq6uvKB5NS127BwOFfZ",
  area: "public",
} satisfies QaItem;
