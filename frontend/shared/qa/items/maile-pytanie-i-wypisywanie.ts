import type { QaItem } from "../../qa";

export default {
  id: "maile-pytanie-i-wypisywanie",
  title: "Maile od koryta.pl: pytanie o zgodę i wypisywanie się",
  description:
    "Zalogowanym osobom spoza zespołu pokazujemy raz pytanie, czy chcą dostawać od nas maile - o tym, gdzie potrzebna jest pomoc, i o nowo znalezionych osobach. Każdy taki mail ma link „Wypisz się”, a admini mogą w profilu wyłączyć wiadomości dla zespołu.",
  steps: [
    "Zaloguj się kontem bez uprawnień admina, które nigdy nie zmieniało ustawień newslettera - ma się pojawić „Chcesz dostawać nasz newsletter?”. Kliknij „Nie, dziękuję” - po ponownym zalogowaniu pytanie ma nie wrócić.",
    "Otwórz /profil - w karcie „Newsletter” oba tematy mają być wyłączone. Kontem admina zobaczysz tam też przełącznik „Wiadomości dla zespołu”.",
    "Otwórz link „Wypisz się” z maila od koryta.pl - strona ma zapytać, zanim cokolwiek zmieni, a po kliknięciu „Wypisz mnie” potwierdzić, że Cię wypisała.",
  ],
  link: "/profil",
  area: "contributor",
} satisfies QaItem;
