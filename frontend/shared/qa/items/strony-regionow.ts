import type { QaItem } from "../../qa";

export default {
  id: "strony-regionow",
  title: "Każda gmina, powiat i województwo ma swoją stronę",
  description:
    "Adres regionu przerzucał do tabeli, a Kraków miał osobną stronę. Teraz każdy otwiera taką samą: gdzie region leży, jego spółki, osoby ze stanowiskiem w nich i regiony w środku.",
  steps: [
    "Na stronie spółki kliknij gminę na liście „Właściciele” - ma się otworzyć strona gminy, a nie tabela.",
    "Kliknij powiat pod nazwą gminy - na jego stronie mają być spółki, osoby i gminy, a „Wszystkie osoby” ma otworzyć tabelę z tym powiatem.",
    "Wejdź na /region/gmina-zaleszany-teryt1818062 - gmina, o której nic jeszcze nie mamy, też ma stronę i odsyła do powiatu.",
    "Wejdź na /region/krakow-teryt1261 - Kraków ma taką samą stronę jak Gdańsk (/region/gdansk-teryt2261).",
    "W tabeli wybierz region - obok przycisku „Zrzutka” ma być samo „Wesprzyj projekt na zrzutce.”",
  ],
  link: "/region/powiat-wejherowski-teryt2215",
  area: "public",
} satisfies QaItem;
