import type { QaItem } from "../../qa";

export default {
  id: "admin-zmiana-od-razu",
  title: "Zmiana admina wchodzi od razu",
  description:
    "Admin nie zatwierdza już własnej propozycji: poprawione dane osoby albo " +
    "spółki są na stronie od razu, a w historii zmian zostają jako " +
    "zatwierdzone.",
  steps: [
    "Jako admin otwórz na komputerze stronę osoby i kliknij ołówek. Okno ma tytuł „Edytuj wpis”, mówi, że zmiana wchodzi od razu, a przycisk to „Zapisz zmianę”.",
    "Zmień np. wykształcenie i zapisz. Strona ma od razu pokazać nową wartość, bez podglądu propozycji.",
    "Kliknij „Rewizje”: ta zmiana ma być na liście jako zatwierdzona.",
    "To samo na stronie spółki („Zaproponuj zmianę”) i w panelu bocznym /eksploruj/tabela, który po zapisie ma pokazać nowe dane.",
    "Jako zwykły użytkownik to samo okno dalej proponuje zmianę, która czeka na zatwierdzenie.",
  ],
  area: "admin",
} satisfies QaItem;
