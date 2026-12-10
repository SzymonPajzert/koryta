import type { QaItem } from "../../qa";

export default {
  id: "admin-powiazanie-od-razu",
  title: "Nowe powiązanie admina od razu na stronie",
  description:
    "Dodając powiązanie, admin może je od razu opublikować. Bez przełącznika dalej powstaje szkic.",
  steps: [
    "Jako admin otwórz stronę opublikowanej osoby i przy powiązaniach kliknij „Dodaj”: na dole okna jest „Opublikuj od razu”, za każdym razem wyłączone.",
    "Wybierz firmę albo osobę, która jest szkicem: przełącznik szarzeje i mówi, dlaczego. Kliknij „Anuluj”.",
    "Przy następnym powiązaniu, które naprawdę dodajesz, włącz przełącznik: wiersz pojawia się bez „szkic”. Na stronie artykułu działa to tak samo.",
  ],
  area: "admin",
} satisfies QaItem;
