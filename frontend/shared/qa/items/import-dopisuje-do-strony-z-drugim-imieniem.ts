import type { QaItem } from "../../qa";

export default {
  id: "import-dopisuje-do-strony-z-drugim-imieniem",
  title: "Import nie zakłada drugiej strony osobie z drugim imieniem",
  description:
    "Obok strony z drugim imieniem, bez linku do rejestr.io i daty urodzenia, import zakładał szkic bez drugiego imienia z tymi samymi posadami. Teraz dopisuje dane do niej, gdy ma już jedną z tych posad: ta sama spółka, funkcja i dzień początku. Partii nie dopisuje: dodaje je zatwierdzona kandydatura. Gdy pasują dwie takie strony, noc wstrzymuje tę osobę.",
  steps: [
    "Rano po nocy otwórz /admin/procesy i rozwiń „Import osób na stronę” - ostatnie uruchomienie nie zatrzymało się z powodem „utworzył stronę dla osoby, która już ma stronę”.",
  ],
  link: "/admin/procesy",
  area: "admin",
} satisfies QaItem;
