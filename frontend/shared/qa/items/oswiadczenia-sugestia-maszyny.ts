import type { QaItem } from "../../qa";

export default {
  id: "oswiadczenia-sugestia-maszyny",
  title: "Pole uznane za puste albo zamazane trafia do czytelników z sugestią",
  description:
    "Wycinek, w którym automat uznał pole daty za puste albo zakryte, nie jest już odrzucany: idzie do czytelników jak każdy inny, a w panelu oświadczeń przy wierszu widać „Sugestia maszyny”. Detektory mylą się w obie strony, np. wpisana data nad linią wyglądała dla nich jak biały prostokąt.",
  steps: [
    "Po nocnym przebiegu oświadczeń otwórz /admin/oswiadczenia i rozwiń wiersz wycinka z pustym albo zakrytym polem daty: przy faktach jest „Sugestia maszyny: pole wygląda na puste” albo „…na zamazane”.",
    "Na /oswiadczenia taki wycinek pojawia się czytelnikom do odczytu, tak jak pozostałe.",
  ],
  link: "/admin/oswiadczenia",
  area: "admin",
} satisfies QaItem;
