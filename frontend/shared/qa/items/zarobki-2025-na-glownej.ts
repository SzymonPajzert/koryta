import type { QaItem } from "../../qa";

export default {
  id: "zarobki-2025-na-glownej",
  title: "Ile politycy zarobili w 2025 roku w SSP",
  description:
    "Nowa zakładka „Zarobki” na stronie głównej, otwarta na start: ile w 2025 roku zarobili ludzie partii koalicji w spółkach z udziałem państwa. Każda kwota z dokumentu otwiera wycinek dokumentu i link do niego.",
  steps: [
    "Otwórz stronę główną: pod wyszukiwarką otwarta zakładka „Zarobki” z sumą, mozaiką osób (na telefonie paskiem partii) i tabelą partii.",
    "Kliknij nazwisko w „Najwięcej zarobili” albo, na komputerze, pole w mozaice: z dołu wysuwa się karta osoby z kwotą, dokumentem i „Zobacz profil”.",
    "Kliknij „Dokument” przy kwocie na liście: rozwija się wycinek z zaznaczoną kwotą i „Otwórz dokument”.",
    "Wpisz nazwisko lub spółkę w wyszukiwarkę nad listą albo kliknij partię: lista rozwija się z wynikami.",
  ],
  link: "/",
  area: "public",
} satisfies QaItem;
