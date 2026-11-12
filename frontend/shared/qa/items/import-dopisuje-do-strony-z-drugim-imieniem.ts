import type { QaItem } from "../../qa";

export default {
  id: "import-dopisuje-do-strony-z-drugim-imieniem",
  title: "Import nie zakłada drugiej strony osobie z drugim imieniem",
  description:
    "Obok strony z drugim imieniem, bez linku do rejestr.io i daty urodzenia, import zakładał szkic bez drugiego imienia z tymi samymi posadami. Teraz dopisuje dane do niej, gdy ma już jedną z tych posad: ta sama spółka, funkcja i dzień początku.",
  steps: [
    "Po nocy otwórz stronę osoby z drugim imieniem, która dostała link do rejestr.io - wyszukiwarka nie znajduje obok niej szkicu bez drugiego imienia.",
  ],
  area: "admin",
} satisfies QaItem;
