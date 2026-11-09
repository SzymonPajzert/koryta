import type { QaItem } from "../../qa";

export default {
  id: "zrodla-bez-tytulu-nie-nazywaja-sie-adresem",
  title: "Źródło bez tytułu nie nazywa się już swoim adresem",
  description:
    "Źródło dodane w notatce, którego strona nie podała tytułu (np. PDF), dostawało za tytuł swój adres. Teraz dostaje tytuł z osoby, pod którą je dodano, i strony, z której jest, np. „Jan Kowalski: dokument z karczew.pl”; osoby bez opublikowanej strony nie są w nim wymieniane.",
  steps: [
    "Na stronie opublikowanej osoby dodaj w notatce źródło będące plikiem PDF spoza BIP i zapisz: na /zrodla pojawia się jako „<osoba>: dokument z <strona>”, a nie jako adres.",
  ],
  link: "/zrodla",
  area: "contributor",
  fixes: ["qRKeCXeHSe6ZlF8gkRSG"],
} satisfies QaItem;
