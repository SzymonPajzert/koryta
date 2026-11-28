import type { QaItem } from "../../qa";

export default {
  id: "partia-glowna",
  title: "Partia główna: osoba z kilkoma partiami liczy się raz",
  description:
    "Osoba z kilkoma partiami ma partię główną: tę z najnowszego startu, który ją wskazuje. Wykresy, mapa, graf i listy liczą ją pod nią, a na jej stronie partia główna stoi pierwsza.",
  steps: [
    "Otwórz /eksploruj/autograf/partie-w-czasie: osoba z dwiema partiami nie dzieli się już na pół, jeśli ma partię główną.",
    "Otwórz stronę osoby, która startowała z list PiS, a potem Trzeciej Drogi: pierwsza stoi PSL.",
    "W tabeli, w wyszukiwarce i w „Obecnym składzie” spółki przy takiej osobie jest tylko partia główna.",
    "Partia, z którą ktoś jest powiązany przez inną osobę, np. żonę lub szefa, ma ramkę z paskiem jak poparcie; najechanie mówi, że to powiązanie.",
  ],
  link: "/eksploruj/autograf/partie-w-czasie",
  area: "public",
} satisfies QaItem;
