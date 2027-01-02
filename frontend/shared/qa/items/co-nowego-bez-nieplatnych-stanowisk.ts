import type { QaItem } from "../../qa";

export default {
  id: "co-nowego-bez-nieplatnych-stanowisk",
  title: "W „Co nowego” nie ma stanowisk bez wynagrodzenia",
  description:
    "Miejsca w radach społecznych szpitali i tam, gdzie statut nikomu nie płaci, zniknęły z listy na stronie głównej. Na stronach osób i instytucji zostają.",
  steps: [
    "Na stronie głównej zjedź do „Co nowego” i kliknij „Pokaż więcej”: na żadnej karcie nie ma „Rada Społeczna”.",
  ],
  link: "/",
  area: "public",
} satisfies QaItem;
