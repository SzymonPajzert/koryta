import type { QaItem } from "../../qa";

export default {
  id: "udzial-i-dawny-wlasciciel",
  title: "„Udział” przy 10% i mniej, a dawny właściciel z rokiem",
  description:
    "Kto ma 10% spółki albo mniej, stoi na jej stronie pod „Udział”, a nie pod „Właściciele”. Spółka sprzedana przez instytucję publiczną pokazuje dawnego właściciela z rokiem wykreślenia, na przykład „do 2023”, i dalej nie jest publiczna.",
  steps: [
    "Kilka nocy po wdrożeniu otwórz stronę RAFAKO: Skarb Państwa ma być pod „Udział”.",
    "Otwórz stronę Unimot Terminale: we „Właścicielach” ma być ORLEN z dopiskiem „do 2023”, a pod nazwą dalej nie ma „Instytucja publiczna”.",
  ],
  link: "/instytucja/rafako-w-upadlosci-raciborz-xKcza484tgGh4JWgpovB",
  area: "public",
} satisfies QaItem;
