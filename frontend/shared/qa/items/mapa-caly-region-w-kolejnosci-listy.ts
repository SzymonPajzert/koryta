import type { QaItem } from "../../qa";

export default {
  id: "mapa-caly-region-w-kolejnosci-listy",
  title: "„Zobacz cały region” zaczyna się od tych samych osób co lista",
  description:
    "Lista obok mapy zaczyna się od osób z największą liczbą lat pracy, a tabela pod „Zobacz cały region” miała przypadkową kolejność. Teraz obie są w tej samej.",
  steps: [
    "Na mapie na stronie głównej kliknij powiat, a pod listą „Zobacz cały region”: tabela zaczyna się od tych samych osób.",
  ],
  link: "/?widok=mapa",
  area: "public",
} satisfies QaItem;
