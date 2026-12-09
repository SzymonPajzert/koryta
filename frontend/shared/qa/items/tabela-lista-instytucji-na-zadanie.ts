import type { QaItem } from "../../qa";

export default {
  id: "tabela-lista-instytucji-na-zadanie",
  title: "Tabela pobiera listę instytucji dopiero dla pola „Instytucje”",
  description:
    "Każde wejście na tabelę pobierało listę wszystkich instytucji (2 MB), choć wybiera je mało kto. " +
    "Teraz przychodzi po kliknięciu pola „Instytucje”.",
  steps: [
    "Otwórz tabelę, „Filtry”, „Więcej filtrów” i kliknij „Instytucje”: najpierw widać „Wczytuję instytucje”, potem listę.",
    "Otwórz „Eksploruj powiązania” ze strony instytucji: jej nazwa jest na pasku filtrów i w karcie pod tabelą.",
  ],
  link: "/eksploruj/tabela",
  area: "public",
} satisfies QaItem;
