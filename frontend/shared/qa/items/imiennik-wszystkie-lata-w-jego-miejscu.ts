import type { QaItem } from "../../qa";

export default {
  id: "imiennik-wszystkie-lata-w-jego-miejscu",
  title: "Automat usuwa kandydatury imiennika z jego miejsca ze wszystkich lat",
  description:
    "Gdy oświadczenie rozstrzyga kandydatury w dwóch miejscach naraz, automat usuwa kandydatury imiennika z jego miejsca także z lat bez sporu, z partią, którą dawały tylko one. Strony opublikowane wcześniej poprawia migracja.",
  steps: [
    "Otwórz /admin/rewizje/<id> osoby opublikowanej przez automat z usuniętą kandydaturą imiennika („Imiennik. Oświadczenie majątkowe tej osoby jest z innego miejsca”): każda kandydatura z tego miejsca, z każdego roku, ma stan „Usunięte”.",
    "Na stronie tej osoby nie ma partii, którą dawały tylko te kandydatury.",
  ],
  link: "/admin/oswiadczenia",
  area: "admin",
} satisfies QaItem;
