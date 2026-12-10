import type { QaItem } from "../../qa";

export default {
  id: "procesy-noc-od-0215",
  title: "Procesy: noc rusza o 02:15",
  description:
    "Noc rusza, gdy tylko maszyna się włączy, kwadrans wcześniej. Po wysyłce osób na żądanie maszyna wyłącza się po 3 minutach, nie po 10.",
  steps: [
    "Otwórz /admin/procesy: przy „Bezpłatne pobieranie KRS” jest „następne:” z 02:15.",
  ],
  link: "/admin/procesy",
  area: "admin",
} satisfies QaItem;
