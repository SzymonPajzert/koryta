import type { QaItem } from "../../qa";

export default {
  id: "blog-i-mailing-edycja-albo-podglad",
  title: "Edycja albo podgląd",
  description:
    "W /admin/blog i /admin/mailing widać albo pola, albo podgląd, na każdym ekranie.",
  steps: [
    "Otwórz wpis w /admin/blog, zmień tytuł i kliknij „Podgląd” nad polami: wpis ma nowy tytuł.",
    "Kliknij „Edycja”: pola są takie, jak je zostawiono. „Zapisz” jest pod oboma widokami.",
    "To samo w /admin/mailing.",
  ],
  link: "/admin/blog",
  area: "admin",
} satisfies QaItem;
