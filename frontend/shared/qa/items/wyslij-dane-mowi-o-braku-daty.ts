import type { QaItem } from "../../qa";

export default {
  id: "wyslij-dane-mowi-o-braku-daty",
  title: "„Wyślij dane” mówi, że stronie brakuje daty urodzenia",
  description:
    "Gdy dane osoby czekały tylko na datę urodzenia na jej stronie, przebieg kończył się „w danych nie ma nikogo”. Teraz pisze, żeby dodać datę i wysłać jutro.",
  steps: [
    "Na stronie osoby bez daty urodzenia i bez rejestr.io kliknij „Wyślij dane tej osoby”. Jeśli mamy o niej dane, przebieg na /admin/procesy pisze o brakującej dacie.",
  ],
  link: "/admin/procesy",
  area: "admin",
} satisfies QaItem;
