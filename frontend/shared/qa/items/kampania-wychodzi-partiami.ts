import type { QaItem } from "../../qa";

export default {
  id: "kampania-wychodzi-partiami",
  title: "Kampania wychodzi partiami, po 20 wiadomości na minutę",
  description:
    "Pilot wysłał 40 wiadomości naraz i Mailgun odrzucił 11 z nich. Teraz wiadomości kampanii czekają w kolejce i wychodzą po 20 co minutę, najwyżej 90 dziennie, a reszta następnego dnia.",
  steps: [
    "Na /admin/mailing wyślij kampanię do ponad 20 osób: zaraz po wysyłce wszyscy mają w kolumnie „Ta kampania” „W kolejce”.",
    "Odśwież stronę po minucie: 20 osób ma „Wysłano”, a po następnej minucie kolejne.",
  ],
  link: "/admin/mailing",
  area: "admin",
} satisfies QaItem;
