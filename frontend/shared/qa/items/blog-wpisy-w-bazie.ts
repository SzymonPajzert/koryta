import type { QaItem } from "../../qa";

export default {
  id: "blog-wpisy-w-bazie",
  title: "Wpisy na blog pisane na stronie",
  description:
    "Wpis pisze się i publikuje w /admin/blog, bez wdrożenia. Podgląd pokazuje go tak, jak zobaczą go czytelnicy.",
  steps: [
    "Otwórz /admin/blog i kliknij „Nowy wpis”.",
    "Wpisz tytuł, opis i treść: podgląd obok odświeża się sam, a błędy treści są nad nim.",
    "Kliknij „Zapisz”, potem „Opublikuj”: wpis jest na /blog i pod swoim adresem.",
    "„Wycofaj publikację” zdejmuje go z /blog.",
  ],
  link: "/admin/blog",
  area: "admin",
} satisfies QaItem;
