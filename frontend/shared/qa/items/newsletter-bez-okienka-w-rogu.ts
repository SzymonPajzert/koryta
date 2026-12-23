import type { QaItem } from "../../qa";

export default {
  id: "newsletter-bez-okienka-w-rogu",
  title: "W rogu strony nie ma już pytania o newsletter",
  description:
    "O newsletter pytamy tylko po założeniu konta i po zalogowaniu. Zapis bez konta zostaje na stronie głównej.",
  steps: [
    "Załóż nowe konto, nie odpowiadaj na pytanie o newsletter i wejdź przez pasek adresu na inną stronę: w lewym dolnym rogu nie ma już tego pytania.",
  ],
  link: "/login?konto=nowe",
  area: "contributor",
} satisfies QaItem;
