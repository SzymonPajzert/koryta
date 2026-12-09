import type { QaItem } from "../../qa";

export default {
  id: "artykul-bez-tytulu-otwiera-sie",
  title: "Artykuł bez tytułu ma podpis na karcie i otwiera się",
  description:
    "Sześć artykułów zapisano bez tytułu. Ich karta na stronach osób, które wymieniają, miała pusty tytuł, a ich strona odpowiadała 404, jedna błędem serwera. Teraz karta mówi „Artykuł bez tytułu”, a strona się otwiera.",
  steps: [
    "Otwórz /entity/article/VvQSSjC6yQ8D9cvGHKd4 - ma się otworzyć strona z „Artykuł bez tytułu” i linkiem do orka2.sejm.gov.pl, a nie błąd. Gdy artykuł ma już tytuł, adres przenosi na jego stronę.",
    "Na stronie osoby wymienionej w takim artykule jego karta w „Artykuły, które o tym wspominają” mówi „Artykuł bez tytułu” i prowadzi na tę stronę.",
  ],
  link: "/entity/article/VvQSSjC6yQ8D9cvGHKd4",
  area: "public",
} satisfies QaItem;
