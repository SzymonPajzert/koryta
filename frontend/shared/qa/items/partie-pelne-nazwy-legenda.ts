import type { QaItem } from "../../qa";

export default {
  id: "partie-pelne-nazwy-legenda",
  title:
    "Partie mają pełne nazwy i legendę, a firmy w tabeli pełne nazwy bez dymków",
  description:
    "Nad tabelą w /eksploruj/tabela i /eksploruj/nowe jest legenda: skrót partii i jej pełna nazwa, oraz wyjaśnienie, co znaczy wypełniona firma i „grupa”. Czytnik ekranu odczytuje pełną nazwę partii zamiast skrótu. Polska 2050 i Bezpartyjni Samorządowcy mają w etykiecie krótkie formy (PL2050, BS). Nazwy firm w wierszu nie są już ucinane wielokropkiem, tylko zawijane, więc nie trzeba najeżdżać, żeby je przeczytać.",
  steps: [
    "Otwórz /eksploruj/tabela?teryt=0206: nad tabelą jest linijka „Partie:” z pełnymi nazwami partii z tej strony.",
    "Sprawdź, że długie nazwy firm w kolumnie „Firmy” są w całości, w razie potrzeby w dwóch linijkach.",
    "Najedź na etykietę partii przy nazwisku: dymek podaje pełną nazwę.",
    "Otwórz /eksploruj/nowe: ta sama legenda jest nad wierszem osoby.",
  ],
  link: "/eksploruj/tabela?teryt=0206",
  area: "public",
} satisfies QaItem;
