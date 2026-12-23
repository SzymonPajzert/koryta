import type { QaItem } from "../../qa";

export default {
  id: "procesy-noc-miejsce-na-dysku",
  title: "Procesy: ile miejsca na dysku ma noc",
  description:
    "Przy każdej nocy widać, ile GB jest wolnych na dysku jej maszyny. Poniżej 5 GB noc nie rusza. Noc, która nie ruszyła, zostawia „Błąd” z powodem.",
  steps: [
    "Otwórz /admin/procesy i rozwiń „Noc na maszynie koryta-nightly”: przy ostatniej nocy jest „wolnych GB na dysku”.",
  ],
  link: "/admin/procesy",
  area: "admin",
} satisfies QaItem;
