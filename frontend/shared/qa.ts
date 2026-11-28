/** The QA changelog: every user visible change, newest first, with what to do
 * to convince yourself it works.
 *
 * Adding a feature means adding an entry here, in the same commit. The list is
 * plain TypeScript rather than data in firestore because it describes the code
 * as it is deployed - an entry is only meaningful next to the build that
 * contains the change, and it should be reviewed with it.
 *
 * What people did with an entry - checked it, found it broken - lives in the
 * `qaChecks` firestore collection instead, because that is per reader and
 * arrives long after the deploy. `id` is what joins the two, so ids are never
 * reused or renamed: doing so would silently move somebody's verdict onto a
 * different feature.
 *
 * An entry can also say which reports from /admin/opinie the change answers
 * (`fixes`), and those reports then show the entry and what its checkers
 * found - see `shared/feedbackFixes.ts`.
 */

/** Where in the site a change is visible, which decides who can check it. */
export type QaArea = "public" | "contributor" | "admin";

export type QaItem = {
  /** Stable, kebab-case, unique and never reused - it keys the stored checks.
   * Underscore free, so `${id}_${uid}` splits unambiguously. */
  id: string;
  /** What changed, in the language of somebody using the site. */
  title: string;
  /** Why it changed, or what it is for. One or two sentences. */
  description: string;
  /** What to click, in order, to see it. Each step stands on its own. */
  steps: string[];
  /** Where to start, if the change lives on one page. */
  link?: string;
  area: QaArea;
  /** Reports this change is meant to fix, as `feedback` document ids - the
   * part after `#fb-` in Slack's "Otwórz w panelu" link, or in the link on a
   * card's date on /admin/opinie. A claim made in the commit that makes the
   * fix: the report then shows this entry and what people found checking it,
   * and an admin closes the report once they say it works. Several entries
   * may name one report (a fix, then a fix of the fix). */
  fixes?: string[];
};

export const qaAreaConfig: Record<QaArea, { title: string; color: string }> = {
  public: { title: "Strona publiczna", color: "primary" },
  contributor: { title: "Dla zalogowanych", color: "info" },
  admin: { title: "Panel admina", color: "warning" },
};

/** Newest first, and the order of this array is the only thing that says so -
 * there is no date on an entry to fall back on. Prepend; never insert in the
 * middle, and after a rebase move your entry back to the top rather than
 * leaving it where the merge put it.
 *
 * A date was worse than nothing here: it was written by hand, so it recorded
 * when the entry was typed rather than when the change reached anybody, and it
 * disagreed with the order often enough that the two had to be reconciled
 * before the list could be read at all. */
export const QA_ITEMS: QaItem[] = [
  {
    id: "przejdz-do-tresci",
    title: "Pierwszy Tab na stronie przenosi prosto do treści",
    description:
      "Na początku każdej strony jest ukryty link „Przejdź do treści”, widoczny dopiero po naciśnięciu Tab. Enter przeskakuje pasek, wyszukiwarkę i pasek zespołu.",
    steps: [
      "Otwórz /eksploruj/tabela i naciśnij Tab: w lewym górnym rogu pojawia się „Przejdź do treści”.",
      "Naciśnij Enter, potem Tab: fokus trafia w treść strony (filtry tabeli), a nie w menu.",
    ],
    link: "/eksploruj/tabela",
    area: "public",
  },
  {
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
  },
  {
    id: "nazwy-przyciskow-ikon",
    title:
      "Przyciski-ikony mają nazwy, a nazwisko w tabeli jest osiągalne z klawiatury",
    description:
      "Strzałki głosowania, ikony (i) przy nagłówkach, przycisk wyszukiwarek, lupa i ikona profilu mają teraz nazwy odczytywane przez czytnik ekranu. Nazwisko w /eksploruj/tabela jest prawdziwym linkiem: Tab do niego trafia, Enter otwiera panel boczny, a Ctrl/środkowy klik otwiera stronę osoby w nowej karcie. Strona logowania ma jeden nagłówek główny.",
    steps: [
      "Na /eksploruj/tabela przejdź Tabem do nazwiska w pierwszym wierszu i naciśnij Enter: otwiera się panel boczny.",
      "Kliknij nazwisko środkowym przyciskiem myszy: strona osoby otwiera się w nowej karcie.",
      "Na /login sprawdź, że całość działa jak dotąd.",
    ],
    link: "/eksploruj/tabela",
    area: "public",
  },
  {
    id: "dymki-jasne-fokus-esc",
    title:
      "Jasne dymki, Esc je chowa, widoczny fokus klawiatury, czytelne komunikaty",
    description:
      "Dymki są białe z cienką ramką zamiast ciemnoszarych, więc szary tekst w nich da się przeczytać. Esc chowa otwarty dymek. Element wybrany klawiszem Tab ma wyraźną ciemną obwódkę. Niebieskie, zielone i pomarańczowe komunikaty (np. „Wybierz miejsce…” na /graf) mają ciemniejszy, czytelny tekst. Przy systemowym ustawieniu „ogranicz ruch” animacje są wyłączone.",
    steps: [
      "Na /eksploruj/tabela najedź na liczbę w kolumnie „Twój głos”: dymek jest biały, a szara linijka „Skala od -5 do +5” jest czytelna.",
      "Przy otwartym dymku naciśnij Esc: dymek znika, a kursor może zostać na miejscu.",
      "Naciśnij kilka razy Tab od góry strony: każdy przycisk i link ma wyraźną obwódkę.",
      "Otwórz /graf bez parametrów: niebieski komunikat ma ciemnoniebieski tekst.",
    ],
    link: "/eksploruj/tabela",
    area: "public",
  },
  {
    id: "dymki-z-opoznieniem",
    title:
      "Dymki podpowiedzi otwierają się po chwili i bez animacji powiększania",
    description:
      "Dymek pokazuje się po pół sekundy zatrzymania kursora, a nie od razu, i pojawia się płynnym przenikaniem zamiast wyrastania z kropki. Można na niego najechać kursorem, żeby go przeczytać, a domyślnie stoi nad elementem. Listy wyboru (np. filtry w /eksploruj/tabela) mają teraz wszędzie ten sam obrysowany, zwarty wygląd.",
    steps: [
      "Na /eksploruj/tabela przesuń kursor szybko w poprzek wiersza: po drodze nie zapalają się dymki.",
      "Zatrzymaj kursor na ikonie (i) przy nagłówku kolumny: dymek pojawia się po ok. pół sekundy, bez efektu powiększania.",
      "Przesuń kursor z ikony na sam dymek: dymek nie znika.",
    ],
    link: "/eksploruj/tabela",
    area: "public",
  },
  {
    id: "autograf-lzejsza-strona",
    title: "Wizualizacje na /eksploruj/autograf otwierają się szybciej",
    description:
      "Strona nie przesyła już listy wszystkich instytucji i regionów: ma około 80 kB zamiast 14 MB.",
    steps: [
      "Otwórz /eksploruj/autograf/partie-w-czasie: strona otwiera się od razu, także na telefonie.",
      "Przełącz na „Firmy wg powiązań politycznych”: firmy, nagłówek i filtry działają jak wcześniej, a liczba osób przy firmie prowadzi do tabeli.",
    ],
    link: "/eksploruj/autograf/partie-w-czasie",
    area: "public",
  },
  {
    id: "admin-procesy-rejestr-zaleglosci-predator",
    title: "Procesy: zaległości rejestru KRS czyta predator",
    description:
      "Przegląd rejestru KRS czyta teraz co noc 20 tys. zaległych numerów, na predatorze od 23:00. Nowe spółki dalej czyta krok nocy.",
    steps: [
      "Rano otwórz /admin/procesy i rozwiń „Przegląd rejestru KRS (właściciele)” - „Gdzie” wymienia predatora o 23:00, a wśród uruchomień z nocy jest jedno z hostem szymon@predator i ok. 20 000 odczytów.",
    ],
    link: "/admin/procesy",
    area: "admin",
  },
  {
    id: "wyszukiwarka-kategorie",
    title: "Wyszukiwarka znajduje kategorie, np. „skarbu państwa”",
    description:
      "Kategorię (sektor, „Skarb Państwa”, „W likwidacji”) można wpisać w wyszukiwarkę, także odmienioną albo bez polskich liter. Wynik otwiera tabelę z tym filtrem.",
    steps: [
      "Wpisz w wyszukiwarkę „skarbu państwa”: jest wynik „Skarb Państwa” z podpisem „Kategoria”.",
      "Kliknij go: tabela pokazuje osoby ze spółek Skarbu Państwa, a na pasku filtrów jest „Skarb Państwa”.",
      "Wpisz „spolkach skarbu panstwa”, „szpitali” albo „kolejowe”: każde daje swoją kategorię.",
      "Kliknij puste pole wyszukiwarki: kategorie są na liście za partiami.",
    ],
    link: "/",
    area: "public",
  },
  {
    id: "karta-osoby-jak-strona",
    title: "Miniatura linku do osoby wygląda jak jej strona",
    description:
      "Podgląd linku do osoby ma imię i nazwisko z partią i do trzech wierszy „Historia powiązań”, najpierw instytucje publiczne.",
    steps: [
      "Wklej na Facebooku albo w Slacku (bez wysyłania) link do osoby z partią i stanowiskiem w instytucji publicznej: podgląd ma chip partii i wiersze jak na stronie.",
      "Paski w wierszach mają wspólną oś: od najwcześniejszego pokazanego stanowiska do dziś.",
    ],
    area: "public",
  },
  {
    id: "miniatury-dla-botow-podgladu",
    title: "Miniatury linków także na X i LinkedInie",
    description:
      "Boty, które rysują podgląd linku, mogą pobrać jego miniaturę. Pozostałe dalej jej nie pobierają.",
    steps: [
      "Otwórz /robots.txt: grupa z Twitterbot i LinkedInBot ma „Allow: /_og”, a grupa „*” dalej „Disallow: /_og”.",
      "Wklej na X (bez wysyłania) link do osoby albo do „Partie w czasie”: podgląd ma obrazek, a nie sam tytuł.",
    ],
    area: "public",
  },
  {
    id: "partie-w-czasie-karta",
    title: "Link do „Partie w czasie” ma w podglądzie sam wykres",
    description:
      "Podgląd udostępnionego linku to wykres z typem podmiotu i latami z tego linku.",
    steps: [
      "Wklej adres tej pozycji na Facebooku albo w Slacku (bez wysyłania): podgląd to wykres „Stanowiska wg partii: Szpitale” za lata 2014-2026.",
      "Zmień typ podmiotu albo lata i wklej nowy adres: wykres w podglądzie zmienia się z nimi.",
      "Link do „Firmy wg powiązań politycznych” ma dalej obrazek serwisu.",
    ],
    link: "/eksploruj/autograf/partie-w-czasie?kategoria=szpitale&od=2014&do=2026",
    area: "public",
  },
  {
    id: "entity-social-card",
    title: "Linki do osób i instytucji mają własną miniaturę",
    description:
      "Każdy udostępniony link pokazywał ten sam baner Koryta.pl, więc " +
      "podlinkowana osoba wyglądała tak samo jak strona główna. Teraz link do " +
      "osoby albo instytucji niesie jej nazwę, partię lub status właściciela, " +
      "jeden fakt i do trzech liczb.",
    steps: [
      'Wejdź na stronę dowolnej osoby, otwórz źródło strony i sprawdź, że meta property="og:image" wskazuje na /_og/, a nie na /social-card.png.',
      "Wklej ten sam adres na Facebooku albo w Slacku (bez wysyłania) - podgląd ma pokazać nazwisko, a nie baner serwisu.",
      "To samo dla strony instytucji: miniatura ma mieć sektor u góry i liczbę osób w organach na zielonym pasku.",
      "Wejdź na stronę szkicu (niezatwierdzoną) - tam og:image ma dalej wskazywać /social-card.png.",
    ],
    area: "public",
  },
  {
    id: "partie-w-czasie",
    title: "„Partie w czasie”: stanowiska wg partii, warstwa na partię",
    description:
      "Nowa wizualizacja na /eksploruj/autograf: ile osób z każdej partii było na stanowisku w danym miesiącu, we wszystkich instytucjach albo w jednym typie podmiotu. Osoby z kilkoma partiami dzielimy po równo, więc w tabeli bywają ułamki.",
    steps: [
      "Otwórz /eksploruj/autograf/partie-w-czasie: warstwy razem dają liczbę osób w danym miesiącu.",
      "Wybierz „Skarb Państwa” w „Typ podmiotu”: tytuł karty to „Stanowiska wg partii: Skarb Państwa”, a PiS rośnie od 2016 i spada w 2024.",
      "Przesuń suwak „Lata”: wykres i tabela obejmują tylko wybrane lata, a adres dostaje ?od= i ?do=.",
      "Najedź na wykres: dymek podaje miesiąc, liczbę osób i udział każdej partii.",
      "Na telefonie przyciski wizualizacji stoją jeden pod drugim, a wybrany ma ciemny napis.",
    ],
    link: "/eksploruj/autograf/partie-w-czasie",
    area: "public",
  },
  {
    id: "wyszukiwanie-stron-z-serwera",
    title:
      "Wizualizacje, wybór artykułu i ostrzeżenie o duplikacie szukają na serwerze",
    description:
      "Trzy miejsca pobierały przy otwarciu wszystkie instytucje, artykuły albo osoby z bazy i szukały w przeglądarce. Teraz pytają serwer o to, co wpisano: pole „Instytucje” w /eksploruj/autograf działa jak w tabeli, wybór artykułu przy powiązaniu szuka po tytule albo wklejonym linku, a formularz nowej strony podpowiada podobne wpisy z wyszukiwarki.",
    steps: [
      "Otwórz /eksploruj/autograf/spolki-partie, w filtrach wpisz w „Instytucje” fragment nazwy szpitala: podpowiedzi pojawiają się po chwili, a wybrana instytucja zawęża wykres.",
      "Na wykresie kliknij „(x z y osób)” pod paskiem firmy: otwiera się tabela tej firmy.",
      "Na stronie artykułu dodaj powiązanie z innym artykułem i wpisz fragment jego tytułu, potem wklej jego link: w obu przypadkach artykuł jest na liście.",
      "Zalogowany, utwórz nową stronę osoby i wpisz nazwisko kogoś, kto już jest w bazie: pod polem pojawiają się „Podobne wpisy”.",
    ],
    area: "contributor",
  },
  {
    id: "tabela-instytucje-z-serwera",
    title: "Pole „Instytucje” w /eksploruj/tabela podpowiada z serwera",
    description:
      "Tabela nie pobiera już listy wszystkich instytucji przy otwarciu strony. Pole „Instytucje” w filtrach podpowiada po wpisaniu co najmniej dwóch liter (do 50 trafień, największe najpierw), a wybrane instytucje i stare linki z `krs=` dalej działają.",
    steps: [
      "Otwórz /eksploruj/tabela, w filtrach wpisz w „Instytucje” fragment nazwy szpitala: lista podpowiedzi pojawia się po chwili i zawiera pasujące instytucje.",
      "Wybierz jedną: tabela zawęża się do jej osób, a chip na pasku i lista „Wybrane firmy” pod tabelą pokazują jej nazwę.",
      "Odśwież stronę z wybraną instytucją w adresie: chip i nazwa w tabeli wracają bez wpisywania.",
    ],
    area: "public",
  },
  {
    id: "glosy-notatki-profil-przez-api",
    title: "Głosy, notatki, profil i oceny QA zapisują się przez serwer",
    description:
      "Przeglądarka nie pisze już sama do bazy: głos, notatka, ustawienia na /profil i ocena na /qa idą przez serwer, który pilnuje tych samych zasad co dotąd (jeden głos na osobę, wartości od -5 do 5, notatkę zmienia tylko autor). Wygląd się nie zmienia; liczniki i strzałki mają działać jak wcześniej.",
    steps: [
      "Zaloguj się, otwórz osobę w /eksploruj/nowe i kliknij strzałkę głosu: liczba zmienia się od razu i zostaje po odświeżeniu strony.",
      "Na stronie osoby dodaj notatkę ze źródłem i zapisz: po odświeżeniu notatka jest na miejscu.",
      "Na /profil przełącz „Pokaż moją nazwę w statystykach i w aktywności” i jedno powiadomienie: po odświeżeniu przełączniki są tak, jak je zostawiłeś.",
      "Na /qa oceń dowolny wpis: po odświeżeniu ocena jest zapisana.",
    ],
    link: "/profil",
    area: "contributor",
  },
  {
    id: "eksploruj-bez-karty-grafu",
    title: "Na /eksploruj nie ma już karty „Graf połączeń”",
    description:
      "Karta otwierała /graf bez wybranej instytucji, gdzie był tylko napis „Wybierz miejsce”. Graf instytucji dalej otwiera przycisk „Graf połączeń” na jej stronie.",
    steps: ["Otwórz /eksploruj: jest osiem kart, bez „Graf połączeń”."],
    link: "/eksploruj",
    area: "public",
  },
  {
    id: "kolejka-imie-prowadzi-do-strony-osoby",
    title: "Imię w kolejce prowadzi na stronę osoby",
    description:
      "W /eksploruj/nowe imię i nazwisko w wierszu tabeli jest linkiem do strony osoby. Po powrocie przyciskiem Wstecz kolejka pokazuje tę samą osobę.",
    steps: [
      "Zaloguj się, otwórz /eksploruj/nowe i kliknij imię i nazwisko w wierszu tabeli: otwiera się strona tej osoby.",
      "Kliknij Wstecz w przeglądarce: w kolejce jest ta sama osoba.",
    ],
    link: "/eksploruj/nowe",
    area: "contributor",
    fixes: ["INTrv78UrTpxi1P8tC2R"],
  },
  {
    id: "profil-twoje-interakcje",
    title: "„Twoje interakcje” na /profil: propozycje zmian i głosy",
    description:
      "Karta „Twoje propozycje zmian” to teraz „Twoje interakcje”: obok propozycji są Twoje ostatnie głosy, każdy z osobą i głosem słowami skali. Chip „Głosy” zostawia same głosy.",
    steps: [
      "Zaloguj się, zagłosuj na kogoś w /eksploruj/nowe i wejdź na /profil: w „Twoje interakcje” ta osoba jest na górze, z głosem, np. „+3 Koryciarz”.",
      "Kliknij chip „Głosy”: zostają same głosy. Drugie kliknięcie wraca do wszystkiego.",
      "Kliknij wiersz z głosem: otwiera się strona tej osoby.",
    ],
    link: "/profil",
    area: "contributor",
  },
  {
    id: "eksploruj-nowe-osoba-w-adresie",
    title: "Kolejka pamięta w adresie, kogo pokazuje",
    description:
      "Adres /eksploruj/nowe ma identyfikator pokazanej osoby. „Następna osoba” dodaje wpis w historii przeglądarki, więc Wstecz wraca do poprzedniej osoby, a odświeżenie strony albo link otwierają tę samą.",
    steps: [
      "Zaloguj się i otwórz /eksploruj/nowe: w adresie pojawia się ?osoba= z identyfikatorem osoby z tabeli.",
      "Kliknij „Następna osoba”, a potem Wstecz w przeglądarce: wraca poprzednia osoba, w tabeli i na stronie pod nią.",
      "Odśwież stronę: zostaje ta sama osoba.",
    ],
    link: "/eksploruj/nowe",
    area: "contributor",
  },
  {
    id: "wynik-modeli-to-szansa-publikacji",
    title: "Wynik modeli to szansa publikacji",
    description:
      "Część wyniku od modeli to teraz szansa, że sprawdzenie osoby skończy się publikacją: 5 od 90%, 4 od 75%, 3 od 50%, 2 od 15%. Pozostałe modele zostają w „Skąd ten wynik” jako powody. Działa po nocnym przeliczeniu.",
    steps: [
      "Otwórz link i kliknij wynik osoby: pierwsza na liście jest „Szansa publikacji” z przedziałem, a pod listą „Do wyniku liczy się szansa publikacji”.",
    ],
    link: "/eksploruj/tabela?visibility=private&hideVoted=no_votes&sortBy=latestEmploymentStart&sortDesc=true&minVotes=4",
    area: "contributor",
  },
  {
    id: "model-posada-w-miejscu-kandydowania",
    title: "Model: posada w miejscu kandydowania",
    description:
      "Osoba z posadą w spółce z powiatu, w którym kandydowała (przy Sejmie, Senacie i sejmiku z województwa), dostaje od modeli co najmniej 4, a z najnowszymi takimi posadami 5. Oceny pojawią się po nocnym przeliczeniu.",
    steps: [
      "Otwórz link: tabela pokazuje osoby z oceną od 4. Kliknij ocenę osoby, która kandydowała tam, gdzie pracuje: w „Skąd ten wynik” jest „Posada w miejscu kandydowania”.",
    ],
    link: "/eksploruj/tabela?visibility=private&hideVoted=no_votes&sortBy=latestEmploymentStart&sortDesc=true&minVotes=4",
    area: "contributor",
  },
  {
    id: "kategoria-w-likwidacji",
    title: "Spółki w likwidacji i w upadłości w filtrze kategorii",
    description:
      "Za „Skarb Państwa” na liście kategorii są „W likwidacji” i „W upadłości”: spółki, którym rejestr dopisał to do nazwy. Spółka ma je obok sektora i właściciela, a wykres „Branże” ich nie liczy. Spółki dostają je z nocnymi aktualizacjami spółek.",
    steps: [
      "Otwórz tabelę, kliknij „Filtry” i w „Typ podmiotu” wybierz „W likwidacji”: w tabeli są osoby ze spółek w likwidacji, np. Telewizji Polskiej. To samo z „W upadłości”.",
      "Otwórz stronę Telewizji Polskiej: pod nazwą jest „W likwidacji”, a kliknięcie otwiera tabelę z tym filtrem.",
    ],
    link: "/eksploruj/tabela?category=w-likwidacji",
    area: "public",
  },
  {
    id: "pasek-tabeli-na-telefonie",
    title: "Wybrane filtry tabeli czytelne na telefonie",
    description:
      "Na telefonie wybrane filtry mają własny wiersz pod „Filtry”, zamiast ściskać się do samych ikon. „Udostępnij” jest obok tytułu.",
    steps: [
      "Na telefonie otwórz tabelę i wybierz dwa filtry: oba są czytelne w wierszu pod „Filtry”, a liczba osób i sortowanie stoją obok „Filtry”.",
    ],
    link: "/eksploruj/tabela",
    area: "public",
  },
  {
    id: "oswiadczenia-na-stronie-szkicu",
    title: "Oświadczenia majątkowe na stronie nieopublikowanej osoby",
    description:
      "Zalogowani widzą pod danymi nieopublikowanej osoby ramkę z jej oświadczeniami majątkowymi z BIP: czy wycinek czeka na czytelników, czy strona czeka na publikację albo czemu jest wstrzymana, sam wycinek i link do całego oświadczenia. Gdy wycinka nie ma, ramka wymienia wygrane od 2014 roku wybory samorządowe, co przy każdych znalazło zadanie w BIP, i ma pole na link do oświadczenia znalezionego ręcznie.",
    steps: [
      "Zaloguj się i otwórz stronę nieopublikowanej osoby, która wygrała wybory samorządowe: pod datą urodzenia jest ramka z wycinkiem albo z wygranymi wyborami.",
      "Przy wycinku kliknij „Pokaż wszystkie”: są pozostałe oświadczenia tej osoby, także te, z których nie wycięto daty.",
      "Przy osobie bez wycinka wklej link do jej oświadczenia i kliknij „Dodaj”: link pojawia się w ramce jako dodany dziś przez Ciebie.",
      "Jako admin na stronie wstrzymanej osoby pod stanem jest też podpowiedź, co zrobić.",
      "Kliknij pierwszą linię ramki: ramka się zwija. Wróć na tę stronę: dalej jest zwinięta, a na innych stronach rozwinięta.",
      "Opublikowana osoba nie ma tej ramki.",
    ],
    area: "contributor",
  },
  {
    id: "stanowiska-trzecia-zakladka",
    title: "„Stanowiska” jako trzecia zakładka na głównej",
    description:
      "Wykres stanowisk jest ostatnią zakładką i strona główna nie otwiera się już na nim. Połowa czytelników widzi na start mapę, połowa oświadczenia.",
    steps: [
      "Otwórz / w oknie prywatnym: zakładki to „Mapa”, „Oświadczenia”, „Stanowiska”, a otwarta jest mapa albo oświadczenia.",
    ],
    link: "/",
    area: "public",
  },
  {
    id: "staz-liczony-raz-dziennie",
    title: "Okrągłe staże liczone raz dziennie",
    description:
      "Karty okrągłego stażu liczą się raz na dobę zamiast co godzinę, co obniża koszt bazy. Osoba opublikowana dziś trafi na nie jutro, a zdjęta ze strony znika w ciągu godziny.",
    steps: [
      "Wejdź na /eksploruj/staz: są karty i liczby przy „Nadchodzące” i „Minione”. Na stronie głównej w „Co nowego” są karty stażu.",
    ],
    link: "/eksploruj/staz",
    area: "public",
  },
  {
    id: "linia-postepu-pod-licznikiem",
    title: "Linia postępu na dole licznika na /oswiadczenia",
    description:
      "Licznik na /oswiadczenia kończy się cienką linią: ile osób już odczytano, ile czeka, a na końcu odczytanych Twoje odczyty. Liczby pokazuje po najechaniu albo dotknięciu.",
    steps: [
      "Odczytaj wycinek na /oswiadczenia: licznik kończy się linią.",
      "Najedź na nią albo dotknij jej na telefonie: pod nią są osoby gotowe i czekające oraz Twoje odczyty.",
    ],
    link: "/oswiadczenia",
    area: "public",
  },
  {
    id: "odczyty-oswiadczen-w-statystykach",
    title: "Skany z /oswiadczenia w statystykach, osobno od zmian",
    description:
      "Statystyki liczą teraz skany oświadczeń odczytane na /oswiadczenia, osobno od zmian w danych: mają swój kafelek, swój pasek pod wykresem dni i zakładkę „Skany” w rankingu, otwieraną jako pierwszą. Liczą się skany zalogowanych, bez pominiętych; skany bez konta dochodzą, gdy przejmie je konto. Podsumowanie miesiąca na /aktywnosc liczy działania, skany razem ze zmianami.",
    steps: [
      "Zaloguj się i odczytaj kilka wycinków na /oswiadczenia, jeden pomiń.",
      "Na /eksploruj/statystyki ranking otwiera się na „Skany”: jesteś tam z liczbą odczytów bez pominiętego. „Zmiany” to ranking ocen, propozycji, źródeł i publikacji.",
      "Pod wykresem „Co się działo w bazie” skany mają swój pasek z własną skalą. Kafelek „Odczyt oświadczenia” prowadzi na /oswiadczenia.",
      "Na /oswiadczenia/znalezione pod liczbą znalezionych osób jest link do statystyk.",
      "Bez logowania odczytaj wycinek w innej przeglądarce: liczby się nie zmieniają. Zaloguj się tam: odczyt dochodzi do dzisiejszego dnia.",
    ],
    link: "/eksploruj/statystyki",
    area: "public",
  },
  {
    id: "strona-eksploruj",
    title: "Strona /eksploruj ze wszystkimi sposobami przeglądania",
    description:
      "/eksploruj zbiera w kartach tabelę, nowe osoby, okrągły staż, rady szpitali, statystyki, wykresy, tematy i źródła. W stopce zastąpiła „Rady szpitali” i „Okrągły staż”, a stopka ma teraz kolumny „Na stronie” i „O projekcie”.",
    steps: [
      "W stopce, pod „Na stronie”, kliknij „Eksploruj”. „O nas”, „Kontakt” i „Działaj z nami” są w kolumnie obok, nad „Informacjami prawnymi”.",
      "Kliknij kilka kart: każda prowadzi na swoją stronę, a liczby na kartach są pogrupowane („10 348 osób”).",
    ],
    link: "/eksploruj",
    area: "public",
  },
  {
    id: "linki-do-statystyk",
    title: "Linki do statystyk",
    description:
      "Na /eksploruj/statystyki prowadzą teraz stopka, liczby na stronie głównej i /o-nas. Z góry /pomoc zniknęły liczba sprawdzonych osób i notka o koncie.",
    steps: [
      "Na stronie głównej obok „Sprawdziliśmy już” kliknij „Statystyki”.",
      "W stopce, pod „Na stronie”, kliknij „Statystyki”.",
      "Na /o-nas, przy „Koryta.pl to przede wszystkim społeczność”, kliknij „Zobacz, kto tworzy koryta.pl”.",
      "Na /pomoc pod tytułem jest tylko jeden akapit, a zaraz pod nim „Możesz sprawdzać osoby”.",
    ],
    link: "/",
    area: "public",
  },
  {
    id: "zadania-merge-decyzje-akcje-u-gory",
    title: "Zadania: merge z gałęzią, decyzje z przyciskami odpowiedzi",
    description:
      "Merge prowadzi gałąź i pokazuje, ile z niej jest na main. Decyzja ma pytanie i odpowiedzi do kliknięcia; po wyborze jest w toku w „Podjęte decyzje”, a zamyka się sama, gdy zamknięte jest wszystko, co z niej wynika. Status, priorytet, „Na mapie”, Edytuj i Kopiuj są u góry otwartego zadania. Stronę widzi tylko właściciel serwisu.",
    steps: [
      "Na /admin/zadania kliknij chip „Merge” i otwórz zadanie: na górze jest gałąź z linkami „Zmiany” i „GitHub”.",
      "Kliknij chip „Decyzje”, otwórz decyzję z odpowiedziami i wybierz jedną: decyzja przechodzi do „Podjęte decyzje”, a zadania, które na nią czekały, mogą ruszać.",
      "W otwartym zadaniu kliknij „Na mapie”: mapa otwiera się z tym zadaniem pośrodku.",
    ],
    link: "/admin/zadania",
    area: "admin",
  },
  {
    id: "oswiadczenie-z-data-administratora",
    title: "Oświadczenie na stronie także z datą ustaloną przez administratora",
    description:
      "Strona opublikowana ręcznie, gdy datę z oświadczenia ustalił administrator, pokazuje teraz notkę z oświadczeniem. Automat nadal na takiej dacie nie publikuje.",
    steps: [
      "Na /admin/oswiadczenia wybierz powód „datę ustalił administrator” i rozwiń osobę. Jeśli data się zgadza, kliknij „Opublikuj ręcznie” i opublikuj.",
      "Otwórz stronę osoby: pod danymi jest „Data urodzenia zgadza się z oświadczeniem majątkowym”.",
    ],
    link: "/admin/oswiadczenia",
    area: "admin",
  },
  {
    id: "okno-publikacji-propozycja-zmiany",
    title: "Okno publikacji mówi, gdy pokaże czyjąś propozycję zmiany",
    description:
      "Strona bez zatwierdzonej wersji wychodzi w najnowszej. Gdy to czyjaś propozycja zmiany, a nie wersja z importu, okno publikacji teraz to mówi.",
    steps: [
      "Na /admin/oswiadczenia wybierz powód „czeka propozycja zmiany od osoby” i kliknij „Opublikuj ręcznie” w kilku wierszach. Ramka u góry okna mówi, którą wersję pokaże, czasem „propozycję zmiany z …”. Zamknij okno bez publikacji.",
    ],
    link: "/admin/oswiadczenia",
    area: "admin",
  },
  {
    id: "partia-imiennika-w-oknie-publikacji",
    title: "Okno publikacji pokazuje partię kandydatury w dwóch miejscach",
    description:
      "Przy kandydaturach w dwóch miejscach naraz okno publikacji podaje partię każdej z nich i ostrzega, gdy partię na stronie daje tylko niezaznaczona kandydatura. Publikacja pokazałaby ją na stronie.",
    steps: [
      "Na /admin/oswiadczenia rozwiń osobę wstrzymaną za „kandydatura w dwóch miejscach naraz” i kliknij „Opublikuj ręcznie”.",
      "Przy kandydaturach w bloku „dwa miejsca naraz” są ich partie. Zaznacz kandydaturę z miejsca oświadczenia: pod blokiem może być „Tylko niezaznaczona kandydatura daje partię: …” z linkiem do strony osoby.",
      "Kliknij „Zaznacz wszystkie”: kandydatury z miejsca imiennika zostają niezaznaczone, a ostrzeżenie zostaje. Zamknij okno bez publikacji.",
    ],
    link: "/admin/oswiadczenia",
    area: "admin",
  },
  {
    id: "wstrzymane-publikacje-decyzje",
    title:
      "Wstrzymane publikacje: opublikuj ręcznie, sprawdź ponownie albo odłóż",
    description:
      "Sekcja „Wstrzymane publikacje” na /admin/oswiadczenia pokazuje wszystkie wstrzymane osoby, nie 20 najnowszych, z filtrem powodu, a wiersze mają przyciski decyzji. Osoby bez płatnego stanowiska i odłożone są w nowej sekcji „Nie do publikacji”. Strona opublikowana ręcznie znika z listy i pokazuje oświadczenie.",
    steps: [
      "Wejdź na /admin/oswiadczenia. Przy „Wstrzymane publikacje” jest liczba wszystkich wstrzymanych i pole „Powód”. Wybierz powód: lista się zawęża.",
      "Rozwiń wiersz z powodem „kandydatura w dwóch miejscach naraz”, osoby, którą i tak trzeba opublikować, i kliknij „Opublikuj ręcznie”: otwiera się okno publikacji tej osoby. Zaznacz kandydaturę z miejsca oświadczenia. Jeśli okno ostrzega o partii imiennika, usuń ją na stronie osoby („Zaproponuj zmianę”) i wróć do okna. Opublikuj: wiersz od razu znika, a strona osoby jest publiczna i ma notkę z oświadczeniem.",
      "Kliknij „Sprawdź ponownie” w innym wierszu: komunikat mówi, czy strona wyszła, czy nadal jest wstrzymana i dlaczego.",
      "Kliknij „Nie publikuj”: osoba od razu przechodzi na górę sekcji „Nie do publikacji”. Kliknij tam „Przywróć”: wraca na górę wstrzymanych.",
      "Rozwiń wiersz w „Nie do publikacji” z powodem „brak płatnego stanowiska”: ma tylko „Opublikuj ręcznie”.",
    ],
    link: "/admin/oswiadczenia",
    area: "admin",
  },
  {
    id: "dwa-miejsca-wedlug-wyborow",
    title: "„Dwa miejsca” także przy różnych urzędach w jednych wyborach",
    description:
      "Okno publikacji i znaczek „dwa miejsca” nie łączyły różnych urzędów, więc rada gminy obok sejmiku w innym województwie wyglądała na zwykłe wiersze, choć automat wstrzymuje za to stronę. Teraz liczą się wybory, jak w automacie.",
    steps: [
      "Na /admin/oswiadczenia rozwiń osobę wstrzymaną za „kandydatura w dwóch miejscach naraz”, otwórz „Strona osoby” i kliknij „Opublikuj”.",
      "Jej kandydatury z tych wyborów są w bloku nad listą, np. „Samorządowe 2024 - dwa miejsca naraz”, a „Zaznacz wszystkie” ich nie zaznacza. Zamknij okno bez publikacji.",
      "Na stronie osoby oba wiersze mają znaczek „dwa miejsca”.",
    ],
    link: "/admin/oswiadczenia",
    area: "admin",
  },
  {
    id: "mapa-w-kolorach-partii",
    title: "Mapa na stronie głównej w kolorach partii",
    description:
      "Powiat ma kolor partii, którą ma najwięcej jego osób, tym ciemniejszy, im większy jej udział. Nad mapą każda partia ma swoją mapę udziału. Kolory partii pojawiają się po nocnym przeliczeniu, wcześniej mapa pokazuje liczbę osób w sześciu odcieniach czerwieni.",
    steps: [
      "Otwórz stronę główną: powiaty są pomarańczowe (PO), granatowe (PiS) i zielone (PSL), a nie jednakowo różowe.",
      "Kliknij „PiS” nad mapą: mapa i legenda pod nią pokazują udział PiS w każdym powiecie.",
      "Najedź na powiat: dostaje obrys, a podpowiedź wymienia osoby z każdej partii.",
      "Kliknij powiat: zostaje obrysowany, a obok jest lista jego osób. Kliknij go drugi raz albo ✕ na liście: zaznaczenie znika.",
      "Na telefonie przesuń rząd partii w bok.",
    ],
    link: "/?widok=mapa",
    area: "public",
  },
  {
    id: "wyszukiwarka-linia-pod-osoba",
    title: "Linijka pod osobą w wyszukiwarce",
    description:
      "Pod każdą osobą jest linijka: miasto, partia, stanowisko. Imienników da się odróżnić.",
    steps: [
      "Wpisz „robert wó”. Każdy Robert Wójcik ma inną linijkę, np. „Mielec · PiS · Rada miasta 2024”.",
      "Wyloguj się i wpisz to samo. Pod osobą bez strony jest tylko jej ostatnie stanowisko, bez partii.",
    ],
    area: "public",
  },
  {
    id: "inne-dla-kandydatow-z-posada",
    title: "Kandydaci z płatną posadą mają co najmniej „Inne”",
    description:
      "Opublikowana osoba z kandydowaniem i płatną posadą w publicznej spółce ma partię. Gdy jej komitet, np. KWW, nie wskazuje żadnej z naszych, jest to szare „Inne”.",
    steps: [
      "Otwórz /osoba/anna-jedynak-rykala-grMjlEK8eMtkDGiXmr04: w danych osoby jest szary znaczek „Inne”.",
    ],
    link: "/osoba/anna-jedynak-rykala-grMjlEK8eMtkDGiXmr04",
    area: "public",
  },
  {
    id: "sama-rada-spoleczna-ponizej-progu-kolejki",
    title: "Osoby tylko z radą społeczną poniżej progu kolejki",
    description:
      "Osoba, której jedynym publicznym stanowiskiem jest miejsce w radzie społecznej szpitala, dostaje od modeli najwyżej 2, czyli mniej niż próg kolejki.",
    steps: [
      "Rano otwórz /eksploruj/nowe i wybierz „Najwyżej oceniane”: osoby, które w historii mają tylko „Rada Społeczna”, mają ocenę 2 albo niższą.",
    ],
    link: "/eksploruj/nowe?order=votes",
    area: "contributor",
  },
  {
    id: "start-kampania-w-plausible",
    title: "Wejścia przez koryta.pl/start widać w Plausible",
    description:
      "Wejścia przez koryta.pl/start mają w Plausible kampanię „start”. Źródło (Instagram, Facebook, wykop) zostaje.",
    steps: ["Wejdź na koryta.pl/start: adres ma ?utm_campaign=start."],
    link: "/start",
    area: "admin",
  },
  {
    id: "aktywnosc-zmiany-na-stronie",
    title: "Aktywność mówi też, co zmieniło się na stronie",
    description:
      "Każda nowa wersja koryta.pl jest na /aktywnosc pod dniem, w którym weszła, z tytułami jej wpisów z /qa.",
    steps: [
      "Otwórz /aktywnosc. Pod dniem ostatniej wersji ma być linijka „Nowa wersja strony” z tytułami wpisów z /qa. Kliknij tytuł: ma pokazać opis i dwa linki.",
      "Kliknij filtr „koryta.pl” nad listą. Mają zostać same nowe wersje strony, po dniach.",
    ],
    link: "/aktywnosc",
    area: "contributor",
  },
  {
    id: "mniej-miejsca-pod-danymi-osoby",
    title: "Mniej pustego miejsca pod danymi osoby",
    description:
      "Pod danymi osoby było za dużo pustego miejsca. Historia zaczyna się teraz wyżej, a ramka z prośbą o skany jest niższa i stoi tuż pod danymi.",
    steps: [
      "Otwórz stronę osoby: „Historia powiązań” jest bliżej daty urodzenia.",
      "Wyloguj się i otwórz stronę osoby w kilku nowych kartach: ramka „Strony jak ta powstały dzięki czytelnikom” stoi tuż pod danymi osoby.",
    ],
    area: "public",
  },
  {
    id: "oswiadczenia-jeden-wycinek-na-osobe",
    title: "Na /oswiadczenia jeden wycinek na osobę",
    description:
      "Kolejka daje każdej osobie jeden wycinek naraz, a wycinki osób już sprawdzonych idą na koniec. Te same odczyty sprawdzają więcej osób.",
    steps: [
      "Odczytaj kilka wycinków z rzędu: po każdym zapisie przychodzi następny.",
    ],
    link: "/oswiadczenia",
    area: "public",
  },
  {
    id: "polityka-prywatnosci-zapytania-wyszukiwarki",
    title: "Polityka prywatności o zapytaniach z wyszukiwarki",
    description:
      "Polityka mówi teraz, że zapisujemy, czego czytelnicy szukają, i że trzymamy to 180 dni.",
    steps: [
      "Otwórz politykę prywatności: w punkcie 2, pod „W celach analitycznych i statystycznych”, jest akapit o treści zapytań, w punkcie 3 o 180 dniach i Plausible, a na dole data 17 listopada 2026r.",
    ],
    link: "/plik/polityka_prywatnosci",
    area: "public",
  },
  {
    id: "procesy-odpisy-krokiem-nocy",
    title: "Procesy: odpisy pełne jako krok nocy",
    description:
      "Wiersz „Odpisy pełne z wyszukiwarki KRS” mówił, że chodzą ręcznie i bez pory, choć pobiera je noc. Teraz ma porę nocy i wymaga uwagi, gdy noc ich nie pobierze.",
    steps: [
      "Otwórz /admin/procesy: przy „Odpisy pełne z wyszukiwarki KRS” jest „następne:” z 04:30.",
    ],
    link: "/admin/procesy",
    area: "admin",
  },
  {
    id: "procesy-kroki-nocy-w-harmonogramie",
    title: "Procesy: „Import firm” i „Oceny modeli” w „Według harmonogramu”",
    description:
      "Oba uruchamia noc, a stały w „Na żądanie”. Kroki nocy bez własnej godziny mają w wierszu „co noc” zamiast „jeszcze bez harmonogramu”.",
    steps: [
      "Otwórz /admin/procesy: „Import firm” i „Oceny modeli” są w „Według harmonogramu”, obok „Import osób na stronę”, i jak on mają po prawej „co noc”.",
    ],
    link: "/admin/procesy",
    area: "admin",
  },
  {
    id: "poparcie-pkw-na-kandydaturach",
    title: "Poparcie i członkostwo z PKW na kandydaturach",
    description:
      "Przed komitetem kandydatury: partia, która według PKW poparła kandydata (ramka z paskiem w kolorze partii) albo nazwa organizacji, i partia, do której kandydat należał, gdy lista jej nie wymienia. Partia znana tylko z poparcia ma tę samą ramkę w nagłówku osoby. Dane PKW dochodzą z kolejnymi nocami.",
    steps: [
      "Na stronie Barbary Ewy Kamińskiej kandydatura na prezydenta Opola w 2018 ma PO i PSL w ramce. Najedź na PSL: ma pokazać słowa PKW. W nagłówku PSL ma stać po PO, w ramce.",
      "Na stronie Jacka Orycha kandydatury z 2018 i 2024 mają mieć „poparcie Mareckie Stowarzyszenie Gospodarcze”.",
    ],
    link: "/osoba/9Wp0FozK4aiokVSnizop",
    area: "public",
  },
  {
    id: "duplikaty-pod-paskiem-oswiadczen",
    title: "„Duplikaty” zamiast „osobno imiennicy” pod paskiem oświadczeń",
    description:
      "Pod paskiem osób w zakładce „Oświadczenia” na głównej, na /oswiadczenia/postep i na /admin/oswiadczenia jest teraz „duplikaty:” z liczbą.",
    steps: [
      "Otwórz /oswiadczenia/postep: pod paskiem jest „duplikaty:” z liczbą, nie „osobno imiennicy:”.",
    ],
    link: "/oswiadczenia/postep",
    area: "public",
  },
  {
    id: "postep-oswiadczen-na-biezaco",
    title: "Postęp oświadczeń na bieżąco",
    description:
      "Liczby w zakładce „Oświadczenia” na głównej i na /oswiadczenia/postep strona liczy co noc, a w ciągu dnia przesuwa osobę, gdy ktoś zostanie opublikowany albo odczyt się rozstrzygnie.",
    steps: [
      "Rano otwórz /oswiadczenia/postep i zapamiętaj liczbę opublikowanych.",
      "Wieczorem odśwież: jeśli w ciągu dnia ktoś został opublikowany z oświadczenia, liczba jest większa, a dzisiejszy słupek urósł.",
    ],
    link: "/oswiadczenia/postep",
    area: "public",
  },
  {
    id: "prosba-o-odczyt-skanow-na-stronie-osoby",
    title: "Na stronie osoby prośba o odczytanie kilku skanów oświadczeń",
    description:
      "Nad „Historią powiązań” połowa niezalogowanych czytelników widzi, ile osób strona opublikowała automatycznie w ostatnich 30 dniach, i przycisk „Odczytaj skany” do /oswiadczenia. Druga połowa jej nie widzi, żeby porównać, czy ramka nie zniechęca do reszty strony.",
    steps: [
      "Wyloguj się i otwórz stronę dowolnej osoby w kilku nowych kartach: mniej więcej w co drugiej nad „Historią powiązań” jest ramka z liczbą, „Strony jak ta powstały dzięki czytelnikom” i przyciskiem „Odczytaj skany”, w pozostałych jej nie ma. W jednej karcie zostaje to samo.",
      "Kliknij „Odczytaj skany”: otwiera się /oswiadczenia.",
      "Zaloguj się: ramki nie ma.",
    ],
    area: "public",
  },
  {
    id: "lista-wszystkich-osob-zdejmuje-filtry",
    title: "„Lista wszystkich osób” zdejmuje filtry tabeli",
    description:
      "Na przefiltrowanej tabeli ta pozycja wyszukiwarki zostawiała filtry, więc nic się nie zmieniało, nawet przy „Brak danych”. Teraz tabela pokazuje wszystkich, tak jak po wejściu z innej strony.",
    steps: [
      "Na /eksploruj/tabela?party=PiS wybierz w wyszukiwarce „Lista wszystkich osób”: filtr partii ma zniknąć, a tabela ma pokazać wszystkich.",
    ],
    link: "/eksploruj/tabela?party=PiS",
    area: "public",
  },
  {
    id: "wyszukiwarka-pusta-po-wyborze",
    title: "Wyszukiwarka jest pusta po wybraniu wyniku",
    description:
      "Wybrana pozycja zostawała w polu wyszukiwania, więc kolejne nazwisko trafiało w jej środek, na przykład „Lista wszystkich ospaób”. Teraz po każdym wyborze pole jest puste i można od razu szukać dalej.",
    steps: [
      "Na /eksploruj/tabela wybierz w wyszukiwarce „Lista wszystkich osób”: pole ma być puste. Wpisz nazwisko: ma trafić do pustego pola, a wyszukiwarka ma znaleźć osobę.",
    ],
    link: "/eksploruj/tabela",
    area: "public",
  },
  {
    id: "stanowiska-chmurka-w-kolejnosci-linii",
    title: "Chmurka wykresu „Stanowiska” w kolejności linii",
    description:
      "Wiersze chmurki szły w stałej kolejności, więc „Pozostałe województwa” były na dole, choć ich linia jest najwyżej. Teraz idą tak jak linie w danym miesiącu, od najwyższej.",
    steps: [
      "Otwórz /?widok=stanowiska, wybierz „Województwa” i najedź na ostatni miesiąc: pierwszy wiersz to „Pozostałe województwa”.",
      "Przy „Partie” najedź na listopad 2026, a potem na czerwiec 2021: PO i PiS zamieniają się miejscami, tak jak ich linie.",
    ],
    link: "/?widok=stanowiska",
    area: "public",
  },
  {
    id: "wykres-stanowisk-szybki-po-zalogowaniu",
    title: "Wykres na głównej szybki także po zalogowaniu",
    description:
      "Po zalogowaniu wykres „Zmiany na stanowiskach” ładuje się tak samo szybko jak bez logowania i pokazuje te same liczby.",
    steps: [
      "Zaloguj się i otwórz /?widok=stanowiska: wykres pojawia się tak szybko jak w oknie prywatnym.",
    ],
    link: "/?widok=stanowiska",
    area: "contributor",
  },
  {
    id: "brak-polaczenia-w-panelu-admina",
    title:
      "Panel admina bez sieci: „Brak połączenia z siecią” zamiast błędu 500",
    description:
      "Strona admina otwarta bez połączenia z Firebase, gdy logowanie trzeba było odświeżyć, pokazywała „500 Coś poszło nie tak”. Teraz pokazuje „Brak połączenia z siecią” i przycisk „Odśwież stronę”.",
    steps: [
      "Zamknij koryta.pl na ponad godzinę. Potem w nowej karcie otwórz DevTools, zablokuj securetoken.googleapis.com i wejdź na /admin: jest „408 Brak połączenia z siecią”.",
      "Odblokuj adres i kliknij „Odśwież stronę”: otwiera się panel.",
    ],
    link: "/admin",
    area: "admin",
  },
  {
    id: "link-do-zakladki-na-glownej",
    title: "Link do zakładki na głównej",
    description:
      "Adres strony głównej mówi, która zakładka jest otwarta. Link otwiera tę zakładkę zamiast losowej.",
    steps: [
      "Otwórz /?widok=stanowiska: zawsze otwiera się „Stanowiska”. Tak samo /?widok=oswiadczenia i /?widok=mapa.",
      "Kliknij zakładkę na głównej: adres kończy się na ?widok= z jej nazwą.",
    ],
    link: "/?widok=stanowiska",
    area: "public",
  },
  {
    id: "noc-wysyla-zmiany-firm",
    title: "Noc sama wysyła zmiany firm, które strona już ma",
    description:
      "Nowy publiczny właściciel albo fundator, branże czy forma prawna szły dotąd na stronę firmy tylko ręcznie. Teraz wysyła je noc, po osobach. Zmian nazw i firm, które stałyby się prywatne, nie wysyła.",
    steps: [
      "Rano po nocy otwórz /admin/procesy i rozwiń „Import firm”: drugie uruchomienie z nocy ma liczniki „w paczce” i „zaktualizowanych”, a wstrzymane firmy i nazwy w ostrzeżeniach.",
      "Otwórz stronę Fundacji Agencji Rozwoju Przemysłu: we „Właścicielach” jest Agencja Rozwoju Przemysłu z dopiskiem „Fundator”.",
    ],
    link: "/admin/procesy",
    area: "admin",
  },
  {
    id: "jedna-nazwa-w-tytule-obrazek-podgladu",
    title: "Jedno „Koryta.pl” w tytule karty, obrazek w podglądzie linku",
    description:
      "Tytuł karty kończy się jednym „| Koryta.pl”. Link do /o-nas, /pomoc czy /eksploruj/szpitale ma w podglądzie obrazek serwisu.",
    steps: [
      "Otwórz /o-nas i /eksploruj/szpitale: karta to „O nas | Koryta.pl” i „Rady nadzorcze szpitali publicznych | Koryta.pl”.",
      "Wklej https://koryta.pl/pomoc na Facebooku lub Slacku: podgląd ma obrazek serwisu.",
    ],
    link: "/o-nas",
    area: "public",
  },
  {
    id: "statystyki-kafelki",
    title: "Statystyki: trzy kafelki pod tytułem",
    description:
      "Linki do oświadczeń, rad szpitali i „Pomóż sprawdzać” wyglądają tak samo: kafelek z ikoną, nazwą i jednym zdaniem.",
    steps: [
      "Otwórz /eksploruj/statystyki: pod opisem są trzy kafelki, „Pomóż sprawdzać” ostatni. Każdy prowadzi na swoją stronę.",
    ],
    link: "/eksploruj/statystyki",
    area: "public",
  },
  {
    id: "mapa-strony-bez-daty-24-pazdziernika-1408",
    title: "Mapa strony nie podaje już jednej daty dla tysięcy stron",
    description:
      "24 października skrypt dat przypisał każdej stronie w /sitemap.xml tę samą chwilę, 14:08:20, choć opisy zmieniły się o 15:20 i tylko na części stron. " +
      "Po poprawce (skrypt correct-10-24-stamp) każda z nich ma datę tego, co naprawdę się na niej zmieniło, a ponowne przeliczenie dat już tej chwili nie przywraca.",
    steps: [
      "Po uruchomieniu poprawki i wygaśnięciu cache mapy (do siedmiu godzin, krócej po wdrożeniu) otwórz /sitemap.xml, a jeśli jest spisem kilku map, każdą z nich, i wyszukaj „2026-10-24T14:08:20”: nie ma żadnego wyniku.",
      "Artykuł dodany przed 24 października i od tamtej pory niezmieniany ma datę sprzed tego dnia: 24 października nic się na nim nie zmieniło.",
    ],
    link: "/sitemap.xml",
    area: "admin",
  },
  {
    id: "postep-oswiadczen-w-osobach",
    title:
      "Ilu samorządowców sprawdziły oświadczenia: zakładka na głównej i strona /oswiadczenia/postep",
    description:
      "Na stronie głównej obok „Mapa” i „Stanowiska” (dawniej „Wykres”) jest zakładka „Oświadczenia”: ilu samorządowców z płatną posadą opublikowaliśmy dzięki oświadczeniom, ilu jest w toku, ilu bez oświadczenia, i osobno imienników. Prowadzi do /oswiadczenia/postep z pełnymi liczbami i do pierwszego wpisu na blogu. Która zakładka otwiera się pierwsza, zależy od losowania na sesję (po równo dla trzech). Blog jest w menu i w stopce, a /admin/oswiadczenia ma nad wykresem oświadczeń kolorowy pasek osób.",
    steps: [
      "Otwórz stronę główną w kilku nowych kartach: raz otwiera się „Mapa”, raz „Stanowiska”, raz „Oświadczenia”. Kliknij „Oświadczenia”: nagłówek „Oświadczenia majątkowe” i dwa zdania, co sprawdzamy, liczba opublikowanych, pasek, „osobno imiennicy” i słupki dzień po dniu.",
      "W zakładce kliknij „Pełne dane”: /oswiadczenia/postep z sekcjami „W toku”, „Bez oświadczenia” i „Imiennicy”. „Dowiedz się więcej” prowadzi do wpisu na blogu.",
      "W menu na górze i w stopce jest „Blog”, a na /eksploruj/statystyki kafelek „Oświadczenia majątkowe”.",
      "Jako admin otwórz /admin/oswiadczenia: nad „Oświadczenia według stanu” jest pasek osób w tych samych kolorach.",
    ],
    link: "/oswiadczenia/postep",
    area: "public",
  },
  {
    id: "bez-liczby-osob-przy-wlascicielach",
    title: "Bez liczby w nawiasie przy właścicielach i spółkach zależnych",
    description:
      "Listy „Właściciele” i „Spółki zależne” nie pokazują już liczby w nawiasie po nazwie. Ta liczba nie mówiła, ile osób ma instytucja, tylko ile ich było w grupie na tej jednej stronie, więc przy wszystkich fundatorach Polskiej Fundacji Narodowej stało to samo „(11)”. Wiersze idą teraz alfabetycznie.",
    steps: [
      "Wejdź na stronę dowolnej spółki z właścicielami albo spółkami zależnymi, na przykład PKP SKM: przy nazwach nie ma liczby w nawiasie, a wiersze idą alfabetycznie.",
    ],
    link: "/instytucja/pkp-szybka-kolej-miejska-w-trojmiescie-gdynia-ZBcdQ9tUxVyv0o1mnpLH",
    area: "public",
  },
  {
    id: "ocr-zgodny-ze-strona-bez-czytelnikow",
    title:
      "Data odczytana przez OCR i zgodna ze stroną publikuje osobę bez czytelników",
    description:
      "Gdy program wyraźnie odczyta datę urodzenia z oświadczenia, a strona osoby ma tę samą datę, wycinek nie idzie do czytelników, tylko osoba trafia do kolejki publikacji. Czytelnicy dostają resztę.",
    steps: [
      "Po następnym wgraniu wycinków otwórz /admin/oswiadczenia: kolejka publikacji rośnie, choć nikt nie czytał nowych wycinków.",
    ],
    link: "/admin/oswiadczenia",
    area: "admin",
  },
  {
    id: "fundator-wsrod-wlascicieli",
    title:
      "Fundator fundacji wśród jej właścicieli, a fundacja wśród spółek zależnych fundatora",
    description:
      "Fundacja albo stowarzyszenie, które założyła instytucja publiczna (spółka skarbu państwa, gmina, sam skarb państwa), jest teraz instytucją publiczną. Na stronie fundacji jej fundator stoi we „Właścicielach”, z dopiskiem „Fundator” w drugiej linii (albo „Założyciel”, gdy to nie fundacja). Na stronie fundatora fundacja stoi w „Spółkach zależnych” z dopiskiem „założona”. Na telefonie listy właścicieli i spółek zależnych nie mają już ikon po lewej, żeby zmieściło się więcej nazwy.",
    steps: [
      "Po wgraniu firm wejdź na stronę Fundacji Agencji Rozwoju Przemysłu: ma oznaczenie „Instytucja publiczna”, a we „Właścicielach” Agencję Rozwoju Przemysłu z dopiskiem „Fundator”.",
      "Wejdź na stronę Związku Pracodawców Polska Miedź: KGHM jest tam z dopiskiem „Założyciel”.",
      "Wejdź na stronę Totalizatora Sportowego: w „Spółkach zależnych” są Fundacja LOTTO i Fundacja Totalizatora Sportowego z dopiskiem „założona”.",
      "Na telefonie (albo w oknie węższym niż 600 px) listy „Właściciele” i „Spółki zależne” nie mają ikon po lewej. Na komputerze ikony zostają.",
    ],
    link: "/instytucja/fundacja-agencji-rozwoju-przemyslu-warszawa-Esw3DSdEyca7AM6VmPWo",
    area: "public",
  },
  {
    id: "mapa-strony-osobno-dla-kazdego-typu",
    title:
      "Mapa strony ma osobny plik dla osób, instytucji, artykułów i reszty",
    description:
      "Plik /sitemap.xml wymieniał wszystkie adresy witryny naraz. Teraz jest spisem czterech map: osób, instytucji, artykułów i pozostałych stron razem z wpisami bloga. " +
      "Google ocenia, czy wierzyć datom ostatniej zmiany, osobno dla każdego pliku, więc dokładne daty osób nie tracą już przez daty instytucji, które zmieniają się częściej. W Search Console widać też, ile stron każdego typu jest w indeksie.",
    steps: [
      "Otwórz /sitemap.xml: zamiast listy stron są cztery linki, do /sitemap-osoby.xml, /sitemap-instytucje.xml, /sitemap-artykuly.xml i /sitemap-strony.xml.",
      "Otwórz każdy z nich: w pierwszym są tylko adresy /osoba/, w drugim /instytucja/, w trzecim /artykul/, a w czwartym strona główna, pozostałe stałe strony i wpisy bloga. Przy adresach osób, instytucji i artykułów stoi „lastmod” z datą.",
      "Otwórz /robots.txt: na końcu stoi „Sitemap: https://koryta.pl/sitemap.xml”.",
    ],
    link: "/sitemap.xml",
    area: "admin",
  },
  {
    id: "automat-publikuje-tylko-z-platna-posada",
    title:
      "Automat publikuje z oświadczeń tylko osoby na płatnej posadzie publicznej",
    description:
      "Strona sama publikuje osobę z odczytanego oświadczenia tylko wtedy, gdy ma na stronie pracę albo funkcję w firmie, o której wiadomo, że należy do sektora publicznego, i za którą ktoś płaci. Sama kandydatura nie wystarcza: oświadczenie składa każdy radny. Z tego samego powodu czytelnicy dostają teraz do odczytania najpierw wycinki tych osób, które taką posadę mają.",
    steps: [
      "Wejdź na /admin/oswiadczenia i rozwiń sekcję „Nie do publikacji”: osoby bez takiej posady mają powód „brak płatnego stanowiska”.",
      "Rozwiń taki wiersz: notatka mówi, że po dodaniu posady osoba wróci do wstrzymanych, a „Opublikuj ręcznie” publikuje ją od razu.",
      "Naciśnij „Opublikuj z kolejki”: taka osoba nie wychodzi, zostaje w „Nie do publikacji”.",
      "Otwórz stronę takiej osoby i opublikuj ją ręcznie: to działa jak dotąd, automat nikomu nie blokuje publikacji.",
    ],
    link: "/admin/oswiadczenia",
    area: "admin",
  },
  {
    id: "dzialaj-z-nami-na-telefonie",
    title: "„Działaj z nami” wraca na stronę główną na telefonie",
    description:
      "Na telefonie pod wyszukiwarką na stronie głównej znowu jest przycisk „Działaj z nami”, prowadzący na /oswiadczenia. Jest tak szeroki jak pole wyszukiwania i stoi dokładnie pod nim, a nie bardziej z lewej. Na komputerze stoi trochę bliżej wyszukiwarki.",
    steps: [
      "Na telefonie (albo w oknie węższym niż 600 px) wejdź na stronę główną: pod wyszukiwarką jest „Działaj z nami”, na całą szerokość pola, z krawędziami w linii z jego krawędziami, a pod nim zaczyna się mapa.",
      "Kliknij go: otwiera się /oswiadczenia.",
      "Na komputerze przycisk stoi obok wyszukiwarki, jak dotąd, tylko bliżej niej.",
    ],
    link: "/",
    area: "public",
  },
  {
    id: "oswiadczenia-link-do-biezacego-wycinka",
    title: "Na /oswiadczenia link prowadzi do oświadczenia wycinka na ekranie",
    description:
      "„Zobacz całe oświadczenie” pod kartą otwierało oświadczenie poprzedniego, już odczytanego wycinka. Teraz link jest na dole karty i prowadzi do oświadczenia wycinka, który właśnie widać, od pierwszego wycinka.",
    steps: [
      "Na /oswiadczenia pod polem daty jest „Zobacz całe oświadczenie” z adresem BIP-u. Otwórz go: w oświadczeniu jest ta sama linijka z datą urodzenia co na karcie.",
      "Wpisz datę albo kliknij „Pomiń”: link na nowej karcie prowadzi do nowego oświadczenia, a linijka „Zapisane: …” pod kartą nie ma już linku.",
    ],
    link: "/oswiadczenia",
    area: "contributor",
  },
  {
    id: "automat-w-aktywnosci-i-statystykach",
    title: "Publikacje automatu widać na /aktywnosc i w statystykach",
    description:
      "Osób, które automat opublikował sam, nie było nigdzie w aktywności. Teraz /aktywnosc ma ich wiersz „Automat” z dopiskiem „oświadczenia majątkowe” i chip „Automat”, a „Opublikowane osoby” w statystykach i liczba z ostatnich 30 dni liczą je razem z publikacjami ludzi, poza rankingiem.",
    steps: [
      "Na /aktywnosc znajdź wiersz „Automat” z dopiskiem „oświadczenia majątkowe”, „opublikował N osób”. Chip „Automat” zostawia tylko te wiersze, a nad listą jest „… zmian od M osób i automatu”.",
      "Na /eksploruj/statystyki pod „Opublikowane osoby” jest „w tym N automatycznie”, a w rankingu nie ma automatu.",
    ],
    link: "/aktywnosc",
    area: "contributor",
  },
  {
    id: "automat-publikuje-do-50-osob-dziennie",
    title: "Automat publikuje do 50 osób dziennie",
    description:
      "Publikowanie automatyczne z oświadczeń majątkowych było wyłączone. Teraz serwis sam publikuje do 50 szkiców dziennie, gdy odczytana data urodzenia zgadza się z datą na stronie osoby.",
    steps: [
      "Na /admin/oswiadczenia „Dziś” pokazuje, ilu osób automat opublikował dziś, „z 50”, z paskiem zamiast kratek.",
    ],
    link: "/admin/oswiadczenia",
    area: "admin",
  },
  {
    id: "dzialaj-z-nami-na-oswiadczenia",
    title: "„Działaj z nami” i koryta.pl/start prowadzą na /oswiadczenia",
    description:
      "Odczytywanie dat z oświadczeń to zadanie, które każdy może zacząć od razu, bez konta, więc tam prowadzi teraz „Działaj z nami” w pasku u góry i na stronie głównej. Krótki adres koryta.pl/start do udostępniania też tam przekierowuje, a na dole /oswiadczenia jest link do pozostałych sposobów pomocy na /pomoc.",
    steps: [
      "Na komputerze kliknij „Działaj z nami” w pasku u góry: otwiera się /oswiadczenia. Wróć na stronę główną i kliknij przycisk „Działaj z nami” obok wyszukiwarki: też /oswiadczenia.",
      "Wpisz w pasek adresu koryta.pl/start: przeglądarka przechodzi na /oswiadczenia.",
      "Na /oswiadczenia przewiń na sam dół: pod kreską jest „Sprawdź inne sposoby pomocy na stronie - koryta.pl/pomoc”. Kliknij link: otwiera się /pomoc. Gdy nie ma już nic do odczytania, tej linijki nie ma, bo karta „Na razie wszystko odczytane” ma własny przycisk do /pomoc.",
    ],
    link: "/oswiadczenia",
    area: "public",
  },
  {
    id: "oswiadczenia-data-osiem-cyfr",
    title: "Pole daty na /oswiadczenia samo wstawia kropki i czeka na 8 cyfr",
    description:
      "W pole daty wpisuje się same cyfry, a kropka pojawia się sama zaraz po dniu i po miesiącu: 15071979 to 15.07.1979. Część daty nic nam nie daje, więc przycisk zostaje „Pomiń”, dopóki nie ma wszystkich 8 cyfr, a gdy ktoś przestanie pisać wcześniej, przy etykiecie pola pojawia się „Wpisz wszystkie 8 cyfr.”.",
    steps: [
      "Na /oswiadczenia wpisz 15: w polu od razu jest 15. z kropką. Wpisz dalej 0719: pole pokazuje 15.07.19, a przycisk dalej „Pomiń”. Po około 3 sekundach przy „Data urodzenia” pojawia się „Wpisz wszystkie 8 cyfr.”. Dopisz 79: pole pokazuje 15.07.1979, obok jest „15 lipca 1979”, a przycisk zmienia się w „Zapisz”.",
      "Wpisz część daty i naciśnij Enter: nic nie znika, a napis przy etykiecie robi się czerwony. Kliknij wtedy „Pomiń”: pojawia się następny wycinek.",
    ],
    link: "/oswiadczenia",
    area: "public",
  },
  {
    id: "oswiadczenia-powod-logowania-po-dziesieciu",
    title:
      "Na telefonie /oswiadczenia po 10 odczytach sam pokazuje, po co się zalogować",
    description:
      "Na telefonie powód, by się zalogować, czeka pod „?” obok „Zaloguj się”, więc osoby bez konta go nie widziały. Teraz po 10 odczytach otwiera się sam, raz w danej przeglądarce i tylko u kogoś, kto nie otworzył go wcześniej.",
    steps: [
      "Na telefonie, w oknie prywatnym, zapisz 10 dat na /oswiadczenia: po dziesiątej pod paskiem „Sprawdzono” otwiera się „Zaloguj się, by zapisać znalezione daty”, klawiatura się chowa, a ramka staje na środku ekranu. Zamknij ją przyciskiem „?” i zapisz kolejną datę: już się nie otwiera.",
    ],
    link: "/oswiadczenia",
    area: "public",
  },
  {
    id: "oswiadczenia-czerwone-zaloguj-sie",
    title: "Czerwony przycisk „Zaloguj się” na /oswiadczenia",
    description:
      "Osoba bez konta nie zauważyła prośby o zalogowanie, bo przycisk miał ten sam kolor co pasek z liczbami obok. Teraz „Zaloguj się” przy pasku „Sprawdzono” i „Znaleziono” jest czerwony.",
    steps: [
      "W oknie prywatnym zapisz jedną datę na /oswiadczenia: nad wycinkiem pojawia się pasek z czerwonym przyciskiem „Zaloguj się”. Po zalogowaniu jest tam zielony przycisk „Zobacz listę”, jak wcześniej.",
    ],
    link: "/oswiadczenia",
    area: "public",
  },
  {
    id: "opublikuj-z-kolejki-w-aktywnosci",
    title: "„Opublikuj z kolejki” liczy się jako publikacja admina",
    description:
      "Osób opublikowanych przyciskiem „Opublikuj z kolejki” na /admin/oswiadczenia nie było na /aktywnosc ani w „Opublikowane osoby” na /eksploruj/statystyki. Teraz liczą się tam jako publikacja admina, który kliknął; to, co automat publikuje sam, dalej się nie liczy.",
    steps: [
      "Tylko jeśli i tak chcesz opublikować czekające osoby: kliknij „Opublikuj z kolejki” na /admin/oswiadczenia. Po kilku minutach /aktywnosc ma wpis z Twoim imieniem i tą osobą, a na /eksploruj/statystyki publikacja jest w „Opublikowane osoby”, także w Twoim wierszu rankingu.",
    ],
    link: "/admin/oswiadczenia",
    area: "admin",
  },
  {
    id: "waskie-strony-na-srodku-ekranu",
    title: "Wąskie strony są na środku ekranu",
    description:
      "Strony węższe niż kolumna serwisu, np. /oswiadczenia, /tematy, /admin/zadania i /admin/wyszukiwania, stały przy lewej krawędzi, a obok zostawało puste miejsce. Teraz są na środku.",
    steps: [
      "Na szerokim ekranie otwórz /oswiadczenia, /tematy i /admin/zadania: treść ma po obu stronach tyle samo wolnego miejsca.",
    ],
    link: "/oswiadczenia",
    area: "public",
  },
  {
    id: "oswiadczenia-znalezione-osoby",
    title: "Lista osób, które znaleziono dzięki Twoim odczytom",
    description:
      "Zalogowana osoba widzi przy liczniku „Sprawdzono” i „Znaleziono” na /oswiadczenia przycisk „Zobacz listę”. Prowadzi on do /oswiadczenia/znalezione: tam są osoby znalezione dzięki Twoim odczytom, z linkiem do strony, urzędem z oświadczenia i informacją, czy strona jest już opublikowana.",
    steps: [
      "Zaloguj się i zapisz datę na /oswiadczenia. Pasek nad wycinkiem ma po prawej „Znalezione osoby zapisujemy na Twoim koncie” i przycisk „Zobacz listę”; na telefonie sam przycisk i „?”.",
      "Kliknij „Zobacz listę”. Na /oswiadczenia/znalezione każda osoba ma link do swojej strony, urząd z oświadczenia i „Opublikowana” albo „Szkic”. Gdy nikogo jeszcze nie ma, strona mówi, kiedy osoba trafia na listę.",
      "Wyloguj się i otwórz /oswiadczenia/znalezione: strona prosi o zalogowanie i po nim wraca na listę.",
    ],
    link: "/oswiadczenia/znalezione",
    area: "public",
  },
  {
    id: "admin-oswiadczenia-majatkowe",
    title: "Panel admina pokazuje, jak idzie odczytywanie dat z oświadczeń",
    description:
      "Nowa strona /admin/oswiadczenia: pasek oświadczeń według stanu, pod nim droga od kandydatury do publikacji, zakończona tym, ile osób automat opublikował dziś, a niżej sporne wycinki, daty inne niż na stronie, wstrzymane publikacje i ostatnio opublikowane osoby. Przycisk „Opublikuj z kolejki” publikuje od razu do 25 czekających osób, ponad dzienny limit, także przy wyłączonym publikowaniu automatycznym. Strony przechodzą te same sprawdzenia co przy publikacji automatycznej, w czasie importu osób (w tym nocnego, od 3:00 do 9:00) przycisk nikogo nie publikuje, a „Dziś” liczy tylko publikacje automatyczne. Otwarty wiersz spornego wycinka albo innej daty pokazuje wycinek, odczyty czytelników i strony osób, przy innej dacie także to, kto ją ustalił, a przy spornym wycinku daty ze stron są ukryte, dopóki się ich nie odkryje. Na jego dole admin przyjmuje datę, uznaje wycinek za nieczytelny albo go wycofuje. Data przyjęta przez admina sama nikogo nie publikuje ani nie podpina oświadczenia: szkic z tą datą trafia do wstrzymanych publikacji, a strona już publiczna zostaje bez zmian.",
    steps: [
      "W menu Admin wybierz „Oświadczenia majątkowe” (albo kafelek na /admin). Na górze jest pasek „Oświadczenia według stanu”, pod nim pięć etapów i „Dziś”: ile osób automat opublikował dziś z dziennego limitu. Dopóki limit wynosi 0 (tak jest po wdrożeniu), „Dziś” mówi „publikowanie automatyczne wyłączone”. Gdy ktoś czeka w kolejce, pod „Dziś” jest przycisk „Opublikuj z kolejki”, także przy limicie 0. Przed pierwszą przesyłką paska nie ma, etapy stoją na zerze, a zamiast list strona mówi „Zadanie jeszcze niczego nie przesłało”.",
      "Tylko jeśli chcesz opublikować czekające osoby, bo publikacja działa od razu: poza godzinami 3:00-9:00 kliknij „Opublikuj z kolejki”. Pytanie ma brzmieć „Opublikować teraz … z kolejki?”, a przy ustawionym limicie „… z kolejki, ponad dzisiejszy limit?”. Po „Opublikuj” komunikat mówi, ile osób opublikowano, ile wstrzymano i ile jeszcze czeka, a „Dziś” się nie zmienia. Opublikowane osoby są w „Opublikowane ostatnio”, a ich otwarty wiersz mówi „opublikowana przez administratora”.",
      "Gdy w sekcji „Sporne wycinki” jest choć jeden wiersz (wycinek trafia tam dopiero po kilku odpowiedziach czytelników bez zgody, a po pierwszej przesyłce, dopóki sporu nie ma, lista mówi „Żadnego sporu.”), otwórz go: ma pokazać wycinek, odczyty i strony bez ich dat, które pokazuje dopiero przycisk „Pokaż daty ze stron”. Nie podejmuj decyzji na próbę: każda od razu działa, a przyjęta data trafia do porównania ze stronami.",
    ],
    link: "/admin/oswiadczenia",
    area: "admin",
  },
  {
    id: "osoba-oswiadczenia-majatkowe",
    title: "Strona osoby pokazuje jej oświadczenia majątkowe z BIP",
    description:
      "Gdy oświadczenie majątkowe z BIP potwierdza datę urodzenia osoby, pod jej danymi jest jedna linia, że data się zgadza, a przy stronie opublikowanej automatycznie także kiedy ją opublikowano. Same oświadczenia są pierwszymi kartami w sekcji z artykułami, która przy artykułach i oświadczeniach nazywa się „Prasa i dokumenty”.",
    steps: [
      "Otwórz stronę osoby z sekcji „Opublikowane ostatnio” na /admin/oswiadczenia. Przy stronie, którą opublikował automat (otwarty wiersz mówi „opublikowana automatycznie”; to czeka na włączenie publikowania automatycznego), pod danymi osoby ma być linia „Strona opublikowana automatycznie …: data urodzenia zgadza się z oświadczeniem majątkowym” (przy dwóch i więcej „z oświadczeniami majątkowymi”), a (i) obok mówi, jak odczytujemy daty. Strona opublikowana przyciskiem „Opublikuj z kolejki” (wiersz mówi „opublikowana przez administratora”) i strona, która była już publiczna, gdy odczyt potwierdził datę, mają samą linię „Data urodzenia zgadza się z …”, bez słowa o publikacji automatycznej; strony już publiczne przegląd tylko liczy („już publiczne, data się zgadza”).",
      "Kliknij link w tej linii: strona ma zjechać do sekcji „Prasa i dokumenty” (bez artykułów: „Oświadczenie majątkowe”, a przy dwóch i więcej „Oświadczenia majątkowe”), gdzie karta oświadczenia otwiera BIP w nowej karcie.",
    ],
    area: "admin",
  },
  {
    id: "oswiadczenia-odczytaj-date-urodzenia",
    title: "Odczytaj datę urodzenia z oświadczenia majątkowego",
    description:
      "Nowa strona /oswiadczenia: przepisujesz datę urodzenia z wyciętej linijki oświadczenia majątkowego, a strona mówi, jak zrozumiała wpisaną datę. Bez konta też można czytać: odczyty zapisujemy w przeglądarce i przechodzą na konto po zalogowaniu.",
    steps: [
      "Otwórz /oswiadczenia: pod wycinkiem jest pole „Data urodzenia” i przycisk „Pomiń”. Wpisz datę, którą widzisz na wycinku - przycisk zmienia się w „Zapisz”, a przy etykiecie pola pojawia się ta sama data słownie. Zapisz: pod następnym wycinkiem ma być „Zapisane: ...” z tą datą i link „Zobacz całe oświadczenie”. Nie wpisuj daty, której nie widzisz - kliknij wtedy „Pomiń”.",
      "Otwórz /oswiadczenia w oknie prywatnym: wycinek widać bez logowania i nic nie prosi o konto. Po pierwszej zapisanej dacie nad wycinkiem pojawia się pasek „Sprawdzono” i „Znaleziono” z przyciskiem „Zaloguj się”, który otwiera logowanie na tej stronie. Na telefonie obok jest „?”, który rozwija pod paskiem, po co się logować; na komputerze ten tekst stoi obok przycisku.",
      "Zapisz kilka dat: „Znaleziono” rośnie od razu po każdej, bez czekania na innych czytających. Ta sama osoba liczy się raz, a data inna niż data urodzenia na stronie tej osoby się nie liczy.",
      "Na /pomoc, w „Więcej do sprawdzania”, karta „Odczytuj daty urodzenia z oświadczeń” ma znaczek „bez konta” i prowadzi na /oswiadczenia.",
    ],
    link: "/oswiadczenia",
    area: "public",
  },
  {
    id: "formularz-spolki-branze-bez-skarbu-panstwa",
    title: "Formularz spółki pyta o branże, a „Skarb Państwa” idzie za wykazem",
    description:
      "Pole „Kategorie” w „Zaproponuj zmianę” spółki nazywa się teraz „Branże” i nie ma w nim „Skarb Państwa”: tę kategorię bierzemy z wykazu Prokuratorii Generalnej, także dla spółek, którym ktoś ręcznie ustawił branżę, a zapisanie zmian jej nie usuwa.",
    steps: [
      "Na stronie dowolnej spółki kliknij „Zaproponuj zmianę” i rozwiń „Branże”: lista kończy się na „Obronność”, bez „Skarb Państwa”.",
      "Po najbliższym wgraniu danych spółek strona PGE ma pod nazwą „Energetyka” i „Skarb Państwa”, choć jej branżę ustawiono ręcznie.",
    ],
    link: "/instytucja/pge-polska-grupa-energetyczna-lublin-4iiXnBPg693G0zqNkIlt",
    area: "contributor",
  },
  {
    id: "tabela-dopasowane-firmy",
    title: "Tabela wyróżnia firmy, przez które osoba pasuje do filtrów",
    description:
      "Przy filtrze kategorii, wybranych firm albo siedziby firmy w kolumnie „Firmy” na początek wychodzą firmy, przez które osoba jest w wynikach, wypełnione na zielono, z ikoną kategorii z paska filtrów. Przy „Obecnie zatrudnieni w wybranych” tylko te, w których pracuje teraz. Jeśli żadna z jej firm nie należy do kategorii, ale jest własnością firmy, która należy, przerywana ramka nazywa tę firmę: „grupa TAURON POLSKA ENERGIA (Katowice)”. Przy filtrze regionu wyróżnione są firmy z siedzibą w regionie i starty w wyborach w nim. Tak samo w /eksploruj/nowe.",
    steps: [
      "Otwórz /eksploruj/tabela z kategorią „Obronność” i „Obecnie zatrudnieni w wybranych”. W każdym wierszu pierwsza firma jest na zielonym tle i ma tarczę, a dymek nad nią mówi „pasuje do filtrów”.",
      "Zmień kategorię na „Energetyka”. W części wierszy jest przerywana ramka „grupa …” z nazwą spółki energetycznej, do której należy firma tej osoby.",
      "Wyczyść kategorię i wybierz region, np. Kraków. Wyróżnione są firmy z siedzibą w Krakowie i starty w wyborach w Krakowie, bez ikony kategorii.",
      "Bez filtrów firm i regionu żadna firma nie jest wyróżniona, a kolejność jest jak dotąd.",
    ],
    link: "/eksploruj/tabela?category=obronnosc&currentlyEmployed=selected",
    area: "public",
  },
  {
    id: "kolejka-strona-osoby",
    title: "„Eksploruj nowe” pokazuje pod tabelą całą stronę osoby",
    description:
      "Pod wierszem z osobą /eksploruj/nowe nie ma już osobnych kart kolejki, tylko ta sama strona, którą osoba ma pod swoim adresem: historia powiązań z „Dodaj” i źródłami, zmiany na stanowisku, notatki, graf, fakty z artykułów i dyskusja. Kroki „Notatka” i „Głos” odhaczają się po zapisaniu notatki i po głosie z nagłówka strony, a zaproponowana zmiana jest podglądem tylko przy osobie, której dotyczy. Mapy i pojedynczych przycisków wyszukiwania nie ma, tak jak na stronie osoby: „Eksploruj” w wierszu dalej otwiera wszystkie wyszukiwania naraz.",
    steps: [
      "Otwórz /eksploruj/nowe. Pod tabelą z jedną osobą ma być jej strona: imię i nazwisko, partia, „Historia powiązań” z przyciskiem „Dodaj”, niżej notatki, graf i dyskusja.",
      "Zapisz notatkę na stronie osoby - krok „Notatka” na górze ma się odhaczyć. Na komputerze zagłosuj strzałką w nagłówku strony - ma się odhaczyć „Głos”, a głos w wierszu tabeli ma pokazać to samo.",
      "Kliknij „Zaproponuj zmianę” w nagłówku strony i wyślij zmianę - strona ma pokazać jej podgląd. Kliknij „Następna osoba” - przy następnej osobie podglądu ma nie być.",
    ],
    link: "/eksploruj/nowe",
    area: "contributor",
  },
  {
    id: "wyszukiwania-podpowiedz-udzialy",
    title: "Dymek wykresu wyszukiwań w udziałach podaje procenty",
    description:
      "W widoku „Udział” dymek nad kolumną pokazywał liczbę wyszukiwań z dopisanym „%”, np. „19%” zamiast 50%. Teraz podaje udział w kolumnie i liczbę: „50% (19)”.",
    steps: [
      "Na /admin/wyszukiwania, w widoku „Udział”, najedź na kolumnę. Procenty w dymku mają się sumować do około 100%, a w nawiasie ma być liczba wyszukiwań. W widoku „Liczba” dymek podaje same liczby.",
    ],
    link: "/admin/wyszukiwania",
    area: "admin",
  },
  {
    id: "wyszukiwarka-nazwa-w-cudzyslowie",
    title:
      "Wyszukiwarka znajduje spółkę po słowie w cudzysłowie, po mieście i po numerze KRS",
    description:
      'Słowo w cudzysłowie w nazwie z KRS, np. STADNINA KONI "KRASNE" albo HUTA"KOŚCIUSZKO", jest teraz zwykłym słowem nazwy: wystarczy wpisać „krasne” albo „kościuszko”. To samo z kropkami i przecinkami między słowami. Miasto w nawiasie na końcu nazwy spółki działa razem z innym słowem z nazwy, np. „wodociągów myślibórz” albo „orlen płock”, ale sama nazwa miasta dalej pokazuje miasto, a nie wszystkie spółki z niego. Wklejony dziesięciocyfrowy numer KRS podpowiada spółkę z tym numerem.',
    steps: [
      'Gdy nazwy zostaną przeindeksowane po wdrożeniu, wpisz w wyszukiwarkę „krasne” - ma się pojawić STADNINA KONI "KRASNE". Tak samo „sanikom”, „krepol” i „prema” mają znaleźć swoje spółki, a „orlen płock” spółki Orlenu z Płocka.',
      "Wpisz „wodociągów myślibórz” - ma się pojawić PRZEDSIĘBIORSTWO WODOCIĄGÓW I KANALIZACJI (Myślibórz). Samo „myślibórz” ma pokazać Myślibórz i tylko te spółki, które mają to miasto w samej nazwie, a nie w nawiasie.",
      'Wklej „0000029741” - pierwszą podpowiedzią ma być PRZEDSIĘBIORSTWO GOSPODARKI KOMUNALNEJ "SANIKOM" (Lubawka).',
    ],
    link: "/",
    area: "public",
  },
  {
    id: "kategoria-skarb-panstwa",
    title: "Spółki Skarbu Państwa da się wybrać w filtrze kategorii",
    description:
      "Na liście kategorii, za sektorami, jest „Skarb Państwa”: spółki z wykazu spółek z udziałem Skarbu Państwa Prokuratorii Generalnej, z każdym udziałem. To nie sektor, tylko właściciel, więc spółka ma go obok swojego sektora (PKP S.A.: „Koleje” i „Skarb Państwa”), a wykres „Branże” na stronie głównej go nie liczy. Spółki dostają tę kategorię z najbliższym wgraniem danych spółek.",
    steps: [
      "Otwórz tabelę, kliknij „Filtry” i na liście „Typ podmiotu” (tak nazywa się filtr kategorii) wybierz „Skarb Państwa” - ma być ostatnia. Na pasku ma się pojawić „Skarb Państwa”, a w tabeli osoby ze spółek Skarbu Państwa.",
      "Otwórz stronę PKP S.A. - pod nazwą mają być dwie kategorie, „Koleje” i „Skarb Państwa”, a kliknięcie „Skarb Państwa” ma otworzyć tabelę z tym filtrem.",
      "Na stronie głównej w wykresie „Branże” nie ma linii „Skarb Państwa”.",
    ],
    link: "/eksploruj/tabela?category=skarb-panstwa",
    area: "public",
  },
  {
    id: "wyszukiwania-jak-sie-koncza",
    title: "Wykres: jak kończą się wyszukiwania",
    description:
      "Na górze /admin/wyszukiwania jest wykres skuteczności wyszukiwarki. Każde wyszukiwanie z okna liczy się raz, po tym, czym się skończyło: otwarto wynik, znaleziono coś, ale nic nie otwarto, albo nic nie znaleziono. Duża liczba to udział wyszukiwań, w których ktoś coś otworzył. Kolumny pokazują udziały dzień po dniu, a przełączniki w karcie zmieniają je na tygodnie albo na liczby wyszukiwań. Okno (7, 30, 90, 180 dni) i „Tylko niezalogowani” stoją teraz nad wykresem i dotyczą też listy zapytań.",
    steps: [
      "Wejdź na /admin/wyszukiwania (widzi ją tylko właściciel serwisu). Nad listą zapytań ma być karta „Jak kończą się wyszukiwania”: duży procent przy „Otwarto wynik”, obok dwa mniejsze, a pod nimi kolumny dzień po dniu w trzech kolorach, każda do 100%. Najedź na kolumnę - dymek ma podać liczby z tego dnia.",
      "Kliknij w karcie „Tygodnie”, potem „Liczba”. Kolumny mają się zsumować w tygodnie od poniedziałku, a ich wysokość ma pokazywać liczbę wyszukiwań. Dymek nad tygodniem podaje jego dni, np. „19-25 paź”.",
      "Włącz „Tylko niezalogowani” nad kartą. Procenty i kolumny mają się przeliczyć dla samych niezalogowanych.",
    ],
    link: "/admin/wyszukiwania",
    area: "admin",
  },
  {
    id: "statystyki-kolumny-po-zmianie-zakresu",
    title: "„Co się działo w bazie” przy 7 dniach i po zmianie zakresu",
    description:
      "Wykres na /eksploruj/statystyki rysował przy 7 dniach kolumny na prawie całą szerokość dnia, a po zmianie zakresu wybierał daty do podpisania według starego zakresu. Teraz kolumna ma najwyżej 48 pikseli, a podpisy idą za zakresem.",
    steps: [
      "Wejdź na /eksploruj/statystyki i przy „Kto tworzy koryta.pl” wybierz „7 dni”. Kolumny wykresu „Co się działo w bazie” mają być wąskie, z odstępami.",
      "Wybierz „90 dni”, potem „30 dni”. Za każdym razem daty pod wykresem mają pasować do kolumn, a ostatnia data nie może być ucięta.",
    ],
    link: "/eksploruj/statystyki",
    area: "public",
  },
  {
    id: "tabela-wynik-wyborow",
    title: "Tabela pokazuje osobno, kto wybory wygrał, a kto przegrał",
    description:
      "Na górze listy w polu „Wybory” jest „Pokaż: Kandydowali / Wygrali / Przegrali”. „Wygrali” to osoby, które w tych wyborach zdobyły mandat, „Przegrali” - te, które przegrały we wszystkich swoich startach w tych wyborach. Wyniki pochodzą z PKW.",
    steps: [
      "Otwórz tabelę, kliknij „Filtry”, w polu „Wybory” wybierz „Sejm i Senat 2023” i u góry listy kliknij „Wygrali”. Na pasku ma być „Wygrali: Sejm i Senat 2023”, pole ma się nazywać „Wybory: wygrali”, a w każdym wierszu zielony start ze znaczkiem wygranej.",
      "Kliknij „Przegrali” - zielone starty mają być bez znaczka, a dymek ma mówić „Nie wybrany”.",
      "Krzyżyk na filtrze na pasku ma usunąć i wybory, i wynik - tabela wraca do wszystkich osób.",
    ],
    link: "/eksploruj/tabela?election=parliament-2023&electionResult=won",
    area: "public",
  },
  {
    id: "tabela-filtr-wyborow",
    title: "Tabela filtruje osoby po wyborach, w których kandydowały",
    description:
      "W „Filtrach” tabeli jest nowe pole „Wybory”: wybierz np. „Sejm i Senat 2023”, a tabela pokaże wszystkich, którzy w 2023 roku kandydowali do Sejmu albo do Senatu. Kilka wyborów naraz to osoby z którychkolwiek z nich. W kolumnie „Wybory” start, który pasuje do filtra, jest zielony, a wygrane mają znaczek. Niezalogowani widzą tylko opublikowane kandydatury.",
    steps: [
      "Otwórz tabelę, kliknij „Filtry” i w polu „Wybory” wybierz „Sejm i Senat 2023”. Na pasku ma się pojawić „Wybory: Sejm i Senat 2023”, a w kolumnie „Wybory” każdej osoby zielony start z 2023 roku.",
      "Dodaj „Samorządowe 2024” - na pasku ma być „Wybory: 2”, a tabela ma pokazać osoby z którychkolwiek z tych wyborów. Krzyżyk na tym filtrze ma wrócić do wszystkich osób.",
      "Najedź na start ze znaczkiem - dymek ma mówić „Wybrany”.",
      "Skopiuj link przyciskiem udostępniania i otwórz go w oknie prywatnym - ma pokazać ten sam filtr, a w tabeli tylko opublikowane osoby z opublikowaną kandydaturą.",
    ],
    link: "/eksploruj/tabela?election=parliament-2023",
    area: "public",
  },
  {
    id: "powiazania-na-stronie-rewizji",
    title: "Strona rewizji wpisu pokazuje jego powiązania i ich historię",
    description:
      "Propozycje zmian w powiązaniach i szkice powiązań nie trafiały do historii wpisu, więc strona osoby mogła czekać na decyzje, choć jej historia mówiła, że nic nie czeka. Teraz pod „Historią zmian” jest sekcja „Powiązania”: każde powiązanie z historią swoich rewizji, propozycje do zatwierdzenia albo odrzucenia, szkice do opublikowania, a pasek u góry strony mówi, ile czeka.",
    steps: [
      "Otwórz stronę rewizji Huberta Papaja - pod tytułem pasek „Powiązania czekają na decyzję” mówi, ile propozycji i szkiców czeka, a „Przejdź do powiązań” przewija do sekcji.",
      "W sekcji „Powiązania” filtr „Czekają” pokazuje tylko to, co czeka, a pierwsze powiązanie jest otwarte: jego rewizje od najnowszej, „Zatwierdź” i „Odrzuć” przy propozycjach, „Opublikuj powiązanie” przy szkicu.",
      "Na stronie rewizji wpisu, przy którym nic nie czeka, sekcja ma jedną linijkę „Żadne powiązanie nie czeka na decyzję.”, a „Wszystkie (n)” rozwija wszystkie powiązania.",
    ],
    link: "/admin/rewizje/jzPDzeNZMhPFPD2DH0ut",
    area: "admin",
  },
  {
    id: "urzad-kandydatury-nie-czeka-na-komitet",
    title: "Urząd i wynik kandydatury nie czekają na zatwierdzenie komitetu",
    description:
      "Gdy import nazywał urząd kandydatury zapisanej jako „Samorząd”, a w tym samym wierszu przychodził komitet spoza naszej listy (zwykle lokalny KWW), cała zmiana czekała na zatwierdzenie i strona dalej pokazywała „Samorząd”. Teraz urząd i wynik z danych PKW zapisują się od razu, także w kandydaturze zapisanej bez urzędu, jeśli w tym roku były tylko jedne wybory, a do zatwierdzenia w /admin/rewizje zostaje sam komitet.",
    steps: [
      "Na stronie Roberta Marka Starzyńskiego kliknij „Wyślij dane” i poczekaj, aż przebieg się skończy - kandydatury mają mówić „Wójt”, „Rada gminy” i „Rada powiatu” zamiast „Samorząd”, a w /admin/rewizje#powiazania jego propozycje mają dodawać już tylko komitet.",
    ],
    link: "/osoba/robert-marek-starzynski-u2pkEx0hJEiW9W5EGjSA",
    area: "admin",
  },
  {
    id: "komisja-rewizyjna-zamiast-rady-nadzorczej",
    title: "Komisja rewizyjna stowarzyszenia nie jest już radą nadzorczą",
    description:
      "Rejestr.io podaje każde miejsce w organie nadzoru tak samo, więc 979 miejsc w komisjach rewizyjnych 366 instytucji, głównie stowarzyszeń, cechów i izb, było podpisanych „Rada Nadzorcza”. Teraz podpis bierze nazwę organu z KRS, a lata pracy liczą się jak dotąd. Przy okazji wiersz z radą społeczną szpitala albo komisją rewizyjną pokazuje już, kto wcześniej zajmował to miejsce.",
    steps: [
      "Wejdź na stronę Związku Miast Polskich i sprawdź w „Historii powiązań”, że członkowie organu nadzoru są podpisani „Komisja Rewizyjna”, a nie „Rada Nadzorcza”. Tak samo mają mówić linie grafu po kliknięciu „Opisy powiązań” i to samo powiązanie na stronie każdej z tych osób.",
      "Wejdź na stronę spółki z prawdziwą radą nadzorczą (np. PKP SKM w Trójmieście) i sprawdź, że tam nadal jest „Rada Nadzorcza”.",
    ],
    link: "/instytucja/zwiazek-miast-polskich-poznan-QiqnN5TQcf4302VeXQWp",
    area: "public",
  },
  {
    id: "artykul-zaproponuj-zmiane",
    title: "Poprawianie tytułu i adresu artykułu",
    description:
      "Zalogowani mają teraz na stronie artykułu ołówek obok tytułu - „Zaproponuj zmianę”, jak na stronie osoby: poprawisz tytuł, który przyszedł z importu jako adres strony albo z dopiskiem „| Newsweek”, a także adres źródła i nazwę skróconą. Artykuł zapisany bez tytułu mówi „Artykuł bez tytułu” i ma ten sam ołówek, a tytuł będący adresem nie wychodzi już na telefonie poza kartę. Przy okazji „Podgląd tej wersji strony” z /admin/rewizje pokazuje propozycję także na stronach osób i instytucji - przekierowanie na adres z nazwą gubiło ją po drodze.",
    steps: [
      "Zaloguj się, otwórz artykuł, którego tytuł jest adresem strony, i kliknij ołówek obok tytułu. Pole „Tytuł” ma pokazywać cały tytuł. Wpisz nowy i kliknij „Zaproponuj” - strona ma pokazać podgląd z nowym tytułem, a pod nim „Twoje propozycje zmian do tej strony”.",
      "Kliknij w tej karcie „Podgląd tej wersji” - ma się otworzyć podgląd z nowym tytułem, a nie strona sprzed zmiany.",
      "Jako admin otwórz tę propozycję w /admin/rewizje - „Podgląd tej wersji strony” ma pokazać nowy tytuł, a po zatwierdzeniu artykuł ma go mieć na stałe. Po wylogowaniu ołówka obok tytułu nie ma.",
    ],
    link: "/artykul/https-nowiny24-pl-wojciech-wasik-nowym-dyrektorem-tarnobrzeskiego-szpitala-ar-6097159-Ts3XLo3Ho2QzOwlOhDJX",
    area: "contributor",
  },
  {
    id: "lastmod-po-zmianach-calej-witryny",
    title: "Mapa strony odnotowuje zmiany całej witryny i zmiany składu spółek",
    description:
      "Data ostatniej zmiany w /sitemap.xml ruszała się tylko wtedy, gdy ktoś zmienił samą stronę albo opublikowane powiązanie. " +
      "Teraz rusza się też, gdy zmiana całej witryny dotarła do strony (poprawione adresy i opisy z 24 października, obecny skład spółek z osobami bez opublikowanej strony), i gdy w obecnym składzie spółki ktoś dochodzi, odchodzi albo zmienia funkcję - także osoba bez opublikowanej strony.",
    steps: [
      "Po przeliczeniu dat (skrypty stamp-site-changes i correct-10-24-stamp) otwórz /sitemap.xml, a jeśli jest spisem kilku map, mapę instytucji: spółki, których obecny skład wymienia osobę bez opublikowanej strony, mają datę nie starszą niż 24 października 2026, 21:46. Strony, do których zmiany z 24 października nie dotarły, zachowują wcześniejszą datę.",
      "Po wdrożeniu funkcji dodaj w spółce nowe zatrudnienie osoby bez opublikowanej strony: po kilku minutach data przy tej spółce jest dzisiejsza (w samej mapie po wygaśnięciu jej cache, do sześciu godzin).",
    ],
    link: "/sitemap.xml",
    area: "admin",
  },
  {
    id: "profil-osoby-mozliwe-powiazania",
    title: "Zapowiedź strony osoby mówi, że są możliwe powiązania polityczne",
    description:
      "Na stronie osoby bez opublikowanej strony niezalogowany czytelnik nie wiedział, że mamy o niej jakiekolwiek informacje partyjne. " +
      "Teraz, gdy partia jest zapisana, obok nazwiska stoi szary chip „???” z kolorowymi kropkami, jak w obecnym składzie spółki, a baner wymienia możliwe powiązania polityczne na początku tego, co pokaże logowanie. Samej partii nadal nie widać.",
    steps: [
      "Wylogowany kliknij w obecnym składzie MPWiK w Kamiennej Górze osobę z chipem „???”: na jej stronie ten sam chip stoi obok nazwiska, a baner zaczyna się od „Zaloguj się, by zobaczyć możliwe powiązania polityczne”.",
      "Najedź na chip (na telefonie stuknij w niego): podpowiedź mówi, że informacja o partii nie jest jeszcze zweryfikowana i widać ją tylko po zalogowaniu. Chip nie jest linkiem.",
      "Osoba bez zapisanej partii nie ma chipu, a jej baner wygląda jak dotąd.",
    ],
    link: "/instytucja/miejskie-przedsiebiorstwo-wodociagow-i-kanalizacji-kamienna-gora-KNZZ2oawiqTbeg8xztLX",
    area: "public",
  },
  {
    id: "sklad-spolki-z-osobami-bez-strony",
    title: "Strona spółki pokazuje cały obecny skład, a partie po zalogowaniu",
    description:
      "Niezalogowany czytelnik widział w „Obecnym składzie” tylko osoby z opublikowaną stroną, więc ponad połowa stron spółek nie pokazywała nikogo. " +
      "Teraz widzi wszystkich, którzy zasiadają w spółce, z funkcją i datą powołania. Partii osoby bez opublikowanej strony nie widzi: w jej miejscu stoi chip „???” w szarym kolorze chipu „Inne”, z kolorowymi kropkami przy brzegach, a pod składem baner z logowaniem. Po zalogowaniu wszystko jest jak dotąd.",
    steps: [
      "Wyloguj się i otwórz stronę MPWiK w Kamiennej Górze: w „Obecnym składzie” są też osoby bez opublikowanej strony, przy części z nich chip „???”, a pod składem baner „Powiązania polityczne po zalogowaniu”.",
      "Najedź na chip „???”: podpowiedź mówi, że informacja o partii nie jest jeszcze zweryfikowana. Kliknij „Zaloguj się” w banerze i zaloguj się: wracasz na tę samą stronę, a w miejscu chipów stoją partie.",
      "Wylogowany kliknij nazwisko osoby bez opublikowanej strony: otwiera się zapowiedź jej strony z logowaniem.",
      "Na stronie Orlenu osoby z opublikowaną stroną mają swoje partie tak jak dotąd.",
    ],
    link: "/instytucja/miejskie-przedsiebiorstwo-wodociagow-i-kanalizacji-kamienna-gora-KNZZ2oawiqTbeg8xztLX",
    area: "public",
  },
  {
    id: "opis-w-wyszukiwarce",
    title: "Google i podgląd linku opisują osobę albo spółkę konkretnie",
    description:
      "Opis strony był tym samym zdaniem na każdej stronie, więc Google pokazywał zamiast niego sklejony tekst strony („Zarząd1 osoba. RB. Romuald BosakowskiPO.”). " +
      "Teraz spółka wymienia obecny zarząd i radę z partiami, osoba swoje obecne i dawne stanowiska, a tekst strony czyta się poprawnie.",
    steps: [
      "Wklej link do /instytucja/bionanopark-lodz-xkbMYbTDimmGKKmPMsdZ w komunikatorze - podgląd ma zaczynać się od „BIONANOPARK (Łódź). Zarząd: Romuald Bosakowski (PO), od 28 sierpnia 2026”.",
      "Tak samo z /osoba/bartlomiej-wladyslaw-pachis-tPf22ihbbuHFWO0QCZwC - stanowisko stoi w nawiasie po nazwie spółki: „Obecnie: ZAKŁAD UNIESZKODLIWIANIA ODPADÓW (Szczecin, Rada Nadzorcza), od 28 stycznia 2025”.",
    ],
    link: "/instytucja/bionanopark-lodz-xkbMYbTDimmGKKmPMsdZ",
    area: "public",
  },
  {
    id: "sitemap-data-ostatniej-zmiany",
    title: "Mapa strony mówi wyszukiwarkom, kiedy strona się zmieniła",
    description:
      "Plik /sitemap.xml wymieniał prawie siedem tysięcy adresów i przy " +
      "żadnym nie podawał daty, więc Google odwiedzał je w kolejności " +
      "własnego zgadywania. Teraz każdy adres ma datę ostatniej zmiany, a " +
      "liczy się do niej nie tylko poprawka samej strony: opublikowanie " +
      "zatrudnienia zmienia stronę firmy dokładnie tak samo jak stronę " +
      "osoby, a firma o tym do tej pory nie wiedziała - 7 na 10 adresów w " +
      "mapie to instytucje, w które powiązania tylko celują i których przy " +
      "tym nikt nie dotyka. Data nie rusza się natomiast od głosu, od " +
      "przeliczenia statystyk, od powiązania czekającego jeszcze na " +
      "publikację ani od nocnego wczytania danych, które o stronie niczego " +
      "nowego nie powiedziało: data skacząca bez powodu jest gorsza niż jej " +
      "brak, bo Google przestaje wtedy wierzyć całej witrynie. Dla " +
      "czytelnika nic się nie zmienia.",
    steps: [
      "Otwórz /sitemap.xml, a jeśli jest spisem kilku map, jedną z nich (np. /sitemap-osoby.xml), i sprawdź, że pod „loc” stoi „lastmod” z datą, i że różne strony mają różne daty.",
      "Opublikuj jako admin powiązanie osoby z instytucją w /admin/krawedzie. Po minucie data przy obu stronach ma być dzisiejsza - w samej mapie zobaczysz to, gdy wygaśnie jej cache, czyli do sześciu godzin.",
      "Zagłosuj na dowolną osobę i sprawdź, że data przy jej adresie się nie ruszyła - ocena to nie zmiana treści.",
    ],
    link: "/sitemap.xml",
    area: "admin",
  },
  {
    id: "stare-adresy-przenosza-na-stale",
    title: "Stare adresy stron przenoszą na stałe (301)",
    description:
      "Adres /entity/… i adres ze starą nazwą przenosiły na właściwą stronę tymczasowo (302), więc Google trzymało w indeksie stary adres obok nowego. Teraz przekierowanie jest stałe, a /entity/ z nieistniejącym identyfikatorem odpowiada 404.",
    steps: [
      "Otwórz /entity/person/SVb31mmNOMmlOy1BsPhH z narzędziami deweloperskimi: w zakładce Sieć pierwsze żądanie ma mieć status 301 i nagłówek cache-control: no-store, a strona ma się otworzyć pod adresem z nazwiskiem.",
    ],
    link: "/entity/person/SVb31mmNOMmlOy1BsPhH",
    area: "public",
  },
  {
    id: "link-z-malymi-literami-prowadzi-do-strony",
    title: "Stary link pisany małymi literami prowadzi do strony",
    description:
      "Do sierpnia strona podawała Google i serwisom społecznościowym swój adres z identyfikatorem zapisanym małymi literami, a taki adres kończył się błędem 404. Teraz przenosi na właściwą stronę - tak samo adres z kropką lub przecinkiem doklejonym na końcu.",
    steps: [
      "Otwórz /osoba/tadeusz-grzegorz-slawik-2gbeatnjnfjkauu1kuot - ma przenieść na stronę Tadeusza Sławika, z wielkimi literami w końcówce adresu.",
    ],
    link: "/osoba/tadeusz-grzegorz-slawik-2gbeatnjnfjkauu1kuot",
    area: "public",
  },
  {
    id: "polityka-prywatnosci-adres-kontaktowy",
    title: "Adres kontaktowy w polityce prywatności",
    description:
      "W sprawach ochrony danych osobowych polityka prywatności podaje teraz adres kontakt@koryta.pl.",
    steps: [
      "Otwórz politykę prywatności - w punkcie 1 ma być adres kontakt@koryta.pl, a na dole data aktualizacji 24 października 2026r.",
    ],
    link: "/plik/polityka_prywatnosci",
    area: "public",
  },
  {
    id: "newsletter-bez-konta",
    title: "Newsletter bez zakładania konta",
    description:
      "Na stronie głównej, nad zachętą do sprawdzania osób, jest teraz formularz zapisu na newsletter dla osób bez konta: wystarczy adres e-mail. Zapis działa dopiero po kliknięciu w link z maila potwierdzającego, a z każdego newslettera można się wypisać jednym kliknięciem. Na produkcji formularz pojawi się, gdy serwis zacznie wysyłać maile.",
    steps: [
      "Wyloguj się i otwórz stronę główną - nad „Zostało jeszcze dużo osób do sprawdzenia” ma być „Newsletter koryta.pl” z polem na adres. Wpisz swój adres i kliknij „Zapisz się” - formularz ma zamienić się w prośbę o sprawdzenie skrzynki.",
      "Otwórz link z maila - strona ma zapytać, zanim cokolwiek zrobi, a po kliknięciu „Potwierdzam zapis” powiedzieć, że newsletter będzie przychodził na ten adres.",
      "Zaloguj się - na stronie głównej formularza już nie ma.",
    ],
    link: "/",
    area: "public",
  },
  {
    id: "newsletter-pytanie-przy-logowaniu",
    title: "Pytanie o newsletter przy zakładaniu konta i logowaniu",
    description:
      "Zaraz po założeniu konta albo zalogowaniu - na stronie logowania i w okienku logowania z nagłówka - osoba spoza zespołu, która jeszcze nie odpowiedziała, dostaje jedno pytanie: czy chce dostawać nasz newsletter. W profilu karta „Newsletter” mówi teraz, na jaki adres go wysyłamy i kiedy ostatnio zmieniono to ustawienie.",
    steps: [
      "Załóż nowe konto na /login?konto=nowe - zamiast od razu wracać do poprzedniej strony, ma się pojawić „Chcesz dostawać nasz newsletter?”. Kliknij „Tak, zapisz mnie” - strona ma potwierdzić zapis i po kilku sekundach wrócić.",
      "Otwórz /profil - w karcie „Newsletter” oba tematy mają być włączone, a pod nimi data ostatniej zmiany.",
      "Wyloguj się i zaloguj tym samym kontem przez „Zaloguj się” w nagłówku - pytanie nie może się już pojawić.",
    ],
    link: "/login?konto=nowe",
    area: "contributor",
  },
  {
    id: "maile-pytanie-i-wypisywanie",
    title: "Maile od koryta.pl: pytanie o zgodę i wypisywanie się",
    description:
      "Zalogowanym osobom spoza zespołu pokazujemy raz pytanie, czy chcą dostawać od nas maile - o tym, gdzie potrzebna jest pomoc, i o nowo znalezionych osobach. Każdy taki mail ma link „Wypisz się”, a admini mogą w profilu wyłączyć wiadomości dla zespołu.",
    steps: [
      "Zaloguj się kontem bez uprawnień admina, które nigdy nie zmieniało ustawień newslettera, i nie odpowiadaj na pytanie o newsletter. Przejdź na inną stronę przez pasek adresu - w lewym dolnym rogu ma się pojawić „Chcesz dostawać nasz newsletter?”. Kliknij „Nie, dziękuję” - okienko ma zniknąć i nie wrócić po odświeżeniu.",
      "Otwórz /profil - w karcie „Newsletter” oba tematy mają być wyłączone. Kontem admina zobaczysz tam też przełącznik „Wiadomości dla zespołu”.",
      "Otwórz link „Wypisz się” z maila od koryta.pl - strona ma zapytać, zanim cokolwiek zmieni, a po kliknięciu „Wypisz mnie” potwierdzić, że Cię wypisała.",
    ],
    link: "/profil",
    area: "contributor",
  },
  {
    id: "jeden-start-w-samorzadzie",
    title: "Start w wyborach samorządowych nie powtarza się jako „Samorząd”",
    description:
      "Starsze importy zapisywały kandydaturę samorządową jako „Samorząd”, start do sejmiku czasem pod miejscem zamieszkania, a nowsze dopisywały ją drugi raz z nazwą urzędu, więc ten sam start był na stronie dwa razy. Teraz import przenosi do województwa start do sejmiku zapisany pod miejscem zamieszkania, a migracja scala 266 zapisanych już dwa razy tam, gdzie PKW potwierdza, że to jeden start.",
    steps: [
      "Na stronie Michała Jerzego Sobczaka start do sejmiku z 2024 roku jest jeden, przy „łódzkie”. Dwa starty z 2018 roku w powiecie łowickim zostają oba: to dwa różne starty, na burmistrza i do rady miasta.",
    ],
    link: "/osoba/michal-jerzy-sobczak-1gTpeJh06gps7G2wgEaE",
    area: "public",
  },
  {
    id: "jeden-start-do-sejmu",
    title: "Start do Sejmu albo Senatu nie powtarza się na stronie osoby",
    description:
      "Starsze importy zapisywały kandydaturę do Sejmu, Senatu albo Parlamentu Europejskiego pod miejscem zamieszkania kandydata, a nowsze dopisywały ją drugi raz pod województwem okręgu, więc ten sam start był na stronie dwa razy. Teraz import przenosi taką kandydaturę do województwa okręgu, a 168 zapisanych już dwa razy scala jednorazowa migracja.",
    steps: [
      "Na stronie Michała Jerzego Sobczaka start do Sejmu z 2023 roku jest jeden, przy „łódzkie”, z komitetem Trzeciej Drogi.",
    ],
    link: "/osoba/michal-jerzy-sobczak-1gTpeJh06gps7G2wgEaE",
    area: "public",
  },
  {
    id: "link-do-osoby-z-panelu-z-nazwiskiem",
    title: "Strona osoby otwarta z panelu ma imię i nazwisko w adresie",
    description:
      "Nazwisko w panelu bocznym /eksploruj/tabela i /eksploruj/nowe otwierało stronę osoby pod adresem z samym identyfikatorem, a przy osobie czekającej na zatwierdzenie ten adres już zostawał. Teraz link prowadzi od razu pod adres z imieniem i nazwiskiem.",
    steps: [
      "Na /eksploruj/tabela kliknij nazwisko w wierszu, a w panelu bocznym jeszcze raz nazwisko - nowa karta ma adres /osoba/imie-nazwisko-<id>.",
    ],
    link: "/eksploruj/tabela",
    area: "public",
  },
  {
    id: "kategoria-obronnosc",
    title: "Kategoria „Obronność” w filtrach",
    description:
      "Spółki zbrojeniowe Skarbu Państwa - PGZ ze spółkami, wojskowe zakłady, spółki AMW - i producenci broni mają własną kategorię. Zawęża nią tabelę i kolejkę nowych osób.",
    steps: [
      "Zalogowany otwórz /eksploruj/nowe i wybierz „Obronność” w „Typ podmiotu” - kolejka ma pokazać osoby ze spółek zbrojeniowych.",
    ],
    link: "/eksploruj/tabela?category=obronnosc",
    area: "public",
  },
  {
    id: "wyszukiwarka-osoby-dodane-recznie",
    title: "Wyszukiwarka podpowiada niezalogowanym także osoby dodane ręcznie",
    description:
      "Niezalogowanym wyszukiwarka podpowiadała tylko te nieopublikowane osoby, które dodał import albo zatwierdziła redakcja, więc nie znajdowali nikogo dodanego ręcznie, także osób dodanych dlatego, że ktoś ich szukał. Teraz podpowiada każdą nieopublikowaną osobę, a jej strona prosi o zalogowanie.",
    steps: [
      "Wyloguj się i wpisz w wyszukiwarkę nazwisko osoby dodanej ręcznie, której strona czeka na zatwierdzenie (np. „Borys Budka”) - podpowiedź ją pokazuje, a jej strona prosi o zalogowanie.",
    ],
    link: "/",
    area: "public",
  },
  {
    id: "fakty-po-odswiezeniu-strony",
    title: "Kategoryzacja faktów działa także po odświeżeniu strony",
    description:
      "Odświeżona albo otwarta z linku, /ekstrakcje/kategoryzacja mówiła „Brak faktów do kategoryzacji.” pod licznikiem tysięcy faktów do oceny, a udostępniony fakt podmieniała na inny. Tak samo /ekstrakcje było puste, a „Wydobyte fakty” na stronie artykułu pokazywały 0.",
    steps: [
      "Zalogowany odśwież /ekstrakcje/kategoryzacja - ma się pokazać karta faktu.",
      "Skopiuj adres strony (z ?fact=), oceń kartę i otwórz skopiowany adres w nowej karcie - ma się pokazać ten sam fakt.",
    ],
    link: "/ekstrakcje/kategoryzacja",
    area: "contributor",
  },
  {
    id: "dzien-wyborow-wedlug-rodzaju",
    title: "Kandydatury do Parlamentu Europejskiego z dniem tych wyborów",
    description:
      "Dzień przy kandydaturze był dobierany po samym roku, więc start do Parlamentu Europejskiego w 2014, 2019 i 2024 roku dostawał dzień wyborów samorządowych albo do Sejmu z tego roku, a kandydatury samorządowe z 2010 roku - dzień wyborów prezydenckich. Teraz dzień zależy też od rodzaju wyborów, a datę wpisaną przy kandydaturze ręcznie strona pokazuje bez zmian.",
    steps: [
      "Na stronie Pawła Kobylińskiego start do Parlamentu Europejskiego z 2019 roku ma datę 2019-05-26, a start do Sejmu z tego samego roku - 2019-10-13.",
    ],
    link: "/osoba/pawel-bronislaw-kobylinski-xFCwXT4EuQUrjyN532Zt",
    area: "public",
  },
  {
    id: "wyszukiwania-czytelnikow",
    title: "Wyszukiwania: czego szukają czytelnicy",
    description:
      "Wyszukiwarka zapisuje u nas każde zakończone wyszukiwanie - ostatnie zapytanie i to, czy ktoś otworzył wynik - bez danych o szukającym poza tym, czy był zalogowany. /admin/wyszukiwania pokazuje je razem, także te bez wyników i te, które znalazły tylko niezweryfikowane osoby. Stronę widzi tylko właściciel serwisu.",
    steps: [
      "Wpisz w wyszukiwarkę nazwisko, którego nie ma w bazie, i kliknij poza polem; potem wyszukaj kogoś i otwórz wynik.",
      "Na /admin/wyszukiwania oba zapytania są na liście, a pierwsze ma 1 w „Bez wyników”.",
    ],
    link: "/admin/wyszukiwania",
    area: "admin",
  },
  {
    id: "noc-dodaje-firmy-przed-osobami",
    title: "Noc dodaje brakujące firmy, zanim wyśle osoby",
    description:
      "Przed importem osób noc dodaje firmy, w których pracują wysyłane osoby, a których nie ma w porannej kopii bazy. Dotąd import dodawał każdą z nich dopiero po drodze, gdy strona przyjęła osobę bez tego zatrudnienia - 16 firm w nocy z 14 października.",
    steps: [
      "Rano po nocy otwórz /admin/procesy i rozwiń „Import firm” - ostatnie uruchomienie jest z nocy, z licznikami „w paczce” i „dodanych firm”.",
      "Rozwiń „Import osób na stronę” - w uruchomieniu z tej samej nocy „dodanych firm” i „zatrudnień bez strony firmy” mają być zwykle 0.",
    ],
    link: "/admin/procesy",
    area: "admin",
  },
  {
    id: "import-osob-bez-brakujacej-firmy",
    title:
      "Import zapisuje osobę, nawet gdy jednej z jej firm nie ma na stronie",
    description:
      "Gdy osoba pracowała w spółce, której serwis nie ma, import odrzucał całą osobę i zapisywał ją dopiero po dodaniu tej spółki - a gdy spółki nie dało się dodać, nie trafiało na stronę nic: ani osoba, ani jej pozostałe zatrudnienia i kandydatury. Teraz zapisuje wszystko, co ma gdzie umieścić, pomija tylko zatrudnienia w brakujących spółkach, dodaje te spółki i wysyła osobę jeszcze raz.",
    steps: [
      "Rano po nocy otwórz /admin/procesy i rozwiń „Import osób na stronę” - ostatnie uruchomienie ma licznik „zatrudnień bez strony firmy”, zwykle 0, obok „dodanych firm”.",
      "Gdy „zatrudnień bez strony firmy” nie jest zerem, uruchomienie jest częściowe, a jego błędy wymieniają firmę, której nie udało się dodać - strona osoby z tego uruchomienia ma pozostałe zatrudnienia.",
    ],
    link: "/admin/procesy",
    area: "admin",
  },
  {
    id: "import-nie-podmienia-wpisu-rejestru",
    title: "Import nie podmienia wpisu rejestr.io na stronie osoby",
    description:
      "Import mógł zamienić link do rejestr.io na stronie osoby na wpis jej imiennika - tak wyglądały dane Tadeusza Rozpary z 6.10. Teraz strona z linkiem do innego wpisu niż w danych nie dostaje z nich nic, a import zgłasza taką osobę w przebiegu jako nieudaną; ten sam wpis zapisany inaczej (z nazwiskiem po numerze) nadal jest poprawiany.",
    steps: [
      "Na stronie Tadeusza Rozpary kliknij „Wyślij dane tej osoby”, a gdy wysyłka się skończy, odśwież stronę - link do rejestr.io ma dalej prowadzić do wpisu 1220490.",
    ],
    link: "/entity/person/msll649JpWZMJ7K1yR4f",
    area: "admin",
  },
  {
    id: "dwa-miejsca-w-jednych-wyborach",
    title: "Ostrzeżenie przed kandydaturami w dwóch miejscach naraz",
    description:
      "Okno publikacji strony publikowało każdą zaznaczoną kandydaturę, także imiennika z innego powiatu w tych samych wyborach. Teraz pokazuje takie kandydatury w osobnym bloku, z latami, w których osoba kandydowała w każdym z tych miejsc; „Zaznacz wszystkie” ich nie zaznacza, a gdy zaznaczysz obie, pod listą pojawia się czerwone ostrzeżenie. Na stronie osoby takie wiersze mają znaczek „dwa miejsca”.",
    steps: [
      "Otwórz „Opublikuj” na szkicu osoby z dwiema kandydaturami z jednego roku w różnych powiatach - są w bloku nad listą, a „Zaznacz wszystkie” ich nie zaznacza.",
      "Zaznacz obie - pod listą pojawia się czerwone ostrzeżenie, a strona i tak się opublikuje, jeśli klikniesz.",
      "Na stronie takiej osoby oba wiersze mają znaczek „dwa miejsca”, a w jego dymku drugie miejsce.",
    ],
    area: "admin",
  },
  {
    id: "profil-niezweryfikowany-dla-niezalogowanych",
    title:
      "Niezalogowani widzą imię i ostatnie stanowisko nieopublikowanej osoby",
    description:
      "Strona osoby, której nikt jeszcze nie sprawdził, pokazywała niezalogowanym tylko „Dostęp zastrzeżony”. Teraz pokazuje imię i nazwisko, ostatnie stanowisko jako pierwszy wiersz „Historii powiązań”, a pod nimi ramkę z przyciskami „Zaloguj się” i „Rejestracja” - nigdy partii ani kandydatur. Wyszukiwarka znów podpowiada takie osoby, bez żadnego dopisku.",
    steps: [
      "Wyloguj się i wpisz w wyszukiwarkę nazwisko osoby, której strona jest szkicem - podpowiedź jest, bez dopisku, pod opublikowanymi osobami.",
      "Otwórz ją - jest imię i nazwisko, „Historia powiązań” z jednym stanowiskiem i pod nią ramka z dwoma przyciskami; nigdzie nie ma partii, kandydatur ani zdjęcia.",
      "Kliknij „Rejestracja” - formularz otwiera się na rejestracji; po zalogowaniu wracasz na pełną stronę tej osoby.",
    ],
    link: "/",
    area: "public",
  },
  {
    id: "notatki-o-osobach-dla-zalogowanych",
    title: "Notatki o osobach widzą tylko zalogowani",
    description:
      "Notatka przy osobie to niesprawdzona informacja o kimś z imienia i nazwiska, a czytał ją każdy - także przy osobach, których strony nie są opublikowane. Teraz widzą ją tylko zalogowani; notatki przy spółkach, artykułach i tematach są dalej publiczne.",
    steps: [
      "Wyloguj się i otwórz stronę osoby, przy której ktoś zostawił notatkę - sekcji „Notatki” nie ma, a po zalogowaniu wraca.",
      "Bez logowania otwórz spółkę z notatkami - notatki są widoczne jak dotąd.",
    ],
    area: "public",
  },
  {
    id: "szkice-tylko-dla-zalogowanych",
    title: "Szkice tylko dla zalogowanych, także pod ?latest=true",
    description:
      "Dopisanie „?latest=true” do zapytania pokazywało nieopublikowane osoby, ich kandydatury i partie każdemu, także niezalogowanemu. Teraz szkice dostaje tylko zalogowany czytelnik, a wyszukiwarka i tabela pokazują pozostałym wyłącznie opublikowane strony.",
    steps: [
      "Wyloguj się i wpisz w wyszukiwarkę nazwę spółki, której strona jest szkicem - podpowiedź jej nie pokazuje.",
      "Zaloguj się i wpisz ją jeszcze raz - podpowiedź ją pokazuje, a jej strona otwiera się jako szkic.",
    ],
    link: "/",
    area: "public",
  },
  {
    id: "zrodla-wykaz-skarbu-panstwa",
    title: "Źródła wymieniają dane na licencji CC BY",
    description:
      "Wykaz spółek Skarbu Państwa Prokuratorii Generalnej, rejestr TERYT z GUS i kody pocztowe GeoNames są na licencji CC BY 4.0, która wymaga podania źródła. /zrodla je teraz wymienia.",
    steps: [
      "Na /zrodla rozwiń „Na czym opiera się ta strona” - pod zastrzeżeniem ma być link do licencji CC BY 4.0 i lista trzech źródeł, każde z linkiem.",
    ],
    link: "/zrodla",
    area: "public",
  },
  {
    id: "zadania-priorytet-i-cele",
    title: "Zadania: pilne i ważne, także całe cele",
    description:
      "Zadanie albo cel można oznaczyć jako pilne lub ważne, a listy idą od najpilniejszych. Priorytet przechodzi na wszystko, na co zadanie czeka - ważny cel podnosi każde zadanie, które do niego prowadzi. Stronę widzi tylko właściciel serwisu.",
    steps: [
      "Na /admin/zadania otwórz cel i w „Priorytet” kliknij „Ważne” - zadania, które do niego prowadzą, mają mieć etykietę „do ważnego celu” i wejść na górę swoich list.",
      "Kliknij filtr „Pilne” - mają zostać tylko pilne zadania i to, na co czekają.",
    ],
    link: "/admin/zadania",
    area: "admin",
  },
  {
    id: "kandydatura-nazywa-urzad",
    title: "Kandydatura samorządowa mówi, o jaki urząd chodziło",
    description:
      "Kto w jednym roku startował do rady miasta i na prezydenta, miał dwie jednakowe kandydatury „Samorząd”, które wyglądały na duplikat - a gdy wygrał obie, jedna znikała. Teraz kandydatura nazywa urząd z danych PKW: radę miasta, gminy, powiatu lub dzielnicy, sejmik, wójta, burmistrza albo prezydenta.",
    steps: [
      "Gdy dane PKW zostaną przebudowane, po najbliższym imporcie otwórz stronę Marcina Witki - w 2010 są „Rada miasta” (wybrany) i „Prezydent”, a w 2018 i 2024 po dwie kandydatury zamiast jednej.",
    ],
    link: "/entity/person/B0VyVTOmLjlmC0Npq3ev",
    area: "contributor",
  },
  {
    id: "zlecenie-czeka-na-kopie-bazy",
    title: "Zlecenie sprzed 04:00 czeka na kopię bazy",
    description:
      "„Wyślij dane” kliknięte między północą a porannym eksportem kończyło się błędem „brak dzisiejszej kopii bazy”. Teraz czeka w kolejce - karta mówi „czeka na kopię bazy” - i rusza, gdy kopia jest gotowa, najpóźniej po 04:15, gdy maszyna włącza się na noc.",
    steps: [
      "Po północy kliknij na stronie spółki „Wyślij dane osób” i otwórz link do przebiegu - karta ma mieć „czeka na kopię bazy”, a rano przebieg ma być udany.",
      "Kilka minut później kliknij „Wyślij” jeszcze raz - okno ma napisać, że zlecenie czeka na dzisiejszą kopię bazy, a nie że maszyna się uruchamia.",
    ],
    link: "/admin/procesy",
    area: "admin",
  },
  {
    id: "wyszukiwarka-drugi-czlon-nazwiska",
    title: "Wyszukiwarka znajduje nazwisko dwuczłonowe po drugim członie",
    description:
      "Wyszukiwarka dzieliła nazwę tylko na spacjach, więc „Wiśniowska” nie znajdowała Bogusławy Kupczak-Wiśniowskiej, a firmy „Wodno-Kanalizacyjnej” nie było pod „kanalizacyjne”. Teraz łącznik dzieli nazwę jak spacja: znajduje ją każdy człon osobno i oba wpisane ze spacją albo z łącznikiem.",
    steps: [
      "Wpisz w wyszukiwarkę w nagłówku strony „Kosiniak Kamysz”, ze spacją - podpowiedź pokazuje Władysława Kosiniaka-Kamysza.",
      "Gdy nazwy zostaną przeindeksowane po wdrożeniu, wpisz samo „Kamysz” - podpowiedź też go pokazuje.",
    ],
    link: "/",
    area: "public",
  },
  {
    id: "nazwisko-dwuczlonowe-z-lacznikiem",
    title: "Nazwisko dwuczłonowe z łącznikiem, jak w PKW i na Wikipedii",
    description:
      "Rejestr zapisuje nazwisko dwuczłonowe ze spacją („Kupczak Wiśniowska”), PKW i Wikipedia z łącznikiem. Strona osoby bierze teraz łącznik z jej rekordu PKW albo artykułu - także strona założona wcześniej, po najbliższym imporcie.",
    steps: [
      "Po najbliższym nocnym imporcie otwórz stronę Bogusławy Kupczak-Wiśniowskiej - w nagłówku nazwisko ma łącznik, nie spację.",
    ],
    link: "/entity/person/A7NEVnjbRJEf0hdLlAOL",
    area: "public",
  },
  {
    id: "blog-wpisy-z-wykresami",
    title: "Blog: krótkie analizy z liczbami i wykresami",
    description:
      "Nowa strona /blog na analizy zespołu. Wpis pisze się w markdownie i można w nim osadzić liczby, wykresy z tabelą tych samych liczb, pasek podziału, ramkę i linki do stron osób z bazy. Szkice widać tylko w lokalnej wersji strony.",
    steps: [
      "Otwórz /blog - dopóki nie ma opublikowanego wpisu, strona mówi „Pierwsze wpisy już wkrótce”.",
      "W lokalnej wersji strony otwórz /blog/wzor-wpisu - przy każdym wykresie przełącznik obok tytułu pokazuje tabelę z liczbami, a „Jan Kowalski” w tekście prowadzi do jego strony.",
    ],
    link: "/blog",
    area: "public",
  },
  {
    id: "procesy-import-liczy-nowe-zatrudnienia",
    title: "Procesy: import osób liczy nowe zatrudnienia i kandydatury",
    description:
      "Licznik „nowych zatrudnień” importu osób pokazywał zawsze 0, choć import dodawał zatrudnienia. Teraz liczy je naprawdę, a obok pokazuje „nowych kandydatur” i „zatrudnień opublikowanych bez przeglądu” - te, które import sam wystawił na stronę.",
    steps: [
      "Rano po nocy otwórz /admin/procesy i rozwiń „Import osób na stronę” - ostatnie uruchomienie ma pokazać liczniki „nowych zatrudnień”, „nowych kandydatur” i „zatrudnień opublikowanych bez przeglądu”.",
      "Gdy to uruchomienie utworzyło jakieś strony („utworzonych” powyżej 0), „nowych zatrudnień” nie powinno być 0 - nowa strona dostaje wszystkie zatrudnienia z wysyłki jako nowe.",
    ],
    link: "/admin/procesy",
    area: "admin",
  },
  {
    id: "import-pomija-strone-z-inna-data-urodzenia",
    title: "Import nie dopisuje imiennika urodzonego innego dnia",
    description:
      "Import mógł dopisać stronie Krzysztofa Hetmana (ur. 1974) wpis rejestr.io i zarząd jego imiennika urodzonego w 1963 r., bo dopasował ich po samym nazwisku. Teraz strona, która podaje inną datę urodzenia niż dane, nie dostaje z nich nic, a import zgłasza taką osobę w przebiegu jako nieudaną.",
    steps: [
      "Na stronie Krzysztofa Hetmana kliknij „Wyślij dane tej osoby”, a gdy wysyłka się skończy, odśwież stronę - nie ma na niej linku do rejestr.io ani zarządu spółki o KRS 0000087470.",
    ],
    link: "/entity/person/Nd153mxyMKYahquOIsiI",
    area: "admin",
  },
  {
    id: "import-zapisuje-koniec-zatrudnienia",
    title: "Import zapisuje koniec zatrudnienia",
    description:
      "Zatrudnienie zapisane, gdy ktoś jeszcze pełnił funkcję, zostawało na stronie jako bieżące, nawet gdy rejestr podawał już datę odejścia. Teraz import dopisuje tę datę do zapisanego zatrudnienia; datę wpisaną wcześniej i zatrudnienie usunięte zostawia bez zmian, ale zgłasza je w przebiegu.",
    steps: [
      "Na stronie Anny Ewy Konieczyńskiej kliknij „Wyślij dane tej osoby”, a gdy wysyłka się skończy, odśwież stronę - zarząd Karkonoskiej Agencji Rozwoju Regionalnego ma mieć koniec 25.08.2026.",
      "Na /admin/procesy przebieg importu osób ma licznik „niezapisanych zmian” - gdy nie jest zerem, podsumowanie przebiegu wymienia każdą z nich.",
    ],
    link: "/entity/person/sVbstV6fWxhYrZawvh7M",
    area: "admin",
  },
  {
    id: "admin-procesy-rejestr-nowe-spolki",
    title: "Procesy: nowo zarejestrowane spółki czytane co noc",
    description:
      "Przegląd rejestru KRS jest teraz krokiem nocy: co noc czyta właścicieli każdej spółki, którą biuletyn podaje jako nowo zarejestrowaną, więc spółka założona przez gminę czy powiat trafia do crawla bez szukania jej ręcznie.",
    steps: [
      "Rano otwórz /admin/procesy i rozwiń „Przegląd rejestru KRS (właściciele)” - ma pokazać harmonogram „codziennie o 04:30” i ostatnie uruchomienie z nocy (po weekendzie może mieć zero odczytów).",
    ],
    link: "/admin/procesy",
    area: "admin",
  },
  {
    id: "typ-wyborow-przy-kandydaturze",
    title: "Typ wyborów da się poprawić przy kandydaturze",
    description:
      "Wiersz kandydatury pokazuje, jakie to były wybory - Sejm, Senat albo „Samorząd” - ale okno pod ołówkiem nie pozwalało tego zmienić. Teraz jest w nim pole „Typ wyborów” (także przy dodawaniu kandydatury), więc „Samorząd” można zawęzić do sejmiku, rady albo wójta.",
    steps: [
      "Jako zwykły użytkownik kliknij ołówek przy kandydaturze, wybierz inny „Typ wyborów” i zaproponuj zmianę - ma pojawić się „czeka na zatwierdzenie”, a admin ma ją widzieć na /admin/rewizje jako „typ wyborów” ze starym i nowym typem.",
      "Jako admin zrób to samo - wiersz ma od razu pokazać nowy typ, pogrubiony obok „kandydatura”.",
    ],
    link: "/osoba/kamil-sebastian-barczyk-qFxOI9faG9y0TuYuJAMc",
    area: "contributor",
    fixes: ["nA5jsYpXD9i8au8iLX10"],
  },
  {
    id: "drugie-imie-z-rejestru",
    title:
      "Drugie imię z rejestru na stronie osoby, w grafie samo imię i nazwisko",
    description:
      "Gdy rejestr zna drugie imię osoby, jej strona je nosi - także strona założona wcześniej bez niego, po najbliższym imporcie. W grafie osoba jest podpisana samym imieniem i nazwiskiem, a fakty i wzmianki z artykułów, które drugie imię pomijają, trafiają na jej stronę.",
    steps: [
      "Otwórz stronę Kamila Sebastiana Barczyka - w nagłówku ma oba imiona, a w grafie jego kółko jest podpisane „Kamil Barczyk”.",
      "Po najbliższym nocnym imporcie otwórz stronę Aleksandra Miszalskiego - ma nazywać się „Aleksander Jan Miszalski”, a stary adres ma prowadzić na nowy.",
    ],
    link: "/entity/person/qFxOI9faG9y0TuYuJAMc",
    area: "public",
    fixes: ["ZPDRstUlzvztjywjtym2"],
  },
  {
    id: "firma-z-wikipedii",
    title: "Wikipedia na stronie firmy: link, właściciele i branża",
    description:
      "Strona firmy linkuje jej artykuł w Wikipedii, tak jak strona osoby - dobrany po numerze KRS podanym w artykule. Spółkom akcyjnym, którym rejestr nie podaje akcjonariuszy, właścicieli bierzemy z artykułu, a firmom bez branży z kodów PKD - branżę z jego kategorii. Gdy wśród tych właścicieli jest Skarb Państwa, samorząd albo spółka publiczna, choćby z udziałem mniejszościowym, firma i jej spółki zależne są publiczne.",
    steps: [
      "Po najbliższym imporcie firm otwórz stronę Energi - obok KRS ma być „Wikipedia: Artykuł z Wikipedii”, w „Właścicielach” Orlen, a wśród kategorii Energetyka.",
      "Otwórz stronę PKP Cargo - ma mieć oznaczenie „Instytucja publiczna” i PKP S.A. we „Właścicielach”, choć PKP ma w niej 33%. PKP Cargo Service, jej spółka zależna, też ma być publiczna.",
      "Kliknij „Zaproponuj zmianę” na stronie dowolnej firmy - pod numerem NIP ma być pole „Link do Wikipedii”.",
    ],
    area: "public",
  },
  {
    id: "admin-procesy-noc-wstrzymana",
    title: "Procesy: noc, która coś wstrzymała, wymaga uwagi",
    description:
      "Noc, która wstrzymała wysyłkę osób - bo nowy test nie przechodzi albo nie ma dzisiejszej kopii bazy - była tylko „Niedokończona”, jak zwykłe zaległości, i nie trafiała do procesów wymagających uwagi. Teraz jest „Wstrzymane kroki” i mówi, który krok wstrzymała i dlaczego.",
    steps: [
      "Po nocy, która coś wstrzymała, otwórz /admin/procesy - „Noc na maszynie koryta-nightly” ma być w bloku „wymaga uwagi”, z wierszem otwartym i powodem w rodzaju „people: held - wstrzymane: nowe błędy testów: …”.",
    ],
    link: "/admin/procesy",
    area: "admin",
  },
  {
    id: "zatrudnienia-z-rejestru-bez-przegladu",
    title: "Nowe zatrudnienia opublikowanych osób publikują się same",
    description:
      "Gdy import dodaje zatrudnienie osobie już opublikowanej, z tego samego wpisu rejestr.io, do którego prowadzi jej strona, i powtarza przy tym choć jedno z jej opublikowanych zatrudnień, nowe powiązanie jest od razu zatwierdzone i widoczne. Pozostałe nowe zatrudnienia dalej czekają na przegląd.",
    steps: [
      "Po nocnym imporcie otwórz stronę opublikowanej osoby, której przybyło zatrudnienie - nowe powiązanie ma być widoczne bez logowania, a na /admin/krawedzie ma go nie być.",
    ],
    link: "/admin/krawedzie",
    area: "admin",
  },
  {
    id: "rozszerzenie-link-do-procesu",
    title: "Rozszerzenie: postęp zapisu na stronie Procesy",
    description:
      "Po zapisaniu artykułu rozszerzenie pokazuje pod komunikatem link „Śledź postęp na stronie Procesy”. Prowadzi do tego zapisu na /admin/procesy, gdzie widać ekstrakcję także po zamknięciu okienka - jej błąd albo fakty.",
    steps: [
      "Zapisz artykuł rozszerzeniem i kliknij „Śledź postęp na stronie Procesy” - /admin/procesy ma otworzyć na górze kartę tego zapisu z jego stanem, a w rozwiniętym wierszu „Zapis artykułu z rozszerzenia” ten zapis ma być zaznaczony.",
    ],
    link: "/admin/procesy",
    area: "admin",
  },
  {
    id: "wyslij-dane-na-zadanie",
    title: "Wysyłka danych firmy albo osoby na żądanie",
    description:
      "Zespół danych może ze strony firmy albo osoby zlecić wysłanie wszystkiego, co o niej wiemy, od razu, a nie czekać na noc. Strona firmy wysyła jej ludzi - tym, których serwis nie ma, zakłada nieopublikowane strony - a strona osoby tylko tę osobę. Każde zlecenie ma swój link na /admin/procesy, pod którym widać, jak idzie.",
    steps: [
      "Na stronie dowolnej spółki z numerem KRS kliknij „Wyślij dane osób”, zaznacz „Tylko policz - nic nie wysyłaj” i „Policz” - okno ma pokazać „Zlecone.” i link „Śledź postęp na stronie Procesy”.",
      "Kliknij ten link - /admin/procesy ma pokazać na górze kartę zlecenia z nazwą spółki, stanem „w kolejce” albo „trwa” i tym, czy maszynę uruchomiono, a w „Na żądanie” wiersz „Wysyłka osób na żądanie”.",
      "Na stronie osoby kliknij kwadratowy przycisk ze strzałką do bazy („Wyślij dane tej osoby”) - okno ma mówić, że nowej strony nie zakładamy, i pokazywać ostatnie zlecenia dla tej osoby.",
    ],
    link: "/admin/procesy",
    area: "admin",
  },
  {
    id: "rewizje-kolejka-wedlug-wpisu",
    title: "Kolejka zmian: opublikowane strony i jeden wiersz na wpis",
    description:
      "W „Czeka na decyzję” na /admin/rewizje jest filtr „Strona” - opublikowane albo nieopublikowane - i przełącznik „Lista / Według wpisu”, który składa propozycje w jeden wiersz na wpis. Zmiana powiązania trafia do osoby, której dotyczy, więc „Z pipeline'u”, „Opublikowane” i „Według wpisu” razem dają opublikowane osoby ze zmianami, które jeszcze nie weszły.",
    steps: [
      "Ustaw „Rodzaj: Z pipeline'u” i „Strona: Opublikowane”, a potem kliknij „Według wpisu” - mają zostać same opublikowane wpisy, każdy z liczbą propozycji, a nad listą zdanie, ile propozycji jest w ilu wpisach.",
      "Rozwiń jeden wpis i zatwierdź albo odrzuć propozycję w środku - ma zniknąć z grupy, a liczba w wierszu ma spaść o jeden.",
    ],
    link: "/admin/rewizje?automatic=true&published=true&group=subject#kolejka",
    area: "admin",
  },
  {
    id: "rewizje-filtry-bez-przesuwania",
    title: "Rewizje: filtr nie przesuwa strony pod lewą krawędź",
    description:
      "Zmiana „Rodzaju” czy innego filtra na /admin/rewizje przesuwała całą stronę pod lewą krawędź okna, bo pod listami było tyle numerów stron, ile stron - pod wpisami 1828. Teraz numerów jest tyle, ile się mieści w wierszu.",
    steps: [
      "Na /admin/rewizje zmień „Rodzaj” na „Z pipeline'u” - strona ma zostać na środku, z marginesem po lewej, a pod każdą listą ma być jeden rząd numerów stron.",
    ],
    link: "/admin/rewizje#kolejka",
    area: "admin",
  },
  {
    id: "admin-procesy-rejestrio-noca",
    title: "Procesy: rejestr.io co noc, z dziennym limitem",
    description:
      "Zapytania do rejestr.io są teraz krokiem nocy: kupuje się tylko to, czego nie dały bezpłatne źródła, najwyżej 50 zapytań dziennie.",
    steps: [
      "Otwórz /admin/procesy i rozwiń „Zapytania do rejestr.io (płatne)” - ma pokazać harmonogram „codziennie o 04:30”, polecenie z --max-calls 50 i dzienny limit w uwagach.",
    ],
    link: "/admin/procesy",
    area: "admin",
  },
  {
    id: "oceny-modeli-co-noc",
    title: "Oceny modeli co noc, także dla nowych stron",
    description:
      "Noc na maszynie koryta-nightly wysyła po imporcie osób oceny modeli, także dla stron, które ten import właśnie utworzył - nowa osoba trafia do kolejki /eksploruj/nowe tego samego ranka, a nie dopiero po następnej kopii bazy.",
    steps: [
      "Rano otwórz /admin/procesy i rozwiń „Oceny modeli” - ostatnie uruchomienie ma być z nocy, z licznikami „zapisanych”, „wycofanych” i „nowych stron z oceną”.",
    ],
    link: "/admin/procesy",
    area: "admin",
  },
  {
    id: "admin-procesy-noc",
    title: "Procesy: noc na maszynie koryta-nightly",
    description:
      "Na /admin/procesy jest nowy wiersz „Noc na maszynie koryta-nightly”: jedna maszyna co noc, po kopii bazy z 04:00, uzupełnia lustro, pobiera KRS, przelicza potoki, sprawdza bazę i wysyła do 100 osób, a każdy krok widać jako etap.",
    steps: [
      "Otwórz /admin/procesy i rozwiń „Noc na maszynie koryta-nightly” - ma pokazać harmonogram „codziennie o 04:30 czasu warszawskiego”, polecenie koryta_nightly i zadania do wdrożenia.",
    ],
    link: "/admin/procesy",
    area: "admin",
  },
  {
    id: "admin-procesy-datascience",
    title: "Procesy dla zespołu danych",
    description:
      "Stronę /admin/procesy widzą teraz wszyscy z uprawnieniem datascience, nie tylko właściciel serwisu. Kto nie jest administratorem, ma w menu „Admin” tylko „Procesy”.",
    steps: [
      "Zaloguj się kontem z uprawnieniem datascience, ale bez administratora - w menu „Admin” mają być tylko „Procesy”, a /admin/procesy ma się otworzyć, bez linków do zadań.",
    ],
    link: "/admin/procesy",
    area: "admin",
  },
  {
    id: "admin-procesy-importy",
    title: "Procesy: duże importy na stronę",
    description:
      "Strona /admin/procesy pokazuje teraz też duże importy - osób, firm, ocen modeli i faktów z artykułów - z tym, ile stron każde uruchomienie utworzyło, ile zaktualizowało, a ilu nie udało się zapisać, oraz planowany codzienny import osób. Stronę widzi tylko właściciel serwisu.",
    steps: [
      "Otwórz /admin/procesy - w „Na żądanie” mają być też „Import firm”, „Oceny modeli” i „Import faktów z artykułów”, a w „Według harmonogramu”, pod „Kopią bazy Firestore”, „Import osób na stronę”.",
      "Rozwiń „Import osób na stronę” - ma pokazać, że rusza w nocy na VM, polecenie koryta_people_import --scope priority --max-uploads 100 i zadania do wdrożenia; po pierwszym imporcie jego uruchomienia mają mieć liczby po polsku, np. „zaktualizowanych” i „nowych zatrudnień”.",
    ],
    link: "/admin/procesy",
    area: "admin",
  },
  {
    id: "admin-procesy",
    title: "Procesy: postęp wszystkich jobów na jednej stronie",
    description:
      "Nowa strona /admin/procesy pokazuje, jak idą joby, które zmieniają dane - nocne pobieranie KRS, zapytania do rejestr.io, kompresję lustra, kopię bazy, crawl artykułów i zapisy z rozszerzenia: co trwa i jak daleko doszło, co się nie udało, co nie wystartowało o swojej porze i co od dawna milczy. Na górze jest liczba procesów, które wymagają uwagi, a ich wiersze są od razu rozwinięte. Stronę widzi tylko właściciel serwisu.",
    steps: [
      "Otwórz /admin/procesy - mają być trzy sekcje: „Na żądanie”, „Według harmonogramu” i „Ciągłe”, a nad nimi blok z liczbą procesów wymagających uwagi i „Odświeżono” z godziną.",
      "Rozwiń „Kopia bazy Firestore” - ma pokazać folder ostatniej kopii z godziną startu i końca, a w wierszu „następne:” z jutrzejszą 04:00.",
      "Rozwiń „Zapis artykułu z rozszerzenia” - ma pokazać liczby zapisów z ostatnich 7 dni i ostatnie zapisane strony, każdą z linkiem do artykułu.",
    ],
    link: "/admin/procesy",
    area: "admin",
  },
  {
    id: "fakty-rozwijane",
    title: "Fakty z artykułów jako wiersze, które się rozwija",
    description:
      "Każdy fakt na stronie osoby to teraz krótki wiersz - co mówi i skąd - a cytat, ocena i przyciski pojawiają się dopiero po kliknięciu. Ten sam fakt z kilku artykułów jest jednym wierszem z liczbą źródeł, który rozwija się w cytat z każdego z nich.",
    steps: [
      "Wybierz „Członkostwo partyjne” i kliknij wiersz „Koalicja Obywatelska - PO i Nowoczesna” - ma mówić „2 źródła” i pokazać dwa cytaty, każdy z własnymi przyciskami oceny.",
    ],
    link: "/osoba/rafal-trzaskowski-8rg6MrDfdiRR7YaAvE5O",
    area: "contributor",
    fixes: ["IzZixsXeIRtgftDXSpWG"],
  },
  {
    id: "fakt-do-powiazania-na-stronie-osoby",
    title: "„Utwórz powiązanie” przy faktach na stronie osoby",
    description:
      "Fakt o zatrudnieniu albo o relacji z drugą osobą można teraz zapisać jako powiązanie w grafie prosto ze strony osoby, tak jak w kolejce ekstrakcji. Fakt, z którego ktoś już zrobił powiązanie, mówi „Powiązanie utworzone” zamiast proponować to drugi raz.",
    steps: [
      "W „Faktach z artykułów” kliknij „Utwórz powiązanie” przy fakcie o zatrudnieniu, wybierz pracodawcę i zapisz - w miejscu przycisku ma się pojawić „Powiązanie utworzone”, a w „Historii powiązań” szkic.",
    ],
    link: "/osoba/agnieszka-zurek-xQwaKwMSFZeDTc8Tz1Ce",
    area: "contributor",
    fixes: ["xMpU8TquC3q4O3AFFOhg"],
  },
  {
    id: "zadania-skupienie-na-mapie",
    title: "Zadania: mapa skupiona na jednym zadaniu",
    description:
      "Przycisk obok zwijania na karcie mapy zostawia na niej tylko to zadanie i wszystko, na co czeka - wprost albo przez inne zadania. „Cała mapa” na pasku nad mapą przywraca resztę. Stronę widzi tylko właściciel serwisu.",
    steps: [
      "Na /admin/zadania?widok=mapa najedź na kartę, do której prowadzą strzałki, i kliknij przycisk obok zwijania - mają zostać tylko ona i zadania, od których strzałki prowadzą do niej; „Cała mapa” ma przywrócić resztę wokół tej karty.",
      "Skup mapę na zadaniu, otwórz je i kliknij zadanie w jego „Blokuje” - mapa ma wrócić cała, z tamtym zadaniem na środku.",
    ],
    link: "/admin/zadania?widok=mapa",
    area: "admin",
  },
  {
    id: "zadania-blokuje-do-wyboru",
    title: "Zadania: „Blokuje” do wybrania, tak jak „Czeka na”",
    description:
      "W szczegółach zadania można teraz wskazać nie tylko, na co ono czeka, ale też co ma czekać na nie. Kliknięcie zadania na którejś z tych dwóch list otwiera je. Stronę widzi tylko właściciel serwisu.",
    steps: [
      "Na /admin/zadania otwórz zadanie i w „Blokuje” wybierz inne - tamto ma przejść do „Czekają”, z tym zadaniem w swoim „Czeka na”.",
    ],
    link: "/admin/zadania",
    area: "admin",
  },
  {
    id: "zadania-kopiuj-dla-czatu",
    title: "Zadania: „Kopiuj dla czatu”",
    description:
      "Przycisk w szczegółach zadania kopiuje je razem z tym, skąd się wzięło - notatką w pamięci, sesją agenta, zgłoszeniami - z zależnościami i historią, do wklejenia w rozmowie z agentem. Stronę widzi tylko właściciel serwisu.",
    steps: [
      "Na /admin/zadania otwórz zadanie dodane przez agenta, kliknij „Kopiuj dla czatu” i wklej tekst - ma być w nim tytuł, link, notatka albo sesja, z której zadanie pochodzi, i jego historia.",
    ],
    link: "/admin/zadania",
    area: "admin",
  },
  {
    id: "zadania-zwijanie-mapy",
    title: "Zadania: zwijanie łańcuchów na mapie i pasek celów nad nią",
    description:
      "Kartę na mapie zadań można zwinąć razem ze wszystkim, co prowadzi tylko do niej - zostaje z niej stos kart. Cele i stosy są też na pasku nad mapą, więc strzałkę można upuścić na nie z każdego miejsca mapy. Stronę widzi tylko właściciel serwisu.",
    steps: [
      "Na /admin/zadania?widok=mapa kliknij „Zwiń wszystkie” - każdy łańcuch ma się zwinąć w stos na swoim końcu, z liczbą schowanych zadań, a stosy mają się pojawić na pasku nad mapą.",
      "Przeciągnij od prawej krawędzi dowolnej karty na cel albo stos na pasku - ma się pojawić strzałka do niego.",
      "Kliknij „Rozwiń wszystkie” - mapa ma wrócić do stanu sprzed zwinięcia.",
    ],
    link: "/admin/zadania?widok=mapa",
    area: "admin",
  },
  {
    id: "zadania-cele",
    title: "Zadania: cele, które grupują zadania",
    description:
      "Nowy rodzaj zadania - cel. Cel czeka na zadania, które do niego prowadzą, i tak się je grupuje: cele mają własną listę na górze, z tym, ile z tych zadań już zamknięto, a filtr „Cel” zostawia tylko jego zadania. Stronę widzi tylko właściciel serwisu.",
    steps: [
      "Na /admin/zadania dodaj zadanie rodzaju „Cel” i w „Prowadzą do niego” wybierz dwa zadania - cel ma się pojawić na liście „Cele” z „0/2”.",
      "Otwórz cel i kliknij „Pokaż jego zadania” - na liście i na mapie mają zostać tylko on i te dwa zadania, a na mapie cel ma być ciemną kartą.",
    ],
    link: "/admin/zadania",
    area: "admin",
  },
  {
    id: "zadania-najnowsze",
    title: "Zadania: najnowsze na górze listy",
    description:
      "Listy na /admin/zadania można ułożyć od najnowszych, żeby nic świeżo dodanego nie utonęło w starszych. Stronę widzi tylko właściciel serwisu.",
    steps: [
      "Na /admin/zadania wybierz „Najnowsze” - ostatnio dodane zadania mają być na górze każdej listy, z „dzisiaj”, „wczoraj” albo „N dni temu” na końcu wiersza.",
    ],
    link: "/admin/zadania?kolejnosc=najnowsze",
    area: "admin",
  },
  {
    id: "zadania-lista-i-mapa",
    title: "Zadania właściciela: lista i mapa tego, co na co czeka",
    description:
      "Nowa strona /admin/zadania zbiera to, co zostało do wdrożenia, uruchomienia, zdecydowania i zbudowania - także to, co agenci zostawiają po sesji. Na mapie widać, co na co czeka, a zadania łączy się strzałkami. Stronę widzi tylko właściciel serwisu, więc tylko on może to sprawdzić - pozostali mogą ten wpis pominąć.",
    steps: [
      "Na /admin/zadania otwórz zadanie z listy „Czekają” - ma pokazać, na co czeka, co po nim odblokuje i jego historię.",
      "Przełącz na „Mapa” i przeciągnij od prawej krawędzi jednego zadania do lewej krawędzi drugiego - ma pojawić się strzałka, a drugie zadanie ma przejść do „Czekają”.",
      "Kliknij tę strzałkę i „Usuń zależność” - strzałka ma zniknąć, a zadanie wrócić na swoją listę.",
    ],
    link: "/admin/zadania",
    area: "admin",
  },
  {
    id: "partia-inne",
    title: "Partia „Inne” dla powiązań politycznych spoza głównych partii",
    description:
      "Osobie można teraz przypisać partię „Inne”, gdy znaleźliśmy jej powiązanie polityczne, ale nie z żadną z głównych partii. " +
      "Wszędzie, gdzie widać partię, „Inne” jest wyszarzone - bladoszary chip z szarym napisem, szara kropka na grafie - żeby nie wyglądało jak kolejna partia.",
    steps: [
      "Na stronie dowolnej osoby kliknij „Zaproponuj zmianę” - na końcu listy „Przynależność partyjna” ma być „Inne”.",
      "Otwórz tabelę z filtrem „Inne” - chip filtra nad tabelą ma być bladoszary z szarym napisem, a nie w kolorze którejś partii.",
    ],
    link: "/eksploruj/tabela?party=Inne",
    area: "contributor",
  },
  {
    id: "zespol-qa-i-problemy",
    title: "Lista QA, jej problemy i zgłoszenia są w menu „Zespół”",
    description:
      "Menu „Zespół” na pasku prowadzi teraz do listy QA i do jej „Problemów”, a administratora także do zgłoszeń, które zeszły z menu „Admin”. " +
      "Na „Problemach” administrator widzi swój problem raz - jako zgłoszenie z wpisem, którego dotyczy - a nie drugi raz jako wpis pod listą zgłoszeń.",
    steps: [
      "Kliknij „Zespół” na pasku - mają tam być „QA - zmiany do sprawdzenia” i „Problemy z QA”, a z konta administratora także „Zgłoszenia”.",
      "Z konta administratora kliknij „Problemy z QA” - problem, który sam zgłosiłeś, ma być tylko linijką zgłoszenia z „QA: …”, bez listy wpisów pod spodem.",
    ],
    link: "/qa?widok=problemy",
    area: "contributor",
    fixes: ["tWVaktgCDV4CvKn5tb3B"],
  },
  {
    id: "statystyki-kafelki-i-paski-to-linki",
    title: "Kafelki i paski na stronie statystyk prowadzą tam, gdzie wskazują",
    description:
      "Kafelek „Fakty z ekstrakcji” i części paska „Postęp weryfikacji osób” wyglądały na linki, ale kliknięte nic nie robiły. Teraz to zwykłe linki, które otworzysz też z ctrl albo środkowym przyciskiem w nowej karcie.",
    steps: [
      "Na /eksploruj/statystyki kliknij kafelek „Fakty z ekstrakcji”, a potem zieloną część paska „Postęp weryfikacji osób” - mają przenieść na /ekstrakcje i do tabeli opublikowanych osób.",
    ],
    link: "/eksploruj/statystyki",
    area: "public",
  },
  {
    id: "qa-zgloszenia-do-zamkniecia",
    title: "Na /qa są zgłoszenia, które ta wersja strony poprawia",
    description:
      "Poprawkę zgłoszenia można teraz ogłosić linijką w kodzie, bez osobnego wpisu na tej liście. Administrator widzi takie otwarte zgłoszenia na górze „Do sprawdzenia”, z opisem zmiany i przyciskiem „Zamknij jako załatwione”.",
    steps: [
      "Na /qa rozwiń zgłoszenie w „Zgłoszenia do zamknięcia”, sprawdź zmianę tam, gdzie je zgłoszono, i zamknij je - po odświeżeniu ma go tu już nie być, a na /admin/opinie ma być zamknięte.",
    ],
    link: "/qa",
    area: "admin",
  },
  {
    id: "opinie-zgloszenie-z-linku-podswietlone",
    title: "Zgłoszenie, do którego prowadzi link, zostaje podświetlone",
    description:
      "Link do zgłoszenia rozwijał je, ale obwódka znikała po dwóch sekundach. Teraz zgłoszenie ma zielone tło i obwódkę tak długo, jak adres na nie wskazuje.",
    steps: [
      "Na /admin/opinie rozwiń zgłoszenie i kliknij jego datę (albo „Otwórz w panelu” na Slacku) - ma być rozwinięte i podświetlone także po przewinięciu strony i powrocie.",
    ],
    link: "/admin/opinie",
    area: "admin",
  },
  {
    id: "opinie-linijki-i-problemy-qa",
    title:
      "Zgłoszenia to linijki, a „Problemy” na /qa zbierają zgłoszenia z QA",
    description:
      "Na /admin/opinie każde zgłoszenie to linijka, która rozwija się po kliknięciu, a chipy „Wszystkie”, „Zgłoszenia” i „Z QA” zawężają listę. " +
      "Zakładka „Problemy” na /qa pokazuje administratorom wszystkie otwarte zgłoszenia z QA, które można rozpatrzyć na miejscu.",
    steps: [
      "Na /admin/opinie kliknij chip „Z QA” i rozwiń zgłoszenie - ma pokazać rodzaj, datę, autora, status i notatkę.",
      "Na /qa otwórz „Problemy” i zmień status któregoś zgłoszenia - ta sama zmiana ma być widoczna na /admin/opinie.",
    ],
    link: "/admin/opinie",
    area: "admin",
  },
  {
    id: "qa-wpisy-jako-linijki",
    title: "Wpisy na tej liście to linijki, które rozwijają się po kliknięciu",
    description:
      "Każdy wpis był kartą z pełnym opisem, więc lista zajmowała wiele ekranów. Teraz to linijka z tytułem i Twoją oceną, a opis, kroki i przyciski oceny pokazują się po kliknięciu.",
    steps: [
      "Na /qa kliknij dowolny wpis - ma się rozwinąć z opisem, krokami, polem na uwagi i przyciskami „Działa” i „Coś nie działa”.",
    ],
    link: "/qa",
    area: "contributor",
  },
  {
    id: "rewizje-jedna-strona",
    title: "Kolejka zmian i zmiany powiązań są teraz na stronie Rewizje",
    description:
      "/admin/rewizje ma trzy części: „Czeka na decyzję”, „Zmiany powiązań” i „Wpisy z historią zmian”. Każda pozycja to linijka, która po kliknięciu pokazuje autora, zmiany i decyzje, " +
      "a stare adresy /admin/rewizje/kolejka i /admin/rewizje-krawedzi prowadzą do właściwej części.",
    steps: [
      "Wejdź na /admin/rewizje i kliknij propozycję w „Czeka na decyzję” - ma pokazać autora, datę, różnicę i przyciski „Zatwierdź” i „Odrzuć”.",
      "Rozwiń wpis w „Wpisy z historią zmian” - ma pokazać wszystkie jego rewizje z autorami.",
      "Otwórz stary link /admin/rewizje/kolejka - ma przenieść do „Czeka na decyzję”.",
    ],
    link: "/admin/rewizje",
    area: "admin",
  },
  {
    id: "rewizje-historia-wpisu",
    title: "Każda rewizja wpisu to linijka z autorem",
    description:
      "Nad porównaniem na stronie rewizji wpisu jest teraz „Historia zmian”: każda rewizja to linijka ze statusem, datą, autorem i zmienionymi polami. " +
      "Po kliknięciu pokazuje różnicę względem zatwierdzonej wersji i decyzje, które zniknęły z kolumn porównania.",
    steps: [
      "Wejdź na /admin/rewizje i otwórz rewizje wpisu, który ma ich kilka - nad porównaniem ma być lista rewizji z autorem przy każdej.",
      "Kliknij oczekującą rewizję - ma się rozwinąć z różnicą, podglądem i przyciskami „Zatwierdź” i „Odrzuć”.",
    ],
    link: "/admin/rewizje",
    area: "admin",
  },
  {
    id: "aktywnosc-wykres-30-dni",
    title: "Na górze Aktywności jest wykres ostatnich 30 dni",
    description:
      "Nad listą wpisów widać, ile zmian było każdego dnia przez ostatnie 30 dni, ile razem i od ilu osób. Link „Pełne statystyki” prowadzi do /eksploruj/statystyki.",
    steps: [
      "Otwórz /aktywnosc - nad filtrami ma być niebieskie pole z liczbą zmian i wykres. Najedź na słupek (na telefonie dotknij go) - ma pokazać, jakie zmiany były tego dnia.",
      "Kliknij „Pełne statystyki” - ma się otworzyć /eksploruj/statystyki.",
    ],
    link: "/aktywnosc",
    area: "contributor",
  },
  {
    id: "tabela-bez-opcji-wszystkie",
    title: "Tabela nie proponuje już pokazania wszystkich wierszy naraz",
    description:
      "Opcja „Wszystkie” w liczbie wierszy na stronę kończyła się błędem i pustą tabelą. Zostały 10, 25, 50 i 100, a stary link z tą opcją otwiera tabelę z 10 wierszami.",
    steps: [
      "Otwórz /eksploruj/tabela i rozwiń „Wierszy na stronę” na dole tabeli - mają być tylko 10, 25, 50 i 100.",
    ],
    link: "/eksploruj/tabela",
    area: "public",
  },
  {
    id: "opinie-poprawki-z-qa",
    title: "Wpis na tej liście może wskazać zgłoszenie, które poprawia",
    description:
      "Takie zgłoszenie ma na /admin/opinie chip „Poprawka”: szary, dopóki nikt nie sprawdził wpisu, zielony, gdy działa, " +
      "czerwony, gdy ktoś zgłosił problem. Link do wpisu otwiera teraz /qa na tym wpisie, nawet jeśli już go oceniłeś.",
    steps: [
      "Na /admin/opinie kliknij chip „QA: …” przy zgłoszeniu napisanym z tej listy - /qa ma się otworzyć na tym wpisie.",
      "Chip „Poprawka” pojawi się przy pierwszym zgłoszeniu, które wskaże któryś następny wpis. Wtedy kliknij go - ma pokazać wpis, oceny sprawdzających i zgłoszenia napisane po poprawce. Gdy chip jest zielony, a żadne z tych zgłoszeń nie jest otwartym „Coś nie działa”, karta ma przycisk „Zamknij jako załatwione”.",
    ],
    link: "/admin/opinie",
    area: "admin",
  },
  {
    id: "opinie-kolejka",
    title: "Zgłoszenia da się ułożyć w kolejkę do zrobienia",
    description:
      "Na /admin/opinie są teraz trzy części zamiast filtra statusu: „Poza kolejką” (tu trafia każde nowe zgłoszenie), " +
      "„Kolejka” (od góry to, czym zajmujemy się najpierw) i zwinięte „Zamknięte”. Kolejność układa się przyciskiem " +
      "„Ułóż kolejkę” - zgłoszenia zwijają się wtedy do jednej linijki, bez statusu i notatki. Zgłoszenie w kolejce " +
      "nie liczy się już do „Nowych zgłoszeń” na /admin.",
    steps: [
      "Przy zgłoszeniu w „Poza kolejką” kliknij „Do kolejki” - ma przejść do „Kolejki” z numerem.",
      "Kliknij „Ułóż kolejkę”, przeciągnij zgłoszenie wyżej (albo użyj strzałki), kliknij „Gotowe” i odśwież stronę - kolejność ma zostać.",
    ],
    link: "/admin/opinie",
    area: "admin",
  },
  {
    id: "wezwanie-do-pomocy-dwa-panele",
    title: "Wezwanie do sprawdzania osób na stronie głównej ma nowy wygląd",
    description:
      "Postęp sprawdzania był wąską kolumną z drobnym podpisem, a pod drobnym drukiem zostawał duży " +
      "pusty margines. Teraz liczby są na niebieskim panelu obok przycisków, a drobny druk mieści się w jednym pasku na dole karty.",
    steps: [
      "Otwórz stronę główną i przewiń do „Zostało jeszcze dużo osób do sprawdzenia” - po lewej ma być niebieski panel z liczbą sprawdzonych osób, legendą i paskiem, po prawej nagłówek i przyciski.",
      "Na telefonie panel z liczbami ma być nad nagłówkiem, a nic nie może wystawać poza ekran.",
    ],
    link: "/",
    area: "public",
  },
  {
    id: "aktywnosc-czytelniejsza",
    title: "Aktywność: każda strona osobno, rodzaj akcji na ikonie",
    description:
      "Nazwy stron pod linijką zlewały się w jeden ciąg tekstu. Teraz każda strona to osobna zielona " +
      "etykieta z ikoną, a kółko przy linijce mówi, czy to ocena, publikacja czy usunięcie.",
    steps: [
      "Wejdź na /aktywnosc - pod każdą linijką strony mają być osobnymi etykietami, a przy linijce kolorowe kółko z ikoną.",
    ],
    link: "/aktywnosc",
    area: "contributor",
  },
  {
    id: "pasek-zalogowanych-menu",
    title: "Pasek zalogowanych zajmuje mniej miejsca",
    description:
      "Strony administracyjne są teraz w menu „Admin”, a GitHub i dyskusja w affine - w menu „Zespół”. " +
      "Na pasku zostały „Rewizje” i „Aktywność”.",
    steps: [
      "Z konta administratora kliknij „Admin” - menu ma mieć „Panel administracyjny”, „Kolejka zmian”, „Notatki” i „Zgłoszenia”, a przycisk „Admin” ma być podświetlony na każdej z tych stron.",
      "Na stronie głównej kliknij „Zespół” - „Nowy bug w GitHubie” i „Dyskusja w affine” mają się otwierać w nowej karcie.",
    ],
    link: "/",
    area: "contributor",
  },
  {
    id: "aktywnosc-nowych-administratorow",
    title: "Aktywność nowych administratorów da się oglądać osobno",
    description:
      "Administratorzy na okresie próbnym mają na /aktywnosc chip „okres próbny”, a przycisk „Nowi " +
      "administratorzy” zawęża listę do nich. Przy każdej decyzji widać powód, link do zmiany w " +
      "kolejce i ostrzeżenie „własna propozycja”, gdy ktoś zatwierdził albo opublikował to, co sam zaproponował.",
    steps: [
      "Z konta administratora, który nie jest na okresie próbnym: na /admin, w sekcji „Aktywni w tym tygodniu”, kliknij „Nowi administratorzy” - ma się otworzyć /aktywnosc z tym filtrem i listą osób na okresie próbnym.",
      "Przy decyzji z powodem (odrzucenie, usunięcie, scalenie) ma być widać ten powód, a link „zmiana” ma otwierać rewizję w kolejce.",
    ],
    link: "/aktywnosc?kto=nowi-admini",
    area: "admin",
  },
  {
    id: "aktywnosc",
    title: "Strona „Aktywność”: kto co ostatnio zrobił",
    description:
      "Nowa strona dla zalogowanych, z przyciskiem „Aktywność” na pasku: oceny, notatki, propozycje " +
      "zmian i publikacje z ostatnich dni, zebrane w jedną linijkę na osobę i posiedzenie. Nazwę " +
      "widać tylko u osób, które włączyły ją w profilu - reszta to „Anonim”.",
    steps: [
      "Kliknij „Aktywność” na pasku - lista ma być pogrupowana po dniach, z godziną i linkami do stron.",
      "Oceń kogoś w tabeli i wróć po kilku minutach - na górze ma być Twoja linijka z oznaczeniem „Ty”.",
      "Na /profil przełącznik widoczności nazwy ma teraz wspominać także o aktywności.",
    ],
    link: "/aktywnosc",
    area: "contributor",
  },
  {
    id: "publikacja-z-kolejki-liczy-sie",
    title: "„Zatwierdź i opublikuj” liczy się jako publikacja",
    description:
      "Publikacja z kolejki i zatwierdzenie tematu nie zostawiały wpisu o publikacji, więc licznik " +
      "„Opublikowane” na /eksploruj/statystyki ich nie widział. Teraz zostawiają, a propozycji usunięcia " +
      "kolejka nie pozwala już „opublikować”.",
    steps: [
      "W /admin/rewizje/kolejka przy propozycji usunięcia strony ma być tylko „Zatwierdź”, bez „Zatwierdź i opublikuj”.",
    ],
    link: "/admin/rewizje/kolejka",
    area: "admin",
  },
  {
    id: "poziomy-trudnosci-kolejki",
    title: "Kolejka ma trzy poziomy trudności, z liczbą osób do zrobienia",
    description:
      "Kolejka układała 9 tys. osób według tego, jak bardzo są ciekawe, i nic " +
      "nie mówiła o tym, ile pracy kosztuje sprawdzenie jednej z nich - a to " +
      "dwie różne rzeczy. Teraz na stronie pomocy są trzy poziomy: osoby z " +
      "biogramem na Wikipedii obok wpisu w rejestrze, osoby ze świeżą wygraną " +
      "w wyborach (jest oświadczenie majątkowe do porównania) i osoby z " +
      "faktami wyciągniętymi z artykułów. Przy każdym piszemy, ile osób " +
      "zostało, i pokazujemy kogoś, kto już został sprawdzony.",
    steps: [
      "Wejdź na /pomoc i zjedź do sekcji „Sprawdzaj razem z nami”.",
      "Pod czterema kaflami ma być blok „Od czego zacząć: trzy poziomy trudności”.",
      "Każdy kafel ma mówić, na czym polega robota, czego do niej trzeba, i ile osób zostało (liczba może się nie pokazać, jeśli statystyki jeszcze się nie przeliczyły - to nie błąd).",
      "Kliknij kafel „1.” - kolejka ma się otworzyć z ustawionym filtrem „Poziom trudności” i opisem „Tylko poziom 1”.",
      "W kolejce zmień poziom na 3 - lista ma się przeładować, a w adresie ma się pojawić „tier=3”.",
      "Wyczyść filtr poziomu - kolejka ma wrócić do domyślnej, z minimalną sumą ocen 3.",
      "Wróć na /pomoc i kliknij nazwisko w bloku „Tak wygląda strona, którą ktoś już sprawdził” - ma otworzyć stronę tej osoby.",
    ],
    link: "/pomoc",
    area: "contributor",
  },
  {
    id: "wygrana-kandydatura",
    title: "Widać, którą kandydaturę osoba wygrała",
    description:
      "PKW podaje wynik przy kandydaturze, a serwis go do tej pory gubił - " +
      "wynik miały 2 z 14 518 zapisanych kandydatur, więc żadna strona nie " +
      "mogła powiedzieć, że ktokolwiek wygrał. Teraz wygrane mają chip " +
      "„Wybrany”. Przegranych nie oznaczamy: PKW nie podała wyniku dla 70% " +
      "swojego rejestru, a puste pole w formularzu wygląda tak samo jak " +
      "przegrana, więc chip „Przegrał” byłby zarzutem wobec konkretnej osoby " +
      "postawionym na podstawie milczenia rejestru.",
    steps: [
      "Wejdź na stronę osoby, która startowała w wyborach samorządowych 2010 lub 2024 albo do sejmu w 2011, 2019 lub 2023 - tylko te roczniki mają wynik w komplecie.",
      "W historii powiązań, przy wygranej kandydaturze, ma być zielony chip „Wybrany”.",
      "Sprawdź kandydaturę z wyborów samorządowych 2014 - tam PKW wyniku nie podała, więc chipa ma nie być (brak chipa to nie przegrana).",
    ],
    area: "public",
  },
  {
    id: "wiadomo-jak-mozna-pomoc",
    title: "Strona główna i pomoc mówią wprost, co jest do zrobienia",
    description:
      "Sekcja „Zostało nam jeszcze dużo osób” nie mówiła, do czego te osoby " +
      "są potrzebne, i kończyła się dwoma jednakowymi zielonymi przyciskami " +
      "proszącymi o to samo. Teraz nagłówek mówi, że chodzi o sprawdzanie, " +
      "jest jeden wyróżniony przycisk prowadzący prosto do kolejki, a pasek " +
      "postępu ma uczciwe podpisy. Strona pomocy zaczyna się od sześciu dróg " +
      "do wyboru i przy każdej rzeczy pisze, czy trzeba konta.",
    steps: [
      "Otwórz stronę główną i przewiń do sekcji z paskiem postępu - nagłówek ma kończyć się słowami „do sprawdzenia”.",
      "W sekcji ma być jeden wypełniony przycisk „Sprawdź pierwszą osobę”, a przy nim dwa mniej wyróżnione: „Zgłoś błąd albo pomysł” i „Inne sposoby pomocy”.",
      "Kliknij „(i)” przy nagłówku - ma się pokazać wyjaśnienie, na czym polega sprawdzanie.",
      "Kliknij „Zgłoś błąd albo pomysł” - ma się otworzyć to samo okno co po kliknięciu „Zgłoś” w prawym dolnym rogu.",
      "Kliknij „Inne sposoby pomocy” - na stronie „Jak możesz pomóc” sześć kafelków ma być widoczne bez przewijania.",
      "Kliknij kafelek „Mam minutę” - strona ma przewinąć się do sekcji, w której każda karta ma plakietkę „bez konta”.",
      "W sekcji „Wiesz coś, czego my nie wiemy” kliknij „Dopisz brakującą osobę albo spółkę” - ma się otworzyć okno dodawania osoby.",
      "Na telefonie (375 px) sprawdź, że liczby z paska postępu są tylko w legendzie, a nie na samym pasku, i nic nie wystaje poza ekran.",
    ],
    link: "/",
    area: "public",
  },
  {
    id: "publish-relation-from-the-row",
    title: "Powiązanie można opublikować z wiersza, na którym stoi",
    description:
      "Powiązanie dodane między dwiema już opublikowanymi stronami dało się " +
      "opublikować tylko w kolejce /admin/krawedzie - kilkuset wierszach " +
      "ułożonych według identyfikatora, więc to dopiero co dodane było tam " +
      "najtrudniejsze do znalezienia. Teraz nieopublikowany wiersz nosi " +
      "odznakę „szkic”, a admin ma przy niej „Opublikuj”.",
    steps: [
      "Zaloguj się jako admin i wejdź na stronę opublikowanej osoby.",
      "Dodaj powiązanie do innej, też opublikowanej osoby.",
      "W „Historii powiązań” nowy wiersz ma mieć odznakę „szkic” i przycisk „Opublikuj” obok niej.",
      "Kliknij „Opublikuj” - odznaka ma zniknąć, a powiązanie ma być widoczne po wylogowaniu.",
      "Wejdź na stronę szkicu (osoby nieopublikowanej): jej wiersze mają nosić samą odznakę, bez przycisku - powiązania szkicu publikuje dialog „Opublikuj” przy nazwie strony.",
    ],
    area: "contributor",
  },
  {
    id: "person-birth-date-from-register",
    title: "Daty urodzenia z rejestru trafiają na strony osób",
    description:
      "Rejestr podaje datę urodzenia właściwie każdej osoby z KRS-u, ale " +
      "formularz zgłoszeń jej nie przyjmował, więc na koryta.pl miały ją " +
      "tylko pojedyncze strony wpisane ręcznie. Teraz zapisuje się z " +
      "automatycznych zgłoszeń - raz, bo istniejącej daty nic nie nadpisuje.",
    steps: [
      "Wejdź na stronę dowolnej osoby z KRS-u i sprawdź, czy pod nazwiskiem jest data urodzenia.",
      "Wejdź w edycję osoby, wpisz w pole daty urodzenia coś niepoprawnego (np. „1967”) i zapisz - ma się pokazać błąd „Data urodzenia musi mieć postać RRRR-MM-DD”.",
    ],
    area: "public",
  },
  {
    id: "home-explorer-tab-highlight",
    title: "Widać, która zakładka eksploratora jest wybrana",
    description:
      "Wybrana zakładka („Mapa” albo „Wykres”) była malowana firmowym " +
      "jasnozielonym - jaśniejszym niż czarny napis zakładki niewybranej, więc " +
      "kliknięcie wyglądało jak wygaszenie, a nie jak zaznaczenie. Teraz jest " +
      "ciemnozielona, razem z kreską pod spodem.",
    steps: [
      "Wejdź na stronę główną i popatrz na zakładki „Mapa” i „Wykres” nad eksploratorem: wybrana ma być ciemnozielona i podkreślona, niewybrana czarna.",
      "Kliknij drugą zakładkę - podświetlenie i kreska mają przeskoczyć na nią.",
    ],
    link: "/",
    area: "public",
  },
  {
    id: "home-timeline-panel",
    title: "Strona główna: „Partie” znika, „Wykres” wchodzi na jego miejsce",
    description:
      "Panel „Podział na partie” (mapa drzewa) został usunięty - był z tych " +
      "trzech najmniej używany. W jego miejsce jest „Wykres”: ile osób " +
      "zajmowało w danym miesiącu stanowisko opisane na koryta.pl. W panelu " +
      "po prawej wybiera się zakres czasu i podział - na partie, na " +
      "województwa albo na branże. Podział decyduje, czym jest jedna linia: " +
      "przy województwach linia „mazowieckie” liczy osoby ze stanowiskami w " +
      "tamtejszych instytucjach, przy branżach - osoby ze stanowiskami w " +
      "szpitalach, wodociągach i tak dalej. Linie, a nie słupki jedne na " +
      "drugich: kto pasuje do dwóch grup, liczy się w obu, więc linie się nie " +
      "sumują.",
    steps: [
      "Wejdź na stronę główną. Zakładki nad eksploratorem mają być dwie: „Mapa” i „Wykres”. „Partie” ma już nie być.",
      "Kliknij „Wykres”. Po prawej, w miejscu listy osób, ma się pokazać karta „Ustawienia wykresu” z zakresem czasu i podziałem.",
      "Zostaw podział „Partie”: PiS ma wyprzedzić PO w 2016 roku, dojść do szczytu w 2022 i spaść po 2024. Kolory linii mają być te same co żetony partii przy nazwiskach.",
      "Przełącz podział na „Województwa” - linii ma być osiem, w tym jedna szara „Pozostałe województwa”, a mazowieckie ma być najwyżej.",
      "Przełącz na „Branże” - w podpisie pod tytułem ma być widać, że branżę znamy tylko dla części stanowisk (mniej więcej 4 na 10).",
      "Przełączaj podział tam i z powrotem - wykres ma się przerysowywać od razu, bez ładowania.",
      "Zmień zakres na „5 lat” i „10 lat” - lata na dolnej osi mają się zmieniać razem z wykresem, a nie zostawać te same.",
      "Najedź myszą na dowolny miesiąc - chmurka ma wymienić wszystkie linie naraz, z polską nazwą miesiąca.",
      "Kliknij ikonę tabeli w prawym górnym rogu - te same liczby jako tabela, po jednym wierszu na rok, ostatni wiersz to bieżący miesiąc.",
      "Sprawdź marzec i kwiecień 2026 - linie mają iść dalej gładko. Gdyby w tym miejscu spadały o połowę, to błąd: w bazie jest 205 stanowisk z datą końca 2026-03-18, czyli datą zaciągnięcia danych, a nie datą odejścia.",
      "Zwęź okno do szerokości telefonu - zakładki mają być nad panelem, ustawienia pod wykresem, a przełącznik wykres/tabela ma zniknąć.",
    ],
    link: "/",
    area: "public",
  },
  {
    id: "kategorie-firm-na-listach",
    title: "Branża instytucji widoczna na listach firm",
    description:
      "Kategoria („Szpitale”, „Koleje”, „Wodociągi i kanalizacja”…) była " +
      "widoczna tylko na karcie samej instytucji. Teraz pojawia się wszędzie " +
      "tam, gdzie firmy są wypisane listą - w historii powiązań osoby, przy " +
      "spółkach zależnych i właścicielach, na kartach regionu oraz w kanałach " +
      "na stronie głównej i na „Staż”. Dzięki temu z kariery jednej osoby od " +
      "razu widać, że to trzy razy kolej, a nie trzy nazwy z KRS. Każdy " +
      "znacznik prowadzi do filtra z resztą branży.",
    steps: [
      "Wejdź na stronę dowolnej osoby zatrudnionej w spółce z branży (np. kolejowej) i sprawdź „Historia powiązań” - obok nazwy firmy jest znacznik z branżą.",
      "Kliknij ten znacznik - powinien otworzyć tabelę „Eksploruj” przefiltrowaną po tej branży.",
      "Wejdź na stronę spółki matki i sprawdź listy „Spółki zależne” / „Właściciele” - tam też są branże.",
      "Na stronie głównej sprawdź kanał zatrudnień, a na „Staż” karty jubileuszy - branża jest obok znacznika „spółka publiczna”.",
      "Sprawdź osobę zatrudnioną w instytucji bez przypisanej branży - nie powinno pojawić się nic dodatkowego ani puste miejsce.",
    ],
    link: "/eksploruj/tabela",
    area: "public",
  },
  {
    id: "partia-osoby-w-historii-powiazan",
    title: "Partia osoby, z którą ktoś jest powiązany",
    description:
      "„Historia powiązań” była ostatnim miejscem na stronie, w którym " +
      "człowiek był wymieniony bez partii - na stronie osoby wiersz " +
      "„Powiązanie z” podawał samo imię i nazwisko, a na stronie instytucji " +
      "cały skład, choć „Obecny skład” tuż wyżej partie pokazuje. Teraz " +
      "plakietka z partią jest w obu miejscach.",
    steps: [
      "Wejdź na stronę osoby, która ma powiązanie z inną osobą - w sekcji „Historia powiązań” obok nazwiska ma być kolorowa plakietka z partią.",
      "Wejdź na stronę instytucji - w „Historii powiązań” partie mają się zgadzać z tymi w „Obecnym składzie” wyżej.",
      "Wiersz prowadzący do spółki albo do osoby bez partii wygląda jak dotąd.",
    ],
    area: "public",
  },
  {
    id: "potwierdzenie-propozycji-na-calej-szerokosci",
    title: "Potwierdzenie zaproponowanej zmiany mieści się w karcie spółki",
    description:
      "Po wysłaniu „Zaproponuj zmianę” potwierdzenie wciskało się w resztkę " +
      "miejsca obok przycisków - wychodził z tego pasek na kilka liter " +
      "szerokości, łamiący „Zaproponowano zmianę” w pionie i rozpychający " +
      "kartę instytucji. Teraz staje w osobnym wierszu, na całej szerokości " +
      "karty. Treść bez zmian.",
    steps: [
      "Zaloguj się, wejdź na stronę dowolnej instytucji i wyślij coś przez „Zaproponuj zmianę”.",
      "Niebieskie potwierdzenie ma stać pod przyciskami, w jednej linii, a nagłówek karty ma zostać tam, gdzie był.",
    ],
    area: "contributor",
  },
  {
    id: "tansze-liczniki-postepu",
    title: "Liczniki postępu liczone, a nie skanowane",
    description:
      "Pasek postępu nad tabelą czytał wszystkie 9 302 osoby przy każdym " +
      "odświeżeniu cache - to była ponad jedna trzecia wszystkich odczytów z " +
      "bazy. Teraz, gdy nie ma ustawionych filtrów, te same liczby biorą się z " +
      "zapytań zliczających i mają być identyczne. Przy okazji rzadziej " +
      "przeliczają się statystyki bazy (co sześć godzin zamiast co dziesięć " +
      "minut) i tabela szpitali dla zalogowanych (co pięć minut zamiast za " +
      "każdym wejściem) - po zatwierdzeniu zmiany obie odświeżają się od razu, " +
      "jak dotąd.",
    steps: [
      "Wejdź na /eksploruj/tabela i sprawdź, że pasek postępu pokazuje sensowne liczby, a suma „zatwierdzone + sprawdzone + do sprawdzenia” równa się liczbie wszystkich osób.",
      "Ustaw dowolny filtr, np. partię - liczby mają się zmienić i nadal się sumować.",
      "Wejdź na /eksploruj/statystyki i sprawdź, że liczby zgadzają się z paskiem postępu bez filtrów.",
      "Zaloguj się, wejdź na /eksploruj/szpitale, zatwierdź dowolną zmianę i wróć na tę stronę - liczby mają uwzględniać to, co przed chwilą zatwierdziłeś.",
    ],
    link: "/eksploruj/tabela",
    area: "public",
  },
  {
    id: "usunieta-partia-zostaje-usunieta",
    title: "Usunięta partia nie wraca po nocnym imporcie",
    description:
      "Import dopisywał partie do tych już zapisanych i nigdy żadnej nie " +
      "zabierał, więc partia skasowana przez redaktora wracała na stronę " +
      "przy najbliższym przebiegu - czasem po niecałej godzinie. Teraz " +
      "zatwierdzona zmiana listy partii oznacza ją jako ustawioną ręcznie i " +
      "import jej już nie rusza. Dotyczy to również wyczyszczenia listy do " +
      "zera.",
    steps: [
      "Zaloguj się i na stronie osoby z kilkoma partiami usuń jedną przez „Zaproponuj zmianę”.",
      "Zatwierdź rewizję w panelu admina.",
      "Partia ma zniknąć ze strony i nie wrócić po kolejnym imporcie.",
      "Uwaga: osoby, którym partie poprawiono przed tą zmianą, nie mają jeszcze tego oznaczenia - trzeba je poprawić raz jeszcze.",
    ],
    area: "contributor",
  },
  {
    id: "opisy-powiazan-naprawde-sie-rysuja",
    title: "„Opisy powiązań” w grafie wreszcie coś rysują",
    description:
      "Przełącznik „Opisy powiązań” działał od strony przycisku, ale podpisy " +
      "nigdy się nie pojawiały: biblioteka grafu decyduje raz, przy pierwszym " +
      "rysowaniu, czy w ogóle zakłada warstwę podpisów - a przy wyłączonym " +
      "przełączniku jej nie zakładała i późniejsze włączenie nie miało już " +
      "czego pokazać. Teraz warstwa jest zawsze, a wyłączony przełącznik po " +
      "prostu nic w niej nie rysuje.",
    steps: [
      "Otwórz stronę osoby z grafem, np. /osoba/boguslaw-nadolnik-aiEctjVbbp5CngABStah.",
      "Kliknij „Opisy powiązań”.",
      "Nad liniami mają pojawić się podpisy, np. „Zatrudniony” albo „Startował w wyborach”.",
      "Kliknij „Ukryj opisy” - podpisy znikają, a graf się nie przeładowuje.",
    ],
    link: "/osoba/boguslaw-nadolnik-aiEctjVbbp5CngABStah",
    area: "public",
  },
  {
    id: "brak-powiazan-bez-naglowka",
    title: "Pusta „Historia powiązań” znika zamiast stać nad niczym",
    description:
      "Nagłówek „Historia powiązań” rysował się zawsze, więc strona bez ani " +
      "jednego powiązania pokazywała sam nagłówek i pustkę pod nim. Teraz " +
      "sekcja po prostu się nie pojawia; zalogowany redaktor widzi ją nadal, " +
      "bo to w niej stoi przycisk „Dodaj”.",
    steps: [
      "Wyloguj się i otwórz stronę encji, która nie ma żadnych powiązań.",
      "Nie ma już nagłówka „Historia powiązań”.",
      "Zaloguj się i odśwież - nagłówek wraca razem z przyciskiem „Dodaj”.",
    ],
    area: "public",
  },
  {
    id: "stopka-ma-kontakt",
    title: "W stopce jest wreszcie „Kontakt”",
    description:
      "Stopka opisywana była jako miejsce, w którym stoi adres kontaktowy, i " +
      "nie było w niej ani słowa „Kontakt”, ani adresu - kto go szukał, " +
      "scrollował na sam dół i nic nie znajdował. Teraz w „O projekcie” jest " +
      "link prowadzący prosto do sekcji kontaktowej na stronie „O nas”.",
    steps: [
      "Przewiń stronę główną na sam dół.",
      "W kolumnie „O projekcie” ma być pozycja „Kontakt”.",
      "Kliknij ją - otworzy się /o-nas i przewinie do sekcji z adresem kontakt@koryta.pl.",
    ],
    link: "/",
    area: "public",
  },
  {
    id: "fakty-tylko-dla-zalogowanych",
    title: "Wydobyte fakty widzi tylko zalogowany czytelnik",
    description:
      "Na stronie osoby sekcja „Fakty z artykułów” od początku miała pokazywać " +
      "wylogowanemu czytelnikowi samą liczbę, bez zdań - to niesprawdzone " +
      "maszynowe twierdzenia o konkretnych ludziach, więc nie powinny trafiać " +
      "do wyszukiwarek. Decydował o tym parametr zapytania, który każdy mógł " +
      "pominąć, i samo /api/extractions wydawało pełne treści komukolwiek. " +
      "Teraz decyduje serwer: bez zalogowania wraca sama liczba.",
    steps: [
      "Wyloguj się i otwórz stronę osoby, która ma dopasowane fakty.",
      "Sekcja „Fakty z artykułów” ma nadal podawać, ile ich jest, i zachęcać do zalogowania.",
      "W narzędziach deweloperskich, w zakładce Sieć, odpowiedź /api/extractions ma mieć pustą listę „facts”.",
      "Zaloguj się i odśwież - fakty mają się pojawić jak dotąd.",
    ],
    area: "public",
  },
  {
    id: "pokaz-wiecej-od-pierwszej-strony",
    title: "Feed na stronie głównej dokłada wpisy dopiero po kliknięciu",
    description:
      "„Co nowego” dociągał dwie kolejne strony samo z siebie, zanim pokazał " +
      "przycisk. Teraz „Pokaż więcej” jest od razu i nic nie ładuje się " +
      "automatycznie.",
    steps: [
      "Wejdź na stronę główną i przewiń do końca sekcji „Co nowego”.",
      "Pod kaflami zobacz przycisk „Pokaż więcej” - lista nie rośnie sama.",
      "Kliknij go: dokładają się kolejne kafle, a przycisk zostaje.",
    ],
    link: "/",
    area: "public",
  },
  {
    id: "brakujaca-strona-zwraca-404",
    title: "Nieistniejąca strona zwraca 404",
    description:
      "Adres z nieistniejącym lub niezatwierdzonym identyfikatorem pokazywał " +
      "„Strona nieznaleziona”, ale serwer odpowiadał kodem 200 - dla " +
      "wyszukiwarek wyglądało to jak zwykła, istniejąca strona. Teraz " +
      "odpowiedź ma kod 404. Dla czytelnika nic się nie zmienia.",
    steps: [
      "Otwórz adres osoby i zepsuj końcówkę identyfikatora, np. usuń z niej ostatni znak (same małe litery już nie wystarczą - taki adres przenosi teraz na właściwą stronę).",
      "Strona ma nadal pokazywać „Strona nieznaleziona”.",
      "W narzędziach deweloperskich, w zakładce Sieć, pierwsze żądanie ma mieć status 404.",
    ],
    area: "public",
  },
  {
    id: "linki-relacji-bez-przekierowania",
    title: "Linki w kartach powiązań prowadzą prosto do strony",
    description:
      "Wiersze w „Historii powiązań”, w historii zatrudnienia i na kartach " +
      "osób z regionu prowadziły pod adres /entity/…, który dopiero " +
      "przekierowywał na właściwą stronę. Teraz link od razu wskazuje " +
      "docelowy adres z nazwą, więc widać go po najechaniu myszą, można go " +
      "skopiować, a przycisk „wstecz” nie musi przeskakiwać przez adres " +
      "pośredni. Google indeksowało te przekierowania zamiast stron, na " +
      "które wskazują.",
    steps: [
      "Wejdź na stronę dowolnej osoby i najedź myszą na wiersz w sekcji „Historia powiązań”.",
      "W pasku stanu przeglądarki adres ma zawierać nazwę instytucji, a nie /entity/.",
      "Kliknij wiersz - powinien otworzyć tę samą stronę co dotąd.",
      "Kliknij „wstecz” - powinieneś wrócić na stronę osoby za jednym razem.",
    ],
    link: "/osoba/agnieszka-zurek-xQwaKwMSFZeDTc8Tz1Ce",
    area: "public",
  },
  {
    id: "fakt-do-notatki",
    title: "Wydobyty fakt można przenieść do własnej notatki",
    description:
      "Na stronie osoby przy każdym wydobytym fakcie jest teraz przycisk " +
      "„Dodaj do notatki”. Jednym kliknięciem fakt trafia do Twojej " +
      "notatki o tej osobie jako źródło: zdanie z artykułu w cudzysłowie, " +
      "opis czego dotyczy (zatrudnienie, partia, relacja) i link do " +
      "artykułu. Do tej pory ocena „poprawny fakt” była liczbą, której " +
      "nikt nie odczytywał - notatka jest publiczna, stoi w sekcji " +
      "„Notatki” wyżej na stronie pod Twoim nazwiskiem, i to z niej " +
      "powstaje potem strona artykułu przy kolejnym zapisie notatki. " +
      "Przycisk sam się wyłącza i pokazuje „W Twojej notatce”, jeśli " +
      "cytat już tam jest - także wtedy, gdy dopisałeś coś wokół niego. " +
      "Fakt bez cytatu i bez linku do artykułu przycisku nie dostaje.",
    steps: [
      "Zaloguj się i wejdź na stronę osoby, która ma sekcję „Fakty z artykułów”.",
      "Na dowolnej karcie faktu kliknij „Dodaj do notatki”.",
      "Sprawdź w sekcji „Notatki” wyżej, że pojawił się wpis z cytatem i linkiem do artykułu.",
      "Wróć do karty - przycisk powinien mówić „W Twojej notatce” i być nieaktywny.",
      "Dopisz coś w tym wpisie notatki i zapisz notatkę - przycisk nadal ma mówić „W Twojej notatce”, a nie proponować dodania drugi raz.",
      "Dodaj do notatki drugi fakt - pierwszy wpis ma zostać na miejscu.",
    ],
    link: "/osoba/agnieszka-zurek-xQwaKwMSFZeDTc8Tz1Ce",
    area: "contributor",
  },
  {
    id: "partie-nowoczesna-i-bezpartyjni-samorzadowcy",
    title: "Nowoczesna i Bezpartyjni Samorządowcy do wyboru",
    description:
      "Obu nazw nie było na liście partii, więc nie dało się ich " +
      "przypisać osobie ani po nich filtrować - osoba z taką partią w " +
      "bazie była po prostu niewidoczna. Teraz są w „Przynależność " +
      "partyjna”, w filtrach tabeli i mają własny kolor plakietki: " +
      "turkusowy dla Nowoczesnej, fioletowy dla Bezpartyjnych " +
      "Samorządowców.",
    steps: [
      "Zaloguj się, otwórz stronę dowolnej osoby i kliknij „Zaproponuj zmianę”.",
      "Rozwiń „Przynależność partyjna” - na końcu listy mają być „Nowoczesna” i „Bezpartyjni Samorządowcy”.",
      "Wybierz jedną z nich, wyślij propozycję i sprawdź, że po zatwierdzeniu przy nazwisku pojawia się kolorowa plakietka z czytelnym napisem (nie szara, nie sam tekst).",
      "Wejdź na /eksploruj/tabela, otwórz filtry i w polu „Partia” sprawdź, że obie nazwy są do wyboru i że filtrowanie po nich działa.",
      "W wąskiej kolumnie i na telefonie „Bezpartyjni Samorządowcy” może być ucięte wielokropkiem - tak ma być, plakietka nie może zabierać miejsca nazwisku.",
    ],
    link: "/eksploruj/tabela",
    area: "contributor",
  },
  {
    id: "krotsze-wiersze-powiazan-na-telefonie",
    title: "Krótsze wiersze „Historii powiązań” na telefonie",
    description:
      "Na telefonie wiersz powiązania stracił ikonę po lewej (56 px, " +
      "które i tak powtarzały to, co mówi nazwa instytucji), nazwa skraca " +
      "się do dwóch linijek zamiast zawijać się na trzy, a pasek długości " +
      "zatrudnienia - który przy szerokości 375 px był i tak obcięty z " +
      "obu stron - ustąpił miejsca samym datom w linijce z nazwą funkcji. " +
      "Na szerokim ekranie nic się nie zmienia: ikona, pełna nazwa i " +
      "pasek zostają tam, gdzie były.",
    steps: [
      "Otwórz na telefonie stronę osoby z kilkoma powiązaniami (albo zwęź okno przeglądarki poniżej 600 px).",
      "W sekcji „Historia powiązań” sprawdź, że wiersze są wyraźnie niższe niż wcześniej i że pięć powiązań mieści się na ekranie.",
      "Sprawdź, że długa nazwa instytucji zajmuje najwyżej dwie linijki i kończy się wielokropkiem - pełna nazwa jest w dymku po najechaniu lub przytrzymaniu.",
      "Sprawdź, że daty (np. „2014-11-06 - obecnie”) stoją teraz na końcu linijki z funkcją, a osobnego paska pod spodem już nie ma.",
      "Rozszerz okno powyżej 960 px: ikona, pełna nazwa i pasek długości zatrudnienia wracają.",
    ],
    link: "/osoba/maciej-sulgan-qlQRcKSMw1YLZJjNB71M",
    area: "public",
  },
  {
    id: "graf-legenda-rodzajow-linii",
    title: "Legenda grafu tłumaczy linie ciągłe i przerywane",
    description:
      "Graf od zawsze odróżniał rodzaje powiązań kolorem i kreską, ale " +
      "nigdzie tego nie tłumaczył — czytelnik napisał z pytaniem, czym " +
      "różni się linia ciągła od kropkowanej. W pasku nad grafem, obok " +
      "legendy kształtów, stoi teraz druga legenda nazywająca każdy styl " +
      "linii, i wymienia wyłącznie te rodzaje powiązań, które graf " +
      "faktycznie rysuje.",
    steps: [
      "Wejdź na stronę osoby z grafem, np. /osoba/boguslaw-nadolnik-aiEctjVbbp5CngABStah",
      "W pasku nad grafem, po prawej od legendy kształtów („Osoba”, „Instytucja”, „Region”), sprawdź listę stylów linii: „Zatrudnienie” jest jedyną linią ciągłą, pozostałe („Właściciel”, „Siedziba”, „Kandydatura”, „Znajomość”, „Wzmianka w artykule lub notatce”) są przerywane",
      "Porównaj grubość i wzór kreski w legendzie z liniami na płótnie — mają być identyczne",
      "Przełącz zasięg na „2 kroki”: gdy dochodzą nowe rodzaje powiązań, legenda dopisuje je sama; rodzaje, których na płótnie nie ma, nie są wymieniane",
      "Wejdź na stronę instytucji bez kandydatur i sprawdź, że nie ma tam pozycji „Kandydatura”",
    ],
    link: "/osoba/boguslaw-nadolnik-aiEctjVbbp5CngABStah",
    area: "public",
  },
  {
    id: "tabela-podpis-ostatnie-zatrudnienie",
    title:
      "Tabela eksploracji: data pod firmami mówi, że to ostatnie zatrudnienie",
    description:
      "Pod firmami stała sama data („od lipca 2026”) i nic nie mówiło, " +
      "czego dotyczy — czytało się to jak informacja o całym wierszu, a " +
      "jest to początek ostatniego zatrudnienia tej osoby w publicznej " +
      "spółce. Od szerokości tabletu przed datą stoi teraz napis " +
      "„Ostatnie zatrudnienie”, ten sam, którym nazywa się sortowanie w " +
      "menu kolumny; na telefonie zostaje sam kalendarz z datą i opisem " +
      "po najechaniu, bo to tam zabrakło miejsca na etykietę i dlatego " +
      "kiedyś ją usunięto.",
    steps: [
      "Zaloguj się i otwórz /eksploruj/nowe?category=szpitale&currentlyEmployed=selected — pod firmami w kolumnie „Historia” ma stać „Ostatnie zatrudnienie od <miesiąc słownie> <rok>”, a nie sama data.",
      "Najedź kursorem na tę plakietkę: dymek ma dopowiedzieć dzienną datę („Początek ostatniego zatrudnienia w publicznej spółce: 1 marca 2019”).",
      "Otwórz /eksploruj/tabela — podpis ma wyglądać tak samo, a tabela ma się mieścić w karcie, bez poziomego przewijania.",
      "Zwęź okno do 390px: napis „Ostatnie zatrudnienie” ma zniknąć, zostaje ikona kalendarza i sama data, a wiersz nadal nie przewija się w bok.",
    ],
    link: "/eksploruj/tabela",
    area: "public",
  },
  {
    id: "eksploruj-nowe-tekst-na-cala-szerokosc",
    title: "„Eksploruj nowe”: wstęp na całą szerokość strony",
    description:
      "Akapit tłumaczący, po co jest kolejka, kończył się w połowie " +
      "ekranu, choć karty nad nim i pod nim sięgały obu krawędzi - " +
      "wyglądał jak ucięty. Na szerokim ekranie stoi teraz w dwóch " +
      "kolumnach, więc wypełnia stronę, a pojedyncza linijka nie jest " +
      "dłuższa niż wcześniej.",
    steps: [
      "Zaloguj się i wejdź na /eksploruj/nowe w oknie szerszym niż 960 px.",
      "Sprawdź, że akapit pod nagłówkiem „Eksploruj nowe osoby” sięga tej samej prawej krawędzi co karta filtrów pod nim i stoi w dwóch kolumnach.",
      "Zwęź okno poniżej 960 px - tekst wraca do jednej kolumny na całą szerokość.",
    ],
    link: "/eksploruj/nowe",
    area: "contributor",
  },
  {
    id: "eksploruj-nowe-kroki-w-kolumnach",
    title: "„Jak to działa?” w trzech kolumnach, w kolejności kroków",
    description:
      "Rozwinięty opis był pionową listą, w której nic nie wiązało " +
      "akapitu z numerem kroku z paska nad nim. Teraz każdy krok ma " +
      "własną kolumnę - od lewej do prawej, w tej samej kolejności i z " +
      "tymi samymi numerkami co pasek.",
    steps: [
      "Zaloguj się i wejdź na /eksploruj/nowe.",
      "Jeśli opis jest schowany, kliknij „Jak to działa?”.",
      "Sprawdź, że opisy stoją obok siebie w kolejności „1 Eksploruj”, „2 Notatka”, „3 Głos” - tak jak pasek kroków nad nimi.",
      "Kliknij „Eksploruj” w wierszu tabeli i sprawdź, że numerek w pierwszej kolumnie zmienia się w zielony ptaszek, tak samo jak w pasku.",
      "Zwęź okno do szerokości telefonu - kolumny układają się jedna pod drugą.",
    ],
    link: "/eksploruj/nowe",
    area: "contributor",
  },
  {
    id: "krotsze-id-rewizji",
    title: "Krótsze ID rewizji w porównaniu",
    description:
      "Na stronie porównania rewizji ID propozycji było tak długie, że " +
      "rozpychało kolumnę i wypychało nagłówek poza ekran. Teraz " +
      "pokazujemy tylko końcówkę identyfikatora, a pełne ID widać po " +
      "najechaniu myszą.",
    steps: [
      "Zaloguj się jako administrator i wejdź na /admin/rewizje.",
      "Otwórz węzeł, który ma rewizję zgłoszoną przez użytkownika (ID zaczynające się od „proposal_”).",
      "Sprawdź, że podpis w nagłówku kolumny czyta „ID: …” z samą końcówką i mieści się w kolumnie.",
      "Najedź myszą na ten podpis - w dymku systemowym pokazuje się pełne ID rewizji.",
    ],
    link: "/admin/rewizje",
    area: "admin",
  },
  {
    id: "wyszukiwarka-pokazuje-cale-nazwy",
    title: "Wyszukiwarka pokazuje całe nazwy",
    description:
      "Podpowiedzi w wyszukiwarce ucinały długie nazwy wielokropkiem, " +
      "więc dwóch szpitali czy spółek o podobnym początku nazwy nie dało " +
      "się od siebie odróżnić. Nazwa zawija się teraz do kolejnej linii, " +
      "a lista podpowiedzi może być trochę szersza niż samo pole.",
    steps: [
      "Wpisz „szpital” w wyszukiwarkę w nagłówku strony.",
      "Sprawdź, że długie nazwy (np. „Samodzielny Publiczny Zakład Opieki Zdrowotnej Wojewódzki Szpital Specjalistyczny nr 3 w Rybniku”) widać w całości, w kilku liniach, a nie ucięte wielokropkiem.",
      "Wpisz „PO” i sprawdź, że przy partii nazwa jest nad podpisem „Partia”, a nie pod nim.",
    ],
    link: "/",
    area: "public",
  },
  {
    id: "notatki-krotki-wstep-reszta-pod-i",
    title: "Krótszy wstęp w „Notatkach”, reszta pod ikoną (i)",
    description:
      "Nad notatkami zostało jedno pytanie zamiast pięciu linijek prozy - " +
      "cała instrukcja razem z trzema przykładami notatek jest teraz w " +
      "dymku pod ikoną (i) przy nagłówku sekcji. Ten sam mechanizm " +
      "dostała sekcja „Notatki z innych stron” na stronie artykułu, gdzie " +
      "dwa akapity wstępu stały jeden nad drugim.",
    steps: [
      "Zaloguj się i otwórz /eksploruj/tabela, a potem kliknij nazwisko, żeby otworzyć panel boczny (albo wejdź na stronę dowolnej osoby).",
      "W sekcji „Notatki” sprawdź, że pod nagłówkiem została jedna linijka: „Wiesz więcej na temat tej osoby?” - bez akapitu i bez listy przykładów.",
      "Kliknij ikonę (i) obok nagłówka „Notatki”: w dymku ma się pokazać reszta wyjaśnienia i trzy przykładowe notatki. Sprawdź też, że ikona daje się złapać tabulatorem.",
      "Otwórz stronę artykułu, przy którym są notatki z innych stron - sekcja „Notatki z innych stron” nie ma już akapitu wstępu, jego zdanie jest pod (i).",
      "Dodaj własną notatkę i zapisz ją: wstęp razem z ikoną (i) znika, bo instrukcja nie jest już potrzebna.",
    ],
    link: "/eksploruj/tabela",
    area: "contributor",
  },
  {
    id: "panel-mowi-czym-rozni-sie-poprawka-od-zmiany",
    title: "Panel mówi, czym różni się poprawka od zmiany",
    description:
      "„Zaproponuj zmianę” ma teraz pod sobą zdanie o tym, które pola " +
      "poprawia i że propozycja czeka na zatwierdzenie, a przycisk " +
      "notatki, który wcześniej nazywał się „Zgłoś poprawkę”, nazywa się " +
      "„Opisz błąd”. Każdy z trzech przycisków notatek ma dymek mówiący, " +
      "do czego służy - dwie ścieżki trafiają do innych kolejek i teraz " +
      "widać to na ekranie.",
    steps: [
      "Zaloguj się i otwórz /eksploruj/tabela, kliknij nazwisko, żeby otworzyć panel boczny.",
      "Pod przyciskiem „Zaproponuj zmianę” przeczytaj nowe zdanie: poprawia metryczkę (imię i nazwisko, partia, data urodzenia, wykształcenie, linki), propozycja czeka na zatwierdzenie, cokolwiek innego - do notatki niżej.",
      "Niżej, w sekcji „Notatki”, sprawdź, że środkowy przycisk nazywa się „Opisz błąd”, a nie „Zgłoś poprawkę”.",
      "Najedź kursorem na „Dodaj źródło”, „Opisz błąd” i „Zgłoś brak” - każdy ma dymek mówiący, do czego służy; przy „Opisz błąd” dymek odsyła do „Zaproponuj zmianę” dla samej metryczki.",
      "Wyślij propozycję zmiany: zdanie pod przyciskiem znika, zostaje potwierdzenie „Zaproponowano zmianę” z linkiem do podglądu.",
      "Sprawdź to samo na /eksploruj/nowe, gdzie ten sam przycisk stoi w kolumnie obok notatek.",
    ],
    link: "/eksploruj/tabela",
    area: "contributor",
    fixes: ["QUAuKkMLMc6N2OFxFXWl"],
  },
  {
    id: "ocena-faktow-na-stronie-osoby",
    title: "Fakty można oceniać od razu na stronie osoby",
    description:
      "Karty w sekcji „Fakty z artykułów” dostały te same trzy przyciski " +
      "oceny co kolejka /ekstrakcje - Niepoprawny, Za mało informacji, " +
      "Poprawny - więc kogoś, kogo interesuje jedna osoba, nie trzeba już " +
      "odsyłać do kolejki. Pod spodem jest inny mechanizm niż na " +
      "/ekstrakcje: pojedynczy zapis bez nasłuchu Firestore, bo ta sekcja " +
      "montuje wszystkie karty naraz, a nie po kilka za rozwijaczem.",
    steps: [
      "Zaloguj się i wejdź na stronę osoby z dopasowanymi faktami (na seedzie: /osoba/anna-nowak-3).",
      "Przy każdej karcie, w dolnym pasku, mają być trzy okrągłe przyciski: czerwony krzyżyk, żółty znak zapytania i zielony ptaszek.",
      "Kliknij zielony ptaszek - ma się podświetlić (wypełnić) i zostać podświetlony.",
      "Kliknij go drugi raz - podświetlenie ma zgasnąć (to cofnięcie oceny).",
      "Kliknij żółty znak zapytania, a potem zielony ptaszek - ma zostać podświetlony tylko ptaszek, nie oba naraz.",
      "Przycisk „To nie ta osoba” przy nazwisku ma nadal działać niezależnie od oceny.",
      "Odśwież stronę po minucie (odpowiedź jest cache'owana 60 s) - oceniony fakt ma się nadal pokazywać jako oceniony.",
    ],
    link: "/osoba/anna-nowak-3",
    area: "contributor",
  },
  {
    id: "fakty-potwierdzone-na-gorze",
    title: "Potwierdzone fakty na górze, reszta pod nimi i wyszarzona",
    description:
      "Sekcja „Fakty z artykułów” dzieli się teraz na dwa bloki: to, co " +
      "czytelnicy potwierdzili, idzie na górę, a to, czego nikt jeszcze " +
      "nie sprawdził (i to, co zakwestionowano), ląduje pod spodem na " +
      "szarym tle. Każda karta, na której ktoś już głosował, ma dodatkowo " +
      "mały znacznik z liczbą głosów - „Potwierdzony · 2 głosy”, " +
      "„Zakwestionowany · 1 głos”; karta, na którą nikt nie głosował, nie " +
      "pokazuje nic, żeby nie robić kolumny zer.",
    steps: [
      "Zaloguj się i wejdź na stronę osoby z kilkoma faktami (na seedzie: /osoba/anna-nowak-3).",
      "Oceń jeden z faktów jako poprawny (zielony ptaszek) i odczekaj minutę - odpowiedź jest cache'owana 60 s.",
      "Odśwież stronę: oceniony fakt ma być w bloku „POTWIERDZONE PRZEZ CZYTELNIKÓW” na górze, a reszta pod nagłówkiem „JESZCZE NIESPRAWDZONE”.",
      "Karty w drugim bloku mają mieć szare tło, ale tekst cytatu ma dalej być czytelny.",
      "Na potwierdzonej karcie ma być zielony znacznik „Potwierdzony · 1 głos”.",
      "Jeśli żaden fakt nie jest jeszcze oceniony, nagłówków bloków ma nie być w ogóle - jedna zwykła lista, tak jak wcześniej.",
    ],
    link: "/osoba/anna-nowak-3",
    area: "public",
  },
  {
    id: "filtr-typu-faktow-na-stronie-osoby",
    title: "Filtr typu faktów na stronie osoby",
    description:
      "Nad kartami w sekcji „Fakty z artykułów” pojawił się rządek chipów " +
      "z typami faktów, które ta osoba faktycznie ma, i liczbą każdego z " +
      "nich - dzięki temu można obejrzeć same relacje rodzinne albo samo " +
      "zatrudnienie obok siebie. Filtrowanie dzieje się w przeglądarce, " +
      "na już pobranych faktach, więc nie kosztuje ani jednego " +
      "dodatkowego zapytania; rządek nie pokazuje się wcale, gdy " +
      "wszystkie fakty są jednego typu.",
    steps: [
      "Zaloguj się i wejdź na stronę osoby, która ma fakty co najmniej dwóch typów (na seedzie: /osoba/anna-nowak-3 ma zatrudnienie i członkostwo partyjne).",
      "Nad kartami ma być rządek chipów: „Wszystkie (N)”, a dalej np. „Zatrudnienie (1)”, „Członkostwo partyjne (1)”.",
      "Kliknij chip „Członkostwo partyjne” - mają zostać tylko karty tego typu, a liczba w chipie ma się zgadzać z liczbą kart.",
      "Kliknij „Wszystkie” - mają wrócić wszystkie karty.",
      "Wejdź na stronę osoby, której wszystkie fakty są jednego typu - rządka chipów ma nie być w ogóle.",
    ],
    link: "/osoba/anna-nowak-3",
    area: "public",
  },
  {
    id: "link-do-cytatu-w-artykule",
    title: "Link z cytatu częściej trafia w podświetlony fragment artykułu",
    description:
      "Link z cytatu na karcie faktu buduje teraz kilka zapasowych " +
      "zaczepień zamiast jednego: obok całego zakresu „od-do” dokłada " +
      "pojedyncze zdania cytatu, więc podświetlenie działa też tam, gdzie " +
      "scraper skleił śródtytuł z akapitem (przypadek rmf24.pl) - " +
      "fragment tekstu nie może przekroczyć granicy bloku i cały zakres " +
      "przepadał po cichu. Dodatkowo cytat jest teraz czyszczony ze " +
      "spacji przed przecinkiem i kropką, którą zostawia tokenizer " +
      "potoku, a przy cytacie doszedł przycisk kopiowania - na wypadek " +
      "gdy przeglądarka otworzy artykuł w karcie w tle (ctrl+klik) i w " +
      "ogóle nie zastosuje podświetlenia.",
    steps: [
      "Zaloguj się i wejdź na stronę osoby z faktami albo na /ekstrakcje.",
      "Najedź na blok z cytatem - w prawym górnym rogu ma się uwyraźnić przycisk kopiowania.",
      "Podpis nad cytatem ma brzmieć „Zobacz cytat na <domena>”, a nie „Zobacz artykuł”.",
      "Kliknij cytat zwykłym kliknięciem - artykuł ma się otworzyć w nowej karcie i przewinąć do podświetlonego fragmentu.",
      "Kliknij cytat z ctrl (karta w tle) - jeśli przeglądarka nie podświetli fragmentu, kliknij przycisk kopiowania, przejdź do artykułu i wklej cytat w Ctrl+F: ma się znaleźć.",
      "Ikona przycisku ma na dwie sekundy zmienić się w ptaszka po skopiowaniu.",
    ],
    link: "/ekstrakcje",
    area: "contributor",
    fixes: ["pqJ2F41aikHuUFQd8WOK"],
  },
  {
    id: "regulamin-i-polityka-to-dwie-strony",
    title: "„Polityka prywatności” pokazuje politykę, a nie regulamin",
    description:
      "Kliknięcie w stopce „Polityka prywatności”, gdy było się na " +
      "„Regulaminie”, zmieniało adres, ale treść i tytuł karty zostawały " +
      "stare - i odwrotnie. Obie strony dzieliły jeden wpis w pamięci " +
      "podręcznej, więc druga nigdy się nie doczytywała. Wejście na adres " +
      "wprost zawsze działało; teraz działa też przejście z jednej na drugą.",
    steps: [
      "Wejdź na /plik/regulamin i zjedź do stopki.",
      "Kliknij „Polityka prywatności” - ma pojawić się polityka prywatności, a nie regulamin.",
      "Sprawdź, że tytuł karty w przeglądarce też się zmienił.",
      "Kliknij w stopce „Regulamin” - ma wrócić regulamin.",
    ],
    area: "public",
  },
  {
    id: "spolka-nie-wypisana-dwa-razy",
    title: "Spółka nie jest wypisana dwa razy na jednej stronie",
    description:
      "Na stronie instytucji każde powiązanie własnościowe pojawiało się " +
      "dwukrotnie: raz w „Właściciele” albo „Spółki zależne”, a zaraz potem " +
      "jeszcze raz w „Historia powiązań”. Teraz historia pokazuje tylko to, " +
      "czego nie ma w listach powyżej.",
    steps: [
      "Otwórz stronę spółki, która ma właściciela i spółki zależne.",
      "Sprawdź, że firmy z „Właściciele” i „Spółki zależne” nie powtarzają się niżej w „Historia powiązań”.",
      "Sprawdź, że zatrudnienia i pozostałe powiązania są w historii tak jak wcześniej.",
    ],
    area: "public",
  },
  {
    id: "karta-obok-partii-mowi-o-partiach",
    title: "Karta obok wykresu partii nie odsyła już do mapy",
    description:
      "Na zakładce „Partie” mapa znika, ale karta obok cały czas prosiła o " +
      "wybranie regionu z mapy, której nie ma na ekranie. Teraz na tej " +
      "zakładce mówi, co naprawdę robi kliknięcie w partię: otwiera tabelę " +
      "przefiltrowaną po tej partii.",
    steps: [
      "Wejdź na stronę główną i przełącz eksplorator na „Partie”.",
      "Sprawdź, że karta po prawej mówi „Przejdź do tabeli” i prosi o kliknięcie partii na wykresie, a nie regionu na mapie.",
      "Wróć na „Mapa” - karta ma znowu mówić „Analizuj powiązania” i prosić o region.",
    ],
    area: "public",
  },
  {
    id: "tabela-na-calej-szerokosci",
    title: "Tabela zajmuje całe okno, a nie lewą połowę",
    description:
      "Na szerokim monitorze /eksploruj/tabela kończyła się tam, gdzie " +
      "kończyła się treść, i stała przyklejona do lewej krawędzi, a reszta " +
      "okna była pusta. Strona prosi o pełną szerokość, ale nie brała jej. " +
      "Teraz bierze. Poniżej ok. 1120px nic się nie zmienia.",
    steps: [
      "Otwórz /eksploruj/tabela w oknie szerszym niż 1400px i sprawdź, że pasek filtrów i tabela sięgają prawej krawędzi.",
      "Zwęź okno poniżej 1120px i sprawdź, że układ wygląda jak wcześniej.",
    ],
    link: "/eksploruj/tabela",
    area: "public",
  },
  {
    id: "logo-prowadzi-do-pomocy",
    title: "Logo na stronie głównej prowadzi do „Pomóż nam”",
    description:
      "Kliknięcie logo otwierało konkretną nagrodę na zrzutce - limitowaną " +
      "przypinkę - która jest już nieaktualna. Teraz prowadzi na /pomoc, " +
      "gdzie jest aktualna prośba.",
    steps: [
      "Wejdź na stronę główną na komputerze i kliknij logo po lewej - ma otworzyć /pomoc, a nie zrzutkę.",
    ],
    area: "public",
  },
  {
    id: "partie-wyrownane-z-nazwiskiem",
    title: "Chipy partii wyrównane z nazwiskiem i rozsunięte",
    description:
      "Chip partii przy nazwisku siedział kilka pikseli niżej niż samo " +
      "nazwisko, bo wiersz nie miał wyrównania do środka. Dodatkowo dwie " +
      "partie w tym samym kolorze - Nowa Lewica i SLD to ta sama partia po " +
      "zmianie nazwy - stykały się i czytały jak jeden blok. Teraz wiersz " +
      "jest wyrównany do środka, a między chipami jest odstęp.",
    steps: [
      "Wejdź na /osoba/rafal-trzaskowski-8rg6MrDfdiRR7YaAvE5O i sprawdź, że chip partii stoi w jednej linii ze środkiem nazwiska.",
      "Otwórz stronę osoby z dwiema partiami w tym samym kolorze (np. Nowa Lewica i SLD) i sprawdź, że chipy są rozsunięte, a nie sklejone.",
    ],
    area: "public",
  },
  {
    id: "graf-opisy-powiazan",
    title: "Graf może podpisać każdą linię",
    description:
      "Kolory i kreski mówiły, jakiego rodzaju jest powiązanie, ale trzeba " +
      "było znać legendę. Przycisk „Opisy powiązań” na pasku nad grafem " +
      "wypisuje to wprost przy każdej linii - stanowisko, jeśli ktoś je " +
      "wpisał, a jak nie, to rodzaj powiązania. Domyślnie wyłączone, bo przy " +
      "dwóch krokach podpisów jest więcej niż miejsca; wybór trzyma się przy " +
      "przechodzeniu między stronami.",
    steps: [
      "Wejdź na stronę osoby z grafem i sprawdź, że linie są bez podpisów.",
      "Kliknij „Opisy powiązań” na pasku nad grafem - przy liniach mają pojawić się napisy typu „pracuje” czy „kandydował”.",
      "Przejdź na stronę innej osoby: podpisy mają zostać włączone, a przycisk ma mówić „Ukryj opisy”.",
    ],
    area: "public",
  },
  {
    id: "graf-legenda-bez-zwijania",
    title: "Legenda grafu stoi na pasku na stałe",
    description:
      "Przycisk „Ukryj legendę” niczego nie załatwiał: legenda i tak była " +
      "domyślnie rozwinięta, a po wejściu na stronę od nowa wracała " +
      "rozwinięta mimo zwinięcia. Był to jeden przycisk więcej do " +
      "przeczytania po drodze do grafu, więc go nie ma - legenda po prostu " +
      "stoi na pasku.",
    steps: [
      "Otwórz stronę osoby z grafem i sprawdź, że legenda jest na pasku, a przycisku „Ukryj legendę” nie ma.",
    ],
    area: "public",
  },
  {
    id: "okragly-staz-w-instytucjach-publicznych",
    title: "Okrągły staż w instytucjach publicznych",
    description:
      "Nowa strona /eksploruj/staz pokazuje, komu łączny staż w instytucjach " +
      "publicznych wypada równo - 10 lat, 15 lat, 24 lata - w tym miesiącu " +
      "wstecz albo naprzód. To nie jest rocznica objęcia jednego stanowiska: " +
      "sumujemy wszystkie posady, więc równoległe liczą się raz, a przerwy w " +
      "karierze przesuwają datę na później. Ktoś, kto zaczął w 2010, miał " +
      "trzy lata przerwy i wrócił, osiąga dziesięć lat pracy w 2023, a nie w " +
      "2020. Przełącznik „Nadchodzące / Minione” wybiera połowę okna, obie " +
      "zaczynają się od dnia najbliższego dzisiaj. Liczymy tylko " +
      "opublikowane strony i tylko miejsca, o których wiemy, że należą do " +
      "sektora publicznego; pomijamy rady społeczne szpitali, bo za " +
      "zasiadanie w nich nikt nie płaci. Wygląd i przewijanie są takie jak w " +
      "„Ostatnich zatrudnieniach” na stronie głównej.",
    steps: [
      "Wejdź na /eksploruj/staz: ma być siatka kart, na desktopie dwie kolumny, przełącznik „Nadchodzące / Minione” z liczbami przy obu i podpis w rodzaju „26 osób z okrągłym stażem w najbliższym miesiącu”.",
      "Pierwsza karta ma być z dzisiaj albo z najbliższych dni - zielona belka z lewej i wyróżniona data. Ma tam być też zdanie, że daty w przyszłości zakładają pozostanie na stanowisku.",
      "Na karcie: „N lat pracy” przy nazwisku (łączny staż, nie staż na tym jednym stanowisku), stanowisko zajmowane tego dnia, i chip „w N instytucjach”. Liczba lat ma być całkowita.",
      "Znajdź kartę z chipem „z N okresów” - to osoba z przerwą w karierze. Wejdź na jej stronę i sprawdź, że data na karcie jest późniejsza niż rocznica pierwszego zatrudnienia, mniej więcej o długość przerwy.",
      "Kliknij „Minione”: lista ma się przeładować i zacząć od „wczoraj” albo najbliższego dnia wstecz, belki mają być szare, a w adresie ma się pojawić ?zakres=minione. Wróć na „Nadchodzące” - parametr znika.",
      "Przewiń w dół: dwie kolejne strony mają doładować się same, potem pojawia się przycisk „Pokaż więcej”. Po przełączeniu połowy licznik startuje od nowa.",
      "Nikt nie może pojawić się na liście dwa razy - kolejne okrągłe staże dzieli rok przepracowany, więc w oknie dwóch miesięcy mieści się najwyżej jeden.",
      "Link „Okrągły staż” jest w stopce, w sekcji „O projekcie”.",
    ],
    link: "/eksploruj/staz",
    area: "public",
  },
  {
    id: "publikacja-zatwierdza-najnowsza-rewizje",
    title: "„Opublikuj” działa na stronie bez zatwierdzonej rewizji",
    description:
      "Większość stron nigdy nie miała rewizji zatwierdzonej ręcznie - " +
      "pipeline'y zapisują swoją wersję i tyle - więc przycisk „Opublikuj” " +
      "był szary, a dymek tłumaczył, że strona potrzebuje zatwierdzonej " +
      "rewizji. Teraz publikacja zatwierdza przy okazji najnowszą rewizję " +
      "strony i mówi w oknie, z kiedy jest ta wersja. Szary zostaje tylko " +
      "wtedy, gdy nie ma czego zatwierdzić: wszystkie rewizje są odrzucone " +
      "albo proszą o usunięcie strony.",
    steps: [
      "Wejdź na /admin/rewizje i otwórz stronę bez zielonego znacznika „Zatwierdzona” w żadnej kolumnie.",
      "Sprawdź, że przycisk „Opublikuj” u góry da się kliknąć, a dymek mówi, którą wersję zatwierdzi.",
      "Kliknij „Opublikuj”: w oknie ma być niebieska informacja z datą tej wersji.",
      "Potwierdź i sprawdź, że po odświeżeniu najnowsza kolumna ma znacznik „Zatwierdzona”, a strona jest oznaczona jako opublikowana.",
      "To samo z „Opublikuj” przy nazwisku na stronie osoby - dla strony bez zatwierdzonej rewizji przycisk działa tak samo.",
    ],
    link: "/admin/rewizje",
    area: "admin",
  },
  {
    id: "strona-glowna-ma-koniec",
    title: "Strona główna ma wreszcie koniec",
    description:
      "Lista „Ostatnie zatrudnienia” dociągała kolejne karty bez końca, więc " +
      "stopka - a w niej kontakt, źródła i linki do podstron - uciekała w dół " +
      "za każdym razem, gdy ktoś do niej scrollował, i nie dało się jej " +
      "dojść. Teraz feed dociąga sam dwie strony, a potem pokazuje przycisk " +
      "„Pokaż więcej”. Przy okazji przestaje pytać w kółko, kiedy " +
      "serwer odpowiada pustą stroną - to potrafiło się kręcić bez końca, po " +
      "kilkaset odczytów bazy na obrót.",
    steps: [
      "Wejdź na stronę główną i przewiń na sam dół.",
      "Feed dociągnie się dwa razy sam, a potem pojawi się przycisk „Pokaż więcej”.",
      "Przewiń niżej - widać stopkę.",
      "Kliknij przycisk: dochodzą kolejne karty, a przycisk wraca pod nimi.",
    ],
    link: "/",
    area: "public",
  },
  {
    id: "szkic-na-stronie-encji",
    title: "Widać, czy strona jest opublikowana",
    description:
      "Zalogowany czytelnik nie miał jak sprawdzić, czy strona osoby albo " +
      "instytucji, którą właśnie czyta, jest już widoczna publicznie. Przy " +
      "nazwie stoi teraz odznaka „szkic” - taka sama jak w tabeli " +
      "eksploracji - a strona opublikowana nie mówi nic, bo to zwykły stan. " +
      "Admin ma obok niej przycisk „Opublikuj”, więc nie trzeba już " +
      "chodzić po drodze przez listę rewizji. Przy okazji odznaka na stronie " +
      "artykułu przestała kłamać: dla każdego zalogowanego pokazywała " +
      "„szkic” nawet na artykułach dawno opublikowanych.",
    steps: [
      "Zaloguj się i wejdź na stronę opublikowanej osoby - przy nazwisku nie ma żadnej odznaki.",
      "Wejdź na stronę osoby, która czeka na publikację - przy nazwisku stoi pomarańczowa odznaka „szkic”.",
      "Najedź na odznakę: wyjaśnia, że stronę widzą tylko zalogowani.",
      "Jako admin kliknij „Opublikuj” obok odznaki, zatwierdź w oknie - odznaka znika.",
      "To samo sprawdź na stronie instytucji, artykułu i tematu.",
    ],
    area: "contributor",
  },
  {
    id: "eksploruj-menu-wyszukiwarek",
    title: "„Eksploruj” na stronie osoby to menu, a nie osiem kart naraz",
    description:
      "Przycisk otwierał od razu wszystkie wyszukiwania - rejestr.io, " +
      "Wikipedię i zapytania Google dla każdego miasta - więc sprawdzenie " +
      "jednej rzeczy kończyło się zamykaniem siedmiu kart. Teraz rozwija " +
      "listę, z której można wybrać jedno wyszukiwanie; „Otwórz wszystkie” " +
      "zostało na górze listy razem z ostrzeżeniem o blokadzie okienek. " +
      "Pozycje są zwykłymi linkami, więc działa na nich środkowy przycisk " +
      "myszy i „kopiuj adres”. Przycisk w tabeli eksploracji zostaje bez " +
      "zmian - tam ogląda się osobę, której się jeszcze nie zna.",
    steps: [
      "Jako admin wejdź na stronę osoby i kliknij ikonę „Eksploruj” obok nazwiska.",
      "Wybierz jedno wyszukiwanie - otwiera się jedna karta.",
      "Otwórz menu ponownie i kliknij „Otwórz wszystkie” - zachowanie jak wcześniej.",
      "Sprawdź, że pozycja z Google ma adres do skopiowania (prawy przycisk myszy).",
    ],
    area: "admin",
  },
  {
    id: "tabela-sortowanie-po-liczbie-faktow",
    title: "Tabelę można ustawić według liczby faktów o osobie",
    description:
      "Tabela porządkowała osoby po ocenach albo po liczbie notatek. " +
      "Doszło trzecie: liczba faktów, które pipeline wydobył o tej osobie z " +
      "artykułów - czyli to, o kim jest najwięcej do przeczytania, a nie " +
      "tylko to, kogo najwięcej osób oceniło. Liczba pokazuje się też pod " +
      "sumą ocen w wierszu, obok liczby notatek.",
    steps: [
      "Wejdź na /eksploruj/tabela i w menu „Sortowanie” wybierz „Liczba faktów” - tabela ma się przeładować, a przycisk pokazać „Fakty” ze strzałką.",
      "To samo z nagłówka: kliknij menu przy kolumnie „Oceny” i wybierz „liczba faktów”; nagłówek ma dopisać, po czym sortuje.",
      "W pierwszych wierszach pod sumą ocen ma się pojawić podpis w rodzaju „5 faktów” (a przy osobie z notatkami „2 notatki · 5 faktów”).",
      "Kliknij nazwisko z góry listy i sprawdź w panelu bocznym (albo na stronie osoby), że faktów faktycznie jest tyle.",
      "Skopiuj link z karty udostępniania - ma zawierać sortBy=factsCount i po otwarciu dawać tę samą kolejność.",
    ],
    link: "/eksploruj/tabela",
    area: "public",
  },
  {
    id: "statystyki-mniej-rodzajow-zmian",
    title: "Wykres aktywności ma cztery rodzaje zmian zamiast siedmiu",
    description:
      "Wykres „Co się działo w bazie” dzielił każdy dzień na siedem pasków, " +
      "więc legenda była dłuższa niż to, co z niej wynikało. Ocena osoby i " +
      "ocena ekstrakcji to teraz jedna „Ocena”, komentarze zniknęły, a z " +
      "działań administratora zostały tylko opublikowane strony - reszta " +
      "kolejki jest w panelu admina. Słupki są też szersze, bo przy " +
      "trzydziestu dniach odstęp między nimi był większy niż one same, a " +
      "przerwy między kolorami w jednym słupku są o połowę cieńsze.",
    steps: [
      "Wejdź na /eksploruj/statystyki i spójrz na kafelki nad wykresem - ma ich być cztery, nie siedem.",
      "Na wykresie „Co się działo w bazie” słupki mają niemal stykać się bokami; przełącz zakres na 7 i 90 dni i sprawdź, że w obu wygląda to sensownie.",
      "Przełącz wykres na widok tabeli (ikona obok) - kolumny mają odpowiadać tym samym czterem rodzajom.",
      "W tabeli „Najaktywniejsi” liczby w kolumnie „Ocena” to suma dawnych ocen osób i ocen ekstrakcji, a „Razem” nie liczy już komentarzy.",
    ],
    link: "/eksploruj/statystyki",
    area: "public",
  },
  {
    id: "pomiar-tabeli-eksploruj",
    title: "Wiemy, co ludzie robią w tabeli",
    description:
      "Tabela jest drugą najczęściej otwieraną stroną, ale trzech na " +
      "czterech czytelników, którzy na niej zaczynają, wychodziło bez śladu " +
      "- filtry, sortowanie i przewijanie stron zmieniają tylko adres, więc " +
      "dla statystyk wyglądały jak nic. Teraz każde z nich się liczy. " +
      "Wygląd i działanie strony bez zmian.",
    steps: [
      "Wejdź na /eksploruj/tabela, ustaw filtr partii, posortuj kolumnę i przejdź na drugą stronę wyników - wszystko ma działać jak dotąd.",
      "Kliknij nazwisko: ma się otworzyć panel boczny osoby.",
      "Kliknij „Wyczyść” - wszystkie filtry znikają naraz.",
      "Skopiuj link z karty udostępniania i sprawdź, że otwiera tę samą przefiltrowaną tabelę.",
    ],
    link: "/eksploruj/tabela",
    area: "public",
  },
  {
    id: "pomiar-uzycia-strony",
    title: "Wiemy wreszcie, w co ludzie na stronie klikają",
    description:
      "Strona zbierała dotąd tylko odsłony - nie było widać ani czego " +
      "szukacie w wyszukiwarce, ani czy ktokolwiek otwiera „Partie” na " +
      "stronie głównej, ani czy formularz wolontariusza kliknęła choć jedna " +
      "osoba. Teraz każde z tych zdarzeń trafia do Plausible pod własną " +
      "nazwą. Nic się nie zmienia w tym, co widać: to ten sam interfejs, " +
      "tylko policzony. Statystyki są zbiorcze i nadal bez ciasteczek.",
    steps: [
      "Na stronie głównej przełącz zakładkę z „Mapa” na „Partie” i z powrotem.",
      "Wpisz coś w wyszukiwarkę i wybierz podpowiedź - albo wpisz nazwisko, którego nie ma, i sprawdź, czy proponuje dodanie osoby.",
      "Kliknij kafelek na mapie, a potem kwadrat partii w drzewie na zakładce „Partie” - oba powinny prowadzić tam, gdzie prowadziły wcześniej.",
      "Wejdź na /pomoc i kliknij dowolny link wychodzący (formularz, Patronite, Slack) - ma się otworzyć w nowej karcie tak jak dotąd.",
    ],
    link: "/",
    area: "public",
  },
  {
    id: "szpitale-bez-ostrzezen-hydracji-po-zalogowaniu",
    title: "Strona szpitali nie zgłasza błędów hydracji po zalogowaniu",
    description:
      "Zalogowany czytelnik dostawał w konsoli kilkanaście ostrzeżeń Vue i " +
      "stronę zbudowaną na nowo; teraz kto czyta, strona sprawdza dopiero po " +
      "wczytaniu i wtedy dociąga świeże liczby.",
    steps: [
      "Zalogowany otwórz /eksploruj/szpitale z otwartą konsolą: żadnych „Hydration … mismatch”, a zestawienie i linki „Zobacz osoby” są na miejscu.",
    ],
    link: "/eksploruj/szpitale",
    area: "contributor",
  },
  {
    id: "wzmianki-i-cytowane-notatki-ten-sam-naglowek",
    title:
      "„Artykuły, które o tym wspominają” i „Notatki z innych stron” mają nagłówek jak reszta sekcji",
    description:
      "Obie sekcje rysowały nagłówek własnym przepisem; teraz używają tego " +
      "samego szablonu co „Notatki” i „Zmiany na stanowisku”, więc ikona, " +
      "tytuł i podpis pod nim wyglądają wszędzie tak samo.",
    steps: [
      "Na stronie osoby ze wzmiankami w prasie i na stronie artykułu z notatkami z innych stron porównaj te nagłówki z nagłówkiem „Notatki” obok.",
    ],
    link: "/",
    area: "public",
  },
  {
    id: "notatki-ten-sam-kafel",
    title: "Notatki są takimi samymi kafelkami jak reszta strony",
    description:
      "Sam nagłówek „Notatki” to było za mało: pojedyncza notatka wciąż " +
      "wyglądała jak niewypełniony formularz - tekst siedział w polu do " +
      "wpisywania, nad nim wisiało szare pytanie do autora („Czego tu " +
      "brakuje?”), a litery były dwa razy większe niż w sekcjach obok. Teraz " +
      "notatka to zwykły kafelek - biała, cienka ramka, zaokrąglone rogi i " +
      "zielona krawędź po lewej - dokładnie taki sam jak karty w „Zmianach na " +
      "stanowisku” i na stronie spółki, bo wszystkie rysuje już jedna reguła " +
      "zamiast pięciu przepisanych ręcznie kopii. Pole do pisania pojawia się " +
      "dopiero wtedy, gdy sam edytujesz swoją notatkę. Adres źródła jest " +
      "podpisany nazwą serwisu zamiast uciętego w pół linku, a notatki idą " +
      "jedna pod drugą na całą szerokość, jak powiązania nad nimi.",
    steps: [
      "Wejdź zalogowany na stronę osoby, która ma notatki, np. /osoba/marzena-slomka-a8sCGsKrCC6OyVDmkOeg. Notatki mają być zwykłym tekstem - żadnej ramki pola do wpisywania, żadnego szarego pytania nad tekstem.",
      "Porównaj kafelek notatki z kartą w sekcji „Zmiany na stanowisku” nad nią: ta sama ramka, to samo zaokrąglenie rogów, ta sama zielona krawędź po lewej i ta sama wielkość liter.",
      "Najedź myszką na notatkę - ramka ma zzielenieć i pojawić się delikatny cień, tak samo jak przy najechaniu na kartę zmiany na stanowisku.",
      "Sprawdź adres źródła: ma być podpisany nazwą serwisu (np. „wyborcza.pl”), a nie uciętym w połowie długim linkiem. Kliknięcie otwiera oryginał w nowej karcie.",
      "Zwróć uwagę, że nagłówki „Historia powiązań”, „Zmiany na stanowisku”, „Notatki” i „Fakty z artykułów” zaczynają się teraz w jednej linii, jeden pod drugim.",
      "Kliknij „Opisz błąd”, wpisz treść i zapisz. Dopiero w trybie edycji ma być widoczne pole do pisania razem z pytaniem pomocniczym; po zapisaniu wraca zwykły tekst.",
      "Kliknij „Edytuj”, potem „Anuluj” - notatka ma wrócić do poprzedniej treści.",
      "Trzy przyciski dodawania („Dodaj źródło”, „Opisz błąd”, „Zgłoś brak”) mają być w jednym rzędzie i bez kolorowych obwódek, tak jak „Dodaj” w „Historii powiązań”.",
      "To samo sprawdź na stronie spółki (/instytucja/...), artykułu i tematu, w panelu bocznym otwieranym z /eksploruj/tabela oraz na /eksploruj/nowe - notatki rysuje wszędzie ten sam komponent.",
      "Na telefonie: notatki mają iść jedna pod drugą na całą szerokość, tak jak powiązania nad nimi.",
    ],
    link: "/osoba/marzena-slomka-a8sCGsKrCC6OyVDmkOeg",
    area: "public",
  },
  {
    id: "szpitale-linki-do-obecnych-miejsc",
    title: "Linki ze strony szpitali prowadzą do obecnych członków rad",
    description:
      "Słupki wykresu, lista województw i przyciski „Sprawdzaj osoby ze " +
      "szpitali” i „Cała lista w tabeli” otwierały wszystkich, którzy " +
      "kiedykolwiek zasiadali w radzie szpitala. Teraz każdy z tych linków " +
      "dodaje filtr „obecnie zatrudniony”, więc pokazuje ludzi, którzy " +
      "zasiadają w niej dziś.",
    steps: [
      "Na /eksploruj/szpitale kliknij słupek partii albo „Cała lista w tabeli” - w adresie ma być currentlyEmployed=selected, a w tabeli tylko osoby z trwającym miejscem w szpitalu.",
    ],
    link: "/eksploruj/szpitale",
    area: "public",
  },
  {
    id: "osoba-wspomniana-w-artykulach",
    title: "Na stronie osoby i spółki widać artykuły, które o nich wspominają",
    description:
      "Sekcja była w kodzie od dawna i nigdy nic nie pokazywała: brała " +
      "powiązania z grafu, a graf z założenia wyrzuca wszystko, co dotyka " +
      "artykułu. Teraz czyta je osobno - i te znalezione przez model, i te " +
      "dopisane ręcznie na stronie artykułu, i te powstałe z dopisania źródła " +
      "do notatki. Najnowsze na górze. Powiązanie czekające na zatwierdzenie " +
      'widzą tylko zalogowani, z plakietką "szkic".',
    steps: [
      "Wejdź na stronę osoby, o której pisała prasa.",
      'Zjedź do sekcji "Artykuły, które o tym wspominają".',
      "Sprawdź, że kafelek prowadzi na stronę artykułu i pokazuje domenę oraz datę.",
      "To samo na stronie spółki.",
      "Wyloguj się: szkice powinny zniknąć, opublikowane zostać.",
    ],
    area: "public",
  },
  {
    id: "zrodlo-w-notatce-oznacza-osobe",
    title:
      "Źródło dopisane do notatki oznacza osobę jako wspomnianą w artykule",
    description:
      "Dopisanie źródła tworzyło stronę artykułu i na tym się kończyło - " +
      "artykuł trafiał do bazy niepowiązany z nikim, więc jego sekcja " +
      '"Wspomniane osoby i instytucje" była pusta, a graf pod nim nie miał ' +
      "co narysować. Teraz w tym samym zapisie powstaje powiązanie z osobą " +
      "albo spółką, przy której notatka wisi. Ten sam adres wpisany na dwa " +
      "sposoby (z www, ze slashem na końcu) to jeden artykuł, a nie dwa.",
    steps: [
      "Zaloguj się i dodaj do notatki przy osobie źródło z adresem artykułu.",
      'Zapisz i przejdź żetonem "Artykuł" na stronę artykułu.',
      'Sprawdź, że osoba jest w "Wspomniane osoby i instytucje" (jako szkic).',
      "Wróć do notatki i zapisz ją jeszcze raz - nie powinno powstać drugie powiązanie ani drugi artykuł.",
    ],
    area: "contributor",
  },
  {
    id: "artykul-zbiera-notatki",
    title:
      "Strona artykułu pokazuje notatki napisane przy osobach i spółkach, a własne notatki są krótkie",
    description:
      "Źródło dopisane do notatki przy osobie jest notatką o tym artykule - " +
      "ale widać ją było tylko tam, gdzie ją napisano. Strona artykułu zbiera " +
      "je teraz wszystkie, razem ze stroną, przy której powstały: kilka " +
      "powodów, dla których różni ludzie trzymają ten sam tekst, obok tekstu. " +
      "Łączymy po artykule i po adresie, więc łapią się też notatki starsze " +
      "niż ta funkcja oraz zgłoszenia poprawek, które adres mają, a artykułem " +
      "nigdy się nie stają. Widoczne po zalogowaniu, bo notatki przy osobach " +
      "też są. Przy okazji notatka dodawana na samym artykule to teraz jeden " +
      "przycisk i pole tekstu - adres, który wpisywało się wcześniej, był " +
      "adresem strony, na której już jesteś.",
    steps: [
      'Zaloguj się, wejdź na stronę osoby i dodaj notatkę typu "Dodaj źródło" z adresem artykułu.',
      'Zapisz i poczekaj, aż pojawi się żeton "Artykuł".',
      "Przejdź nim na stronę artykułu.",
      'Sprawdź sekcję "Notatki z innych stron" - powinna być tam Twoja notatka z nazwiskiem osoby.',
      'Niżej dodaj notatkę do samego artykułu: powinien być jeden przycisk "Dodaj notatkę" i żadnego pola na adres.',
    ],
    area: "contributor",
  },
  {
    id: "fakt-na-powiazanie",
    title: "Wydobyty fakt można zamienić na powiązanie w grafie",
    description:
      "Do tej pory fakt wydobyty z artykułu można było tylko ocenić - i na " +
      "tym się kończyło: nic nie czytało tej oceny, a żeby zapisać to, co fakt " +
      "mówi, trzeba było przepisać go ręcznie w formularzu na stronie osoby. " +
      'Karta faktu ma teraz przycisk "Utwórz powiązanie". Osobę bierzemy z ' +
      "dopasowania zrobionego przy imporcie, drugą stronę wskazujesz sam - " +
      "nazwa firmy w artykule to zwykły tekst, a dwie firmy noszą tę samą " +
      "nazwę równie często jak dwie osoby. Powiązanie powstaje jako szkic i " +
      "ma artykuł jako źródło. Dotyczy zatrudnienia i relacji osobistych; " +
      "członkostwo partyjne i rola w aferze nie mają jeszcze typu powiązania " +
      "i przycisku nie dostają.",
    steps: [
      "Zaloguj się i wejdź na stronę artykułu, z którego coś wydobyto.",
      'Rozwiń "Wydobyte fakty".',
      'Na fakcie o zatrudnieniu kliknij "Utwórz powiązanie".',
      "Wskaż pracodawcę, sprawdź stanowisko i zapisz.",
      "Kliknij drugi raz to samo - powinno trafić w to samo powiązanie, a nie utworzyć drugie.",
      "Wejdź na stronę tej osoby i sprawdź, że powiązanie tam jest, oznaczone jako szkic.",
    ],
    area: "contributor",
  },
  {
    id: "rada-spoleczna-takze-na-stronie-szpitala",
    title: "Rada społeczna nazwana tak samo na stronie szpitala",
    description:
      "Nazwa organu nadzoru była poprawiana tylko tam, gdzie wiersz " +
      "prowadził do instytucji: na stronie osoby i w „Ostatnio " +
      "zatrudnionych”. Na stronie samego szpitala wiersz prowadzi do " +
      "osoby, więc nie było z czego odczytać, jaki organ ma ta " +
      "instytucja - i wszystkie 892 miejsca w radach społecznych 238 " +
      "szpitali były tam nadal podpisane „Rada Nadzorcza”, czyli " +
      "dokładnie na tej stronie, na której najłatwiej to zauważyć. Teraz " +
      "strona instytucji mówi o sobie kartce z powiązaniami, więc podpis " +
      "jest ten sam po obu stronach powiązania. Tak samo w sekcji „Zmiany " +
      "na stanowisku” - nagłówki funkcji biorą nazwę organu z rejestru, " +
      "po obu stronach: na stronie szpitala i na stronie osoby.",
    steps: [
      "Wejdź na stronę szpitala („Wojewódzki Szpital dla Nerwowo i Psychicznie Chorych „Dziekanka” w Gnieźnie”) i sprawdź w „Historii powiązań”, że członkowie organu nadzoru są podpisani „Rada Społeczna”, a nie „Rada Nadzorcza”.",
      "Na tej samej stronie sprawdź nagłówki w „Zmianach na stanowisku” - jeśli jakieś są, mają mówić „Rada Społeczna” i stać zaraz po „Zarządzie”.",
      "Kliknij nazwisko z tej listy i sprawdź, że na stronie osoby to samo powiązanie jest podpisane tak samo.",
      "Wejdź na stronę spółki z prawdziwą radą nadzorczą (np. PKP SKM w Trójmieście) i sprawdź, że tam nadal jest „Rada Nadzorcza”.",
    ],
    link: "/instytucja/wojewodzki-szpital-dla-nerwowo-i-psychicznie-chorych-dziekanka-im-aleksandra-piotrowskiego-w-gnieznie-gniezno-3s7wdCYxNJnOrufj3T7r",
    area: "public",
  },
  {
    id: "rozbicie-wyniku-w-tabeli",
    title: "Wynik w tabeli mówi, skąd się wziął",
    description:
      "Liczba w kolumnie „Głosy łącznie” sumowała głosy ludzi z najwyższą " +
      "oceną modelu, więc czwórka mogła znaczyć cztery zgodne modele albo " +
      "jedną przekonaną osobę - i nie dało się ich odróżnić. Teraz kliknięcie " +
      "w liczbę pokazuje, ile modeli oceniło tę osobę, co każdy z nich " +
      "powiedział i ile osób na nią zagłosowało. Osoby, której nikt i żaden " +
      "model nie ocenił, nadal pokazujemy jako samą liczbę.",
    steps: [
      "Wejdź na /eksploruj/tabela i posortuj malejąco po kolumnie „Głosy łącznie”.",
      "Kliknij liczbę w tej kolumnie przy osobie z góry listy.",
      "Sprawdź, że karta wymienia modele z ich ocenami i liczbę osób, które głosowały.",
      "Sprawdź, że przy kilku modelach karta mówi, iż do wyniku liczy się tylko najwyższa ocena.",
      "Znajdź osobę z wynikiem 0 i sprawdź, że liczba nie jest klikalna.",
    ],
    link: "/eksploruj/tabela",
    area: "public",
  },
  {
    id: "model-ocenia-po-artykulach",
    title: "Osoby z artykułami w bazie trafiają wyżej w kolejce",
    description:
      "Nowy model oceniający („Artykuły w bazie”) bierze pod uwagę fakty " +
      "wyciągnięte z artykułów i dopasowane do konkretnej osoby. Im o więcej " +
      "różnych artykułów chodzi, tym wyżej - kilka faktów z jednego tekstu to " +
      "wciąż jedno źródło. Fakt, który ktoś oznaczył jako błędny albo jako " +
      "dotyczący innej osoby, przestaje się liczyć.",
    steps: [
      "Wejdź na /eksploruj/tabela i kliknij wynik osoby, o której mamy artykuły.",
      "Sprawdź, że na liście modeli jest „Artykuły w bazie”.",
    ],
    link: "/eksploruj/tabela",
    area: "contributor",
  },
  {
    id: "statystyki-powiazan-duzych-wezlow",
    title: "Statystyki powiązań największych instytucji znów się przeliczają",
    description:
      "Liczby liczone z powiązań - staż, „obecnie zatrudniony”, lista " +
      "powiązanych podmiotów - nie odświeżały się dla węzłów mających " +
      "więcej niż 15 różnych powiązań. Zapytanie, które je przelicza, " +
      "przekraczało limit Firestore na złożoność i kończyło się błędem, a " +
      "błąd był po cichu połykany, więc statystyki zostawały takie, jakie " +
      "zostawił po sobie ostatni import. W ostatnim tygodniu sierpnia " +
      "dotyczyło to co najmniej 85 węzłów, w tym Warszawy i Krakowa - " +
      "czyli akurat tych, które mają najwięcej powiązań. Przy okazji samo " +
      "przeliczanie przeniosło się z „od razu przy każdej zmianie " +
      "powiązania” na „raz na minutę, zbiorczo”: pojedyncza zmiana jest " +
      "widoczna do minuty później, za to masowy import nie kosztuje już " +
      "milionów odczytów bazy.",
    steps: [
      "Wejdź na stronę instytucji z dużą liczbą powiązań, np. Miasto Warszawa.",
      "Sprawdź, że liczba powiązanych podmiotów w statystykach zgadza się z listą powiązań na stronie.",
      "Dodaj albo usuń jedno powiązanie i odczekaj minutę.",
      "Odśwież stronę - statystyki mają uwzględniać tę zmianę.",
      "W Eksploruj ustaw filtr „obecnie zatrudniony” i sprawdź, że osoby powiązane z tą instytucją są w wynikach.",
    ],
    area: "public",
  },
  {
    id: "strzalki-na-liscie-regionu-w-jednej-linii",
    title: "Strzałki na liście osób regionu stoją w jednej kolumnie",
    description:
      "Na stronie głównej, po kliknięciu powiatu, strzałka w wierszu osoby z " +
      "partią stała kilka pikseli niżej niż w wierszu bez partii. Teraz " +
      "wszystkie są na jednej wysokości, a bardzo długa nazwa partii kończy " +
      "się wielokropkiem zamiast wypychać strzałkę. Kilka partii w jednym " +
      "wierszu układa się w dwie linie, więc na wąskim telefonie strzałka " +
      "też zostaje na karcie.",
    steps: [
      "Kliknij powiat na mapie, w którym ktoś ma partię, i porównaj strzałki w wierszach z partią i bez.",
      "Warszawa na telefonie: osoba z trzema partiami ma strzałkę tam, gdzie pozostałe wiersze.",
    ],
    link: "/",
    area: "public",
  },
  {
    id: "rewizje-w-panelu-tym-samym-przyciskiem",
    title: "„Rewizje” w panelu bocznym wygląda jak na stronie osoby",
    description:
      "Skrót do rewizji w panelu bocznym tabeli był szarym przyciskiem z " +
      "napisem. Teraz jest tym samym kwadratowym przyciskiem z ikoną i " +
      "dymkiem, co w nagłówku strony osoby.",
    steps: [
      "Jako admin kliknij nazwisko w /eksploruj/tabela i porównaj przycisk obok „Zaproponuj zmianę” z tym na stronie osoby.",
    ],
    link: "/eksploruj/tabela",
    area: "admin",
  },
  {
    id: "zrodla-zaczynaja-sie-od-listy",
    title: "„Źródła” zaczynają się od źródeł",
    description:
      "Stronę otwierało sześć linijek zastrzeżenia prawnego, a sześć linijek " +
      "na monitorze to szesnaście na telefonie: pierwszy tytuł artykułu " +
      "zaczynał się dopiero 670 pikseli niżej, czyli dwa ekrany po tym, jak " +
      "ktoś kliknął „Źródła”. Zastrzeżenie zostaje na górze strony, bo tam " +
      "jest jego miejsce - ale jako jedna linijka, którą się rozwija. Pod " +
      "tabelę go nie przenosimy: to byłoby ukrycie go, a nie skrócenie.",
    steps: [
      "Otwórz /zrodla. Na górze ma być jeden zwijany wiersz „Na czym opiera się ta strona i czego nie twierdzimy”, a nie akapit.",
      "Kliknij go - rozwija się pełny tekst zastrzeżenia, słowo w słowo ten sam co wcześniej.",
      "Na telefonie (375px) tabela ze źródłami ma się zaczynać na pierwszym ekranie.",
    ],
    link: "/zrodla",
    area: "public",
  },
  {
    id: "telefon-bez-przewijania-w-bok",
    title: "Strony przestały uciekać w bok na telefonie",
    description:
      "Pod „Pomóż uzupełnić te liczby” na stronie rad szpitali stały obok " +
      "siebie dwa przyciski, których napisy razem potrzebują 424 pikseli, a " +
      "telefon daje 311 - a przycisk nigdy nie łamie swojego napisu. Strona " +
      "nie tyle wystawała poza ekran, co się do tego rzędu rozciągnęła: 502 " +
      "piksele zamiast 375, więc każda karta na niej była za szeroka i całość " +
      "dało się przesuwać palcem w bok. Przyciski stoją teraz na telefonie " +
      "jeden pod drugim, a od szerokości tabletu wracają obok siebie. Samo " +
      "rozciąganie naprawione jest raz dla wszystkich stron, bo brało się z " +
      "układu wspólnego dla całego serwisu - na /eksploruj/statystyki robiło " +
      "z 375-pikselowego telefonu dokument szeroki na 382 piksele, choć nic " +
      "na tej stronie nie było przycięte.",
    steps: [
      "Otwórz /eksploruj/szpitale na telefonie (albo w trybie urządzenia mobilnego, 375px) i spróbuj przesunąć stronę palcem w bok - nie ma drgnąć.",
      "W karcie „Pomóż uzupełnić te liczby” przyciski „Sprawdzaj osoby ze szpitali” i „Cała lista w tabeli” mają być jeden pod drugim, każdy na całą szerokość karty.",
      "Rozszerz okno powyżej 600 pikseli - te same przyciski wracają obok siebie.",
      "Oba prowadzą tam, gdzie wcześniej: pierwszy do kolejki szpitali, drugi do tabeli przefiltrowanej na szpitale.",
      "To samo sprawdź na /eksploruj/statystyki i /zrodla - żadna z nich nie ma się przesuwać w bok, a karty mają kończyć się na krawędzi ekranu.",
    ],
    link: "/eksploruj/szpitale",
    area: "public",
  },
  {
    id: "porownanie-rewizji-da-sie-przewinac",
    title: "Porównanie rewizji da się przewinąć i zawęzić",
    description:
      "Na /admin/rewizje/<id> każda rewizja to osobna kolumna, więc węzeł, " +
      "który pipeline wgrywa co noc, rozjeżdżał się na kilka ekranów w bok. " +
      "Strona siedzi we flexowym kontenerze, a element flexa nie zwęża się " +
      "poniżej swojej treści - tabela rozpychała więc stronę zamiast się " +
      "przewijać, a `overflow-x: hidden` z Vuetify obcinał prawe kolumny bez " +
      "żadnego sposobu, żeby do nich dojechać. Teraz przewija się sama " +
      "tabela, a jej pasek stoi na dole okna zamiast na dole całej listy " +
      "pól. Nad tabelą doszły trzy filtry - wszystkie, od ludzi, oczekujące " +
      "- z licznikami, żeby dziesięć restartów pipeline'u nie stało między " +
      "recenzentem a propozycją, po którą przyszedł.",
    steps: [
      "Wejdź na /admin/rewizje i otwórz węzeł z dużą liczbą rewizji (kolumna „Rewizje łącznie”).",
      "Sprawdź, że strona nie rozjeżdża się w bok, a sama tabela ma poziomy pasek przewijania i da się nim dojechać do ostatniej kolumny.",
      "Przewiń tabelę w dół - poziomy pasek ma zostać widoczny, nie uciekać pod koniec listy pól.",
      "Kliknij „Od ludzi” - mają zostać tylko rewizje bez plakietki „Auto”, a licznik obok ma mówić, ile z ilu widać.",
      "Kliknij „Oczekujące” - ma zniknąć kolumna zatwierdzona i te odrzucone.",
      "Wejdź z kolejki /admin/rewizje/kolejka w „Pełne porównanie” konkretnej rewizji i włącz filtr, który by ją odciął - podświetlona kolumna ma zostać widoczna mimo filtra.",
    ],
    link: "/admin/rewizje",
    area: "admin",
  },
  {
    id: "widac-wlasna-propozycje-na-stronie",
    title: "Strona instytucji pokazuje, co się na niej zaproponowało",
    description:
      "Po wysłaniu „Zaproponuj zmianę” strona wracała do wersji sprzed " +
      "zmiany i nie mówiła nic więcej - potwierdzenie znikało przy " +
      "odświeżeniu, a jedyne miejsce z odpowiedzią było na /profil. Jedna " +
      "osoba wysłała przez to tę samą poprawkę do spółki kilka razy. Teraz " +
      "pod nagłówkiem instytucji stoi karta „Twoje propozycje zmian do tej " +
      "strony”: status każdej z nich, co dokładnie zmienia, podgląd strony w " +
      "tej wersji i powód odrzucenia, jeśli redakcja odmówiła. Serwer " +
      "dokłada się z drugiej strony - to samo zgłoszenie wysłane dwa razy " +
      "trafia w tę samą propozycję zamiast zakładać kolejną, a propozycja, " +
      "która niczego nie zmienia, nie przechodzi w ogóle. Admin ma tam też " +
      "skrót „Rewizje” do historii zmian spółki, którego strona instytucji " +
      "- w odróżnieniu od strony osoby - nigdy nie miała.",
    steps: [
      "Zaloguj się i wejdź na stronę dowolnej instytucji. Dopóki nic tu nie zgłosiłeś, żadnej karty z propozycjami nie ma.",
      "Kliknij „Zaproponuj zmianę”, zmień opis i wyślij. Pod nagłówkiem ma się pojawić karta „Twoje propozycje zmian do tej strony” ze statusem „Oczekuje”.",
      "Odśwież stronę - karta ma tam nadal być, razem z podpisem mówiącym, ile propozycji czeka na redakcję.",
      "Kliknij „Podgląd tej wersji”: strona ma się pokazać z Twoją zmianą i paskiem informującym, że to podgląd.",
      "Wyślij dokładnie tę samą zmianę drugi raz. Potwierdzenie ma powiedzieć „Tę zmianę już zgłosiłeś”, a na karcie ma dalej być jedna propozycja, nie dwie.",
      "Otwórz „Zaproponuj zmianę” i wyślij formularz bez żadnej zmiany - w oknie ma się pojawić czerwony komunikat, że propozycja niczego nie zmienia.",
      "Jako admin sprawdź, że przy „Zaproponuj zmianę” jest przycisk „Rewizje” prowadzący do /admin/rewizje/<id spółki>; jako zwykły użytkownik tego przycisku ma nie być.",
    ],
    area: "contributor",
  },
  {
    id: "notatki-spolki-na-calej-szerokosci",
    title: "Notatki spółki otwierają się pod kartą, nie obok niej",
    description:
      "Przycisk „Notatki” na karcie spółki dzielił ją dotąd na dwie kolumny: " +
      "szczegóły po lewej, notatki po prawej. Na /eksploruj/tabela, gdzie " +
      "karta zbiera wszystkie wybrane filtrem spółki, taka połówka była za " +
      "wąska, żeby przeczytać w niej wklejony cytat. Notatki otwierają się " +
      "teraz pod szczegółami, na całej szerokości karty. W kolejce " +
      "/eksploruj/nowe, gdzie sekcja notatek i tak zajmuje pół ekranu, " +
      "kolejne wpisy przestały się dodatkowo dzielić na dwie kolumny.",
    steps: [
      "Zaloguj się i wejdź na /eksploruj/tabela z wybraną spółką (np. przez filtr firmy) - nad tabelą stoi karta „Wybrane firmy”.",
      "Rozwiń szczegóły spółki i kliknij „Notatki”: sekcja ma się pojawić pod danymi spółki i zajmować całą szerokość karty, a nie stanąć obok nich.",
      "Dodaj dwie notatki - mają leżeć jedna pod drugą, każda na całą szerokość.",
      "To samo sprawdź na stronie spółki (/instytucja/...) - tam karta zachowuje się tak samo.",
      "Na /eksploruj/nowe otwórz kolejkę: notatki po prawej stronie mają iść w jednej kolumnie, po jednym wpisie w wierszu.",
    ],
    link: "/eksploruj/tabela",
    area: "contributor",
  },
  {
    id: "poprawianie-powiazan",
    title: "Powiązanie da się poprawić bez usuwania go",
    description:
      "„Zaproponuj zmianę” na stronie osoby zmienia jej imię, partię i linki " +
      "- czyli najmniej z tego, co ta strona twierdzi. Same powiązania, a " +
      "więc stanowiska i daty, dało się dotąd tylko dodać albo usunąć: " +
      "literówka w nazwie funkcji albo rok wzięty z nieaktualnego odpisu " +
      "wymagały skasowania wpisu przez admina i wklepania go od nowa. Teraz " +
      "każdy wiersz w „Historii powiązań” ma ołówek. Zalogowany użytkownik " +
      "zgłasza poprawkę do zatwierdzenia, admin zapisuje ją od razu. Kogo " +
      "powiązanie łączy i jakiego jest rodzaju, nie zmienia się tu celowo - " +
      "przesunięcie końca to inne twierdzenie, a nie poprawka.",
    steps: [
      "Zaloguj się i wejdź na stronę dowolnej osoby z zatrudnieniem. W „Historii powiązań” przy wierszu ma być pomarańczowy ołówek.",
      "Kliknij ołówek: otwiera się okno „Popraw powiązanie” z wypełnionym stanowiskiem i datami tego wiersza, a nagłówek mówi, którego wiersza dotyczy.",
      "Sprawdź, że wpisanie daty w innym formacie niż RRRR-MM-DD blokuje zapis i pokazuje podpowiedź o formacie.",
      "Zapisz zmianę stanowiska. Jako zwykły użytkownik zobaczysz „czeka na zatwierdzenie” i wiersz na stronie się nie zmieni; jako admin zmiana wchodzi od razu.",
      "Jako admin otwórz /admin/rewizje/kolejka - propozycja zwykłego użytkownika ma tam czekać i dać się zatwierdzić; po zatwierdzeniu wiersz na stronie osoby pokazuje nowe stanowisko.",
      "Ta sama propozycja ma być widoczna na /admin/rewizje-krawedzi, z wypisaną różnicą pola.",
      "To samo powtórz w kolejce /eksploruj/nowe, w panelu bocznym /eksploruj/tabela i na stronie spółki - ołówek ma być w każdym z tych miejsc.",
      "Sprawdź, że ołówka nie widać, kiedy nie jesteś zalogowany.",
    ],
    area: "contributor",
  },
  {
    id: "kolejka-mowi-co-oznacza-glos",
    title: "Kolejka mówi wprost, co znaczy głos i co pisać w notatce",
    description:
      "Osoba testująca przeszła przez /eksploruj/nowe i nie wiedziała, co " +
      "właściwie znaczy, że ktoś jest „interesujący” - skala od -5 do +5 " +
      "czytała się jak ocena wpisu, a nie jak zdanie o człowieku. Nie było " +
      "też wiadomo, jakie informacje wklejać w notatki. Nad kolejką stoi " +
      "teraz zdanie o tym, na czym polega zadanie, głos jest opisany wprost " +
      "(„w górę: moim zdaniem koryciarz”) w krokach, w dymku i w nagłówku " +
      "kolumny, a nad notatkami są trzy przykłady, jak taka notatka wygląda.",
    steps: [
      "Wejdź na /eksploruj/nowe. Nad paskiem postępu ma stać akapit mówiący, co robisz i co znaczy głos w górę i w dół.",
      "Rozwiń „Jak to działa?”: krok „Głos” ma opisywać znaczenie głosu, a pod krokami ma być wypisana cała skala od -5 do +5.",
      "Najedź na liczbę w kontrolce głosu - dymek ma mówić, co głos oznacza, zanim powie, jak daleko sięga skala.",
      "Zjedź do sekcji „Notatki” i sprawdź, że nad polami są trzy przykłady (źródło, do poprawy, brakuje danych).",
      "Kliknij „Dodaj źródło” - w polu tekstowym ma być widoczny przykładowy wpis jako podpowiedź.",
      "Na /eksploruj/tabela najedź na nagłówek „Twój głos” - ma mówić to samo, co kolejka.",
    ],
    link: "/eksploruj/nowe",
    area: "contributor",
  },
  {
    id: "szpitale-prowadza-do-kolejki",
    title: "Strona szpitali prowadzi do kolejki, w której można pomóc",
    description:
      "Zestawienie rad nadzorczych szpitali mówi w podpisie wykresu, jak mała " +
      "część miejsc jest sprawdzona, i na tym się kończyło - czytelnik, który " +
      "chciał pomóc, nie miał gdzie kliknąć, a jedyną osobę, która się " +
      "zgłosiła, trzeba było ręcznie wysłać pod adres kolejki. Pod wykresem " +
      "jest teraz karta z liczbą osób czekających na sprawdzenie i przyciskiem " +
      "do kolejki zawężonej do szpitali. Karta mówi też wprost, że kolejka " +
      "jest zarazem samouczkiem.",
    steps: [
      "Wejdź na /eksploruj/szpitale i zjedź pod wykres i ramkę o radach społecznych.",
      "Karta „Pomóż uzupełnić te liczby” ma podawać liczbę osób czekających na sprawdzenie.",
      "Kliknij „Sprawdzaj osoby ze szpitali” - trafiasz na /eksploruj/nowe z ustawionym typem podmiotu „Szpitale”.",
      "Wyloguj się i kliknij ten sam przycisk - powinno przenieść na logowanie i po zalogowaniu wrócić do kolejki.",
      "Sprawdź drugi przycisk: „Cała lista w tabeli” otwiera /eksploruj/tabela zawężoną do szpitali.",
    ],
    link: "/eksploruj/szpitale",
    area: "public",
  },
  {
    id: "scalony-duplikat-znika-z-list",
    title: "Scalony duplikat znika z tabeli i z podpowiedzi",
    description:
      "Scalona strona zostaje w bazie, żeby jej stary adres nadal " +
      "przekierowywał na tę, która została - ale znikała tylko dla " +
      "niezalogowanych. Zalogowany widział ją dalej w tabeli, bo „robocze” " +
      "znaczy „nieopublikowane”, a scalony duplikat jest właśnie " +
      "nieopublikowany. Trzymał się przy tym filtrów po pracodawcy, regionie " +
      "i „obecnie zatrudniony”, bo licznik posad liczył też powiązania " +
      "usunięte - a scalenie zostawia po sobie właśnie takie, kiedy to samo " +
      "zatrudnienie jest już na stronie, która została. Przeliczenie " +
      "statystyk tego nie naprawiało, bo liczyło je tak samo. Teraz scalone " +
      "strony nie wchodzą na listy, usunięte powiązanie nie liczy się do " +
      "niczego, a upload nie dopisze nowych faktów do scalonej strony - " +
      "trafiają na tę, która została.",
    steps: [
      "Przelicz statystyki (POST /api/stats/computeNodes) - liczniki policzone starą regułą zostają w bazie do następnego przeliczenia.",
      "Zaloguj się i otwórz /eksploruj/tabela z widocznością „robocze”. Żadna ze scalonych stron nie ma być wierszem - sprawdź po nazwisku kogoś, kogo scalałeś.",
      "Wejdź na stary adres scalonego duplikatu - ma nadal przekierowywać na stronę, która została.",
      "W formularzu powiązania zacznij wpisywać nazwisko scalonego duplikatu - do wyboru ma być tylko strona, która została.",
      "Weź osobę, której admin usunął posadę, i po przeliczeniu sprawdź jej wiersz w tabeli: nie ma jej już pokazywać jako obecnie zatrudnionej u tego pracodawcy ani wpadać w filtr po tym pracodawcy.",
    ],
    link: "/eksploruj/tabela",
    area: "contributor",
  },
  {
    id: "statystyki-bez-migracji",
    title: "Statystyki nie liczą migracji jako czyjejś pracy",
    description:
      "Skrypty migracyjne podpisują swoje zapisy własną nazwą, żeby dało się " +
      "sprawdzić, który przebieg co zmienił. Na wykresie aktywności wyglądało " +
      "to jak dzień pracy jednego człowieka: scalanie duplikatów osób zapisało " +
      "31 sierpnia 1081 propozycji zmian w kilka minut i przykryło sobą " +
      "wszystko, co zrobili ludzie. Teraz zapisy skryptów nie liczą się wcale " +
      "- tak samo jak od dawna nie liczą się oceny wystawione przez modele. " +
      "Same zmiany zostają w bazie i w historii strony, znikają tylko z " +
      "rankingu i z wykresu.",
    steps: [
      "Otwórz /eksploruj/statystyki z zakresem 30 dni. W „Kto tworzy koryta.pl” nikt nie powinien mieć kilkuset zmian z jednego dnia.",
      "Popatrz na wykres dzienny: 31 sierpnia ma być zwykłym dniem, a nie słupkiem kilkadziesiąt razy wyższym od pozostałych.",
      "Sprawdź kafelek „Propozycja zmiany”: liczba ma być porównywalna z tym, co widać przy zakresie 7 dni, a nie o rząd wielkości większa.",
      "Sprawdź, że Twój własny wiersz i Twoja pozycja w rankingu się nie zmieniły.",
      "Wejdź na stronę scaloną (taką z przekierowaniem do drugiej osoby) i sprawdź, że historia zmian nadal pokazuje, co zrobiła migracja.",
    ],
    link: "/eksploruj/statystyki",
    area: "public",
  },
  {
    id: "osoba-rozpoznawana-po-rejestrze",
    title: "Upload rozpoznaje osobę po wpisie w rejestrze, nie po imieniu",
    description:
      "Pipeline nie ma jednego, stałego zapisu czyjegoś imienia - raz przysyła " +
      "„Andrzej Golimont”, raz „Andrzej Marcin Golimont”, bo wybiera je z listy, " +
      "której kolejność nie jest ustalona. Upload porównywał dokładnie ten " +
      "napis, więc druga pisownia zakładała drugą stronę: tak powstało 170 par " +
      "stron opisujących jedną osobę. W drugą stronę było gorzej - dwóch " +
      "różnych ludzi o tym samym imieniu i nazwisku trafiało na jedną stronę, a " +
      "drugi z nich nadpisywał pierwszemu odnośnik do rejestru. Teraz upload " +
      "szuka najpierw po wpisie w rejestr.io, który jest jeden na człowieka. Po " +
      "imieniu dopasowuje się tylko do strony, która żadnego wpisu jeszcze nie " +
      "ma - i wtedy jej ten wpis dopisuje. Strona z innym wpisem w rejestrze to " +
      "nie jest ta sama osoba, choćby nazywała się tak samo. " +
      "Dodatkowo pipeline podaje teraz wprost id strony, na której dana osoba " +
      "już jest - bo 868 osób nie ma żadnego wpisu w rejestrze i dla nich " +
      "samo imię to za mało. Id wysyłane jest tylko wtedy, gdy pasowała " +
      "dokładnie jedna strona; przy dwóch pasujących pipeline nie zgaduje.",
    steps: [
      "Poproś o upload osoby, która jest już na stronie, ale w pipeline ma inną pisownię imienia (np. z drugim imieniem). Nie powinna powstać druga strona - ma się zaktualizować istniejąca.",
      "Sprawdź /admin/rewizje/kolejka: nie powinno przybyć nowej osoby o niemal identycznym imieniu.",
      "Otwórz osobę bez wypełnionego rejestr.io i poproś o jej upload - odnośnik do rejestru ma się pojawić na istniejącej stronie, bez zakładania nowej.",
      "Sprawdź przypadek odwrotny: dwie różne osoby o tym samym imieniu i nazwisku, o różnych wpisach w rejestrze, mają zostać dwiema stronami.",
      "Weź osobę bez wpisu w rejestrze, której strona nazywa się inaczej niż to, co przysyła pipeline (np. wielkimi literami albo z drugim imieniem) - i tak ma trafić na istniejącą stronę, bez zakładania nowej.",
    ],
    link: "/admin/rewizje/kolejka",
    area: "admin",
  },
  {
    id: "scalanie-duplikatow-osob",
    title: "Duplikat osoby można scalić z właściwą stroną",
    description:
      "Jedna osoba na dwóch stronach to dwie połowy tego, co o niej wiadomo, i " +
      "żadnej z nich nie da się po prostu usunąć. Admin wskazuje więc, która " +
      "strona jest duplikatem, a której powiązania mają zostać - i wszystkie " +
      "powiązania duplikatu przenoszą się na stronę, która zostaje. Powtórzone " +
      "zatrudnienia znikają, bo powiedziane dwa razy nie mówią nic więcej; " +
      "powtórzone kandydatury zostają i są zgłaszane do przejrzenia, bo dwa " +
      "identycznie zapisane starty w wyborach potrafią być dwoma prawdziwymi. " +
      "Duplikat nie znika z bazy: jego adres nadal działa i przekierowuje na " +
      "stronę, która została, więc stare linki się nie psują. Przed scaleniem " +
      "okno pokazuje, co dokładnie się stanie.",
    steps: [
      "Jako admin wejdź na stronę osoby, która ma swój duplikat, i otwórz „Ta strona to duplikat”.",
      "Wskaż drugą stronę i wpisz powód. Okno ma najpierw pokazać podsumowanie: ile powiązań się przeniesie, ile zniknie jako powtórzenie, ile zostanie do przejrzenia.",
      "Potwierdź. Powinno przerzucić cię na stronę, która została, i mieć na niej powiązania z obu.",
      "Wejdź na stary adres duplikatu - ma przekierować na stronę, która została, a nie pokazać 404.",
      "Sprawdź /admin/audyt (log admina): ma być wpis „Scalenie duplikatu” z oboma id.",
    ],
    area: "admin",
  },
  {
    id: "strona-ktora-jest-dwiema-osobami",
    title: "Stronę, która okazała się dwiema osobami, można rozdzielić",
    description:
      "Odwrotny problem do duplikatu i trudniejszy: przy dwóch osobach o tym " +
      "samym imieniu, nazwisku i roczniku pipeline traktował je jak jedną, a " +
      "powiązania nie zapisują, z którego wpisu w rejestrze pochodzą - więc " +
      "żadne zapytanie nie powie, czyja jest która posada. Może to powiedzieć " +
      "tylko człowiek, dlatego rozdzielenie polega na zaznaczeniu powiązań " +
      "należących do tej drugiej osoby. Można je przenieść na stronę utworzoną " +
      "wcześniej ręcznie albo od razu założyć nową. Ponieważ zauważenie " +
      "problemu i rozplątanie go to zwykle dwa różne dni, stronę można też " +
      "najpierw tylko oznaczyć - wtedy admin widzi na niej pasek, że to dwie " +
      "osoby, razem z powodem i tym, kto to zgłosił. Powiązania niezaznaczone " +
      "zostają tam, gdzie były.",
    steps: [
      "Jako admin otwórz osobę, co do której wiadomo, że łączy dwie (np. częste imię i nazwisko z posadami w dwóch odległych miejscach), i wybierz „Ta strona to dwie osoby”.",
      "Użyj „Zaznacz do rozdzielenia” z powodem. Odśwież stronę - ma być widoczny pasek z powodem i autorem zgłoszenia.",
      "Wróć do okna, wybierz „Rozdziel teraz”, zaznacz powiązania drugiej osoby i wpisz jej imię.",
      "Sprawdź podsumowanie przed potwierdzeniem, potwierdź, a potem otwórz nową stronę - ma mieć dokładnie zaznaczone powiązania i być szkicem do publikacji.",
      "Wróć na pierwotną stronę: pasek „to dwie osoby” ma zniknąć, a niezaznaczone powiązania zostać.",
    ],
    area: "admin",
  },
  {
    id: "kandydatura-bez-regionu-nie-blokuje-osoby",
    title: "Jedna kandydatura bez regionu nie przepada już razem z całą osobą",
    description:
      "Kandydatura wisi przy regionie, w którym się startowało, a PKW nie " +
      "zawsze podaje który to był - dla wyborów z lat 90. nie opublikowała " +
      "mapowania okręgów w ogóle, a region z nowszej kandydatury może po " +
      "prostu nie mieć jeszcze swojej strony. Do tej pory taka jedna " +
      "kandydatura wywracała cały upload osoby: nie zapisywały się ani jej " +
      "zatrudnienia, ani dane na jej stronie, ani pozostałe kandydatury z " +
      "tej samej paczki. Najbardziej bolało to przy uploadach, które o " +
      "wyborach w ogóle nie były - na przykład zbierających rady nadzorcze " +
      "szpitali. Teraz taka kandydatura jest pomijana i wypisywana w " +
      "odpowiedzi, a reszta osoby zapisuje się normalnie.",
    steps: [
      "Wejdź na stronę osoby, która startowała w wyborach z lat 90. (np. przez /eksploruj i filtr partii): ma mieć swoje zatrudnienia i powiązania, nawet jeśli tamtej kandydatury nie widać.",
      "Po ponownym uploadzie osób sprawdź w logach uploadera podsumowanie „candidacies were not placed” - „expected” to wybory, dla których PKW nigdy nie podała okręgu, a „no-region” to region, który nie ma jeszcze węzła.",
      "Sprawdź, że kandydatury, które da się umiejscowić, nadal się zapisują: otwórz osobę ze startem w 2024 i zobacz powiązanie z jej powiatem.",
    ],
    area: "admin",
  },
  {
    id: "ingest-bez-pustych-rewizji",
    title: "Upload z pipeline'ów nie dopisuje rewizji, które nic nie zmieniają",
    description:
      "Pipeline'y wysyłają na stronę wszystkie firmy, które już na niej są, " +
      "i wszystkie osoby z regionu - raz za razem, bo nie wiedzą z góry, " +
      "o której z nich dowiedziały się czegoś nowego. Do tej pory każdy taki " +
      "upload dopisywał firmie rewizję, nawet jeśli była słowo w słowo taka " +
      "sama jak ta, którą firma już miała: historia zmian zapełniała się " +
      "powtórzeniami samej siebie, a strona przy okazji przepisywała się cała " +
      "od nowa. Teraz upload najpierw porównuje to, co ma zapisać, z tym, co " +
      "na stronie stoi, i jeśli nic by się nie zmieniło - nie pisze nic. " +
      "Zmiana, która coś wnosi, zapisuje się dokładnie tak jak wcześniej, " +
      "a firma, której brakuje licznika albo zatwierdzonej rewizji, dostaje " +
      "zapis mimo wszystko, bo tu zapis jest naprawą.",
    steps: [
      "Wejdź na /admin/rewizje/kolejka i zapamiętaj, ile rewizji czeka.",
      "Poproś o ponowny upload CompaniesPayloads (albo poczekaj na kolejny) i odśwież kolejkę - dla firm, o których nic nowego nie wiadomo, nie powinno przybyć nic.",
      "Otwórz dowolną firmę, która była w uploadzie, np. przez /instytucja/<slug>-<id>, i zjedź do historii rewizji: kolejne uploady nie mają dokładać wpisów z tą samą treścią.",
      "Sprawdź drugą stronę: zmień coś w danych firmy w pipeline (np. kategorię) i wyślij ponownie - ta jedna zmiana ma się zapisać normalnie.",
    ],
    link: "/admin/rewizje/kolejka",
    area: "admin",
  },
  {
    id: "wyksztalcenie-osoby",
    title: "Wykształcenie w danych osoby",
    description:
      "Karta osoby ma nowe pole „Wykształcenie”, do wpisania w oknie " +
      "propozycji zmiany i pokazywane w szczegółach obok daty urodzenia. To " +
      "zwykły tekst, a nie lista poziomów, bo użyteczna odpowiedź bywa " +
      "stopniem („magister inżynierii środowiska”), a bywa formacją, której " +
      "żadna skala stopni nie obejmuje („duchowny prawosławny”). Pole jest " +
      "puste wszędzie, dopóki ktoś go nie wypełni - żaden import go nie " +
      "uzupełnia.",
    steps: [
      "Wejdź na stronę osoby i sprawdź, że w szczegółach nie ma „Wykształcenie”, dopóki nikt go nie podał.",
      "Kliknij ołówek („Zaproponuj zmianę”) i sprawdź, że pod datą urodzenia jest pole „Wykształcenie” z podpowiedzią przykładów.",
      "Wpisz np. „magister inżynierii środowiska” i wyślij propozycję.",
      "Sprawdź w kolejce rewizji, że zmiana jest opisana jako „wykształcenie”, a nie angielską nazwą pola.",
      "Zatwierdź ją i sprawdź, że na stronie osoby pojawiło się „Wykształcenie” z tą treścią.",
      "Otwórz okno propozycji zmiany jeszcze raz - pole ma być wypełnione tym, co już zapisano.",
    ],
    area: "contributor",
  },
  {
    id: "szpitale-na-telefonie",
    title:
      "Szpitale na telefonie: wykres od razu, bez wstępu i bez kolumn dla redakcji",
    description:
      "Strona nie mieściła się na telefonie - trzeba było ją oddalić, żeby " +
      "cokolwiek przeczytać. Wiersz wykresu miał pięć kolumn i przy " +
      "najwęższym ustawieniu i tak potrzebował 446 px, a w karcie na " +
      "ekranie 375 px jest ich około 310. Poniżej progu „sm” zostają trzy " +
      "kolumny: nazwa, słupek i liczba znalezionych miejsc. Znikają dwie " +
      "redakcyjne - „do sprawdzenia” i „kolejka pracy” - bo wybierania " +
      "sobie następnej partii osób do sprawdzenia nikt nie robi na " +
      "telefonie. Z tego samego powodu znika na telefonie przełącznik " +
      "wykres/tabela: dwie ikony obok tytułu łamały go na trzy linijki, " +
      "czyli kosztowały ekran wysokości. Znika wreszcie szary ogon słupka - " +
      "zaległość z rejestru - bo to ta sama redakcyjna połowa wykresu co " +
      "kolumna i przycisk, a na telefonie zajmowała większość tuszu wiersza. " +
      "Na telefonie nie ma więc dojścia do tabeli ani do żadnej liczby " +
      "zaległości - wszystko to jest dla tej samej osoby przy biurku. " +
      "Skoro ogona nie ma, słupki są na telefonie mierzone do najdłuższego " +
      "wiersza ZNALEZIONEGO, a nie do tego, co wiadomo z KRS: inaczej każdy " +
      "słupek siedziałby w torze, którego większość jest pusta i nic nie " +
      "mówi, dlaczego. Skala dalej jest wspólna dla wszystkich wierszy i " +
      "żaden nie jest skalowany osobno, więc wiersze wciąż da się " +
      "porównywać - podpis nad wykresem mówi, do czego. " +
      "Do tego wykres wychodzi na samą górę strony: pięć kafelków, pasek " +
      "organów nadzoru i notka o radach społecznych to kontekst do jego " +
      "czytania, a nie wejście, a na telefonie były trzema ekranami " +
      "wstępu przed pierwszym słupkiem. Teraz stoją pod wykresem, w tej " +
      "samej kolejności co wcześniej. Nad wykresem nie ma już akapitu " +
      "wstępu ani nagłówka „Podział na partie” - obydwa powtarzały to, co " +
      "mówi tytuł karty i notka pod nią, a nagłówek przestał być prawdziwy, " +
      "gdy wykres dostał podział na województwa i szpitale. Zniknął też " +
      "przycisk „Statystyki bazy”: prowadził na stronę redakcyjną, a nie " +
      "tam, gdzie idzie czytelnik tej. Sama strona przestała wreszcie " +
      "dokładać 16 px marginesu do tego, który ma już kontener.",
    steps: [
      "Otwórz /eksploruj/szpitale na telefonie (albo w oknie 375 px szerokości).",
      "Strona nie ma się przewijać na boki i nie ma wymagać oddalenia - żaden element nie wystaje poza ekran.",
      "Pod nagłówkiem „Rady nadzorcze szpitali publicznych” nie ma akapitu wstępu ani przycisku „Statystyki bazy” - od razu jest przełącznik rady nadzorcze / rady społeczne i wykres. Kafelki „W skrócie” są dopiero pod nim.",
      "Nie ma nagłówka „Podział na partie”. Kartę tytułuje sam wykres, zgodnie z wybranym podziałem.",
      "Wiersz wykresu ma nazwę, słupek i jedną liczbę. Nie ma kolumny „do sprawdzenia” ani przycisku „Zobacz osoby” / „Zaloguj się”.",
      "Słupek jest w całości kolorowy - nie ma za nim szarego ogona, a w legendzie nie ma pozycji „osoby z rejestru, jeszcze niesprawdzone”.",
      "Najdłuższy słupek sięga końca toru. Podpis nad wykresem ma podawać skalę „do N sprawdzonych miejsc” i mówić, że zaległości na wąskim ekranie nie rysujemy.",
      "W prawym górnym rogu karty nie ma pary ikon wykres/tabela, a tytuł karty nie łamie się przez nie na trzy linijki.",
      "Rozszerz okno powyżej 600 px: mają wrócić obie kolumny, przycisk kolejki, szary ogon, jego pozycja w legendzie i przełącznik wykres/tabela. Skala nad wykresem ma wrócić do „miejsc znanych z KRS”, a słupki - skrócić. Po przełączeniu na tabelę kolumna „Do sprawdzenia” ma tam być, a tabela ma się przewijać w poziomie w swojej ramce, nie razem ze stroną.",
      "Notka „Rada społeczna to nie rada nadzorcza” stoi pod wykresem i mówi o przełączniku „nad wykresem” - sprawdź, że wskazuje na ten, który faktycznie jest wyżej.",
      "Wejdź na /eksploruj/statystyki na telefonie: tam przełącznik wykres/tabela ma zostać - zniknął tylko na wykresie szpitali.",
    ],
    link: "/eksploruj/szpitale",
    area: "public",
  },
  {
    id: "omnisearch-opuszcza-podglad-rewizji",
    title: "Wyszukiwarka wychodzi z podglądu rewizji",
    description:
      "Profil otwarty z kolejki rewizji albo z „Moich propozycji” ma w adresie " +
      "parametr rewizji i pokazuje proponowane zmiany nałożone na dane osoby. " +
      "Wyszukanie kogoś innego przenosiło ten parametr na nowy adres, więc na " +
      "profilu kolejnej osoby dalej widać było poprzednią rewizję - wyglądało " +
      "to tak, jakby wyszukiwarka w ogóle nie przeszła dalej. Filtry z adresu " +
      "zostają teraz tylko wtedy, gdy wybór z listy nie zmienia strony, na " +
      "przykład przy wyborze partii w tabeli.",
    steps: [
      "Otwórz profil dowolnej osoby w podglądzie rewizji - z panelu rewizji albo z „Moich propozycji” w swoim profilu. U góry strony jest wtedy niebieska informacja o podglądzie propozycji.",
      "W wyszukiwarce na górze wpisz nazwisko innej osoby i wybierz ją z listy.",
      "Sprawdź, że otworzył się profil wybranej osoby, bez paska podglądu rewizji, i że w adresie nie ma już parametru revisionId.",
      "Wejdź na /eksploruj/tabela, ustaw dowolny filtr, a potem wybierz partię z wyszukiwarki - poprzedni filtr ma zostać.",
    ],
    link: "/profil",
    area: "contributor",
  },
  {
    id: "szpitale-jeden-wykres-trzy-podzialy",
    title:
      "Szpitale: jeden wykres zamiast trzech, przełączany na partie, województwa albo szpitale",
    description:
      "Strona miała trzy wykresy pod sobą - miejsca według partii, te same " +
      "miejsca według województwa i tabelę tych samych miejsc według " +
      "szpitala - każdy w swojej skali, i nic nie mówiło, że to trzy " +
      "odczyty jednego zbioru. Teraz jest jeden wykres i jedna kontrolka: " +
      "„Podziel według” partii, województwa albo szpitala. Przy podziale na " +
      "województwo i szpital wiersz pokazuje obie liczby naraz: kolorowa " +
      "głowa słupka to miejsca sprawdzone i opublikowane w podziale na " +
      "partie, a cienki szary ogon to zakres, który został do sprawdzenia - " +
      "sama liczba osób z rejestru. Skala jest wspólna dla wszystkich " +
      "wierszy i nikt jej nie poprawia, więc kolor zajmuje tyle miejsca, ile " +
      "naprawdę sprawdziliśmy; czytelność bierze się z wysokości, bo główka " +
      "jest pełnej wysokości, a ogon niski. Podział na partie nie ma " +
      "szarego ogona i tak ma być: nie wiemy, do jakiej partii należą " +
      "niesprawdzone osoby, i nie zgadujemy. " +
      "Przycisk do kolejki pracy przestał być wyszarzony - wyszarzony " +
      "przycisk w wariancie „tonal” nie ma poprawki kontrastu, którą serwis " +
      "stosuje do pozostałych, więc był nieczytelny, i nie mówił, co zrobić. " +
      "Teraz dla niezalogowanych jest to zwykły, czytelny odnośnik " +
      "„Zaloguj się”, który po zalogowaniu wraca na tę samą stronę. " +
      "SLD i Nowa Lewica to ta sama partia po zmianie nazwy i serwis malował " +
      "je tym samym czerwonym, więc były dwoma słupkami, których nie dało się " +
      "ani rozróżnić, ani dodać. Liczymy je teraz razem, jako „Nowa Lewica / " +
      "SLD” — a osoba, która ma na profilu obie nazwy, liczy się raz.",
    steps: [
      "Wejdź na /eksploruj/szpitale i zjedź do „Podział na partie”. Ma być JEDEN wykres, nie trzy.",
      "Nad wykresem stoi jedna kontrolka „Podziel według” z trzema przyciskami: Partii, Województwa, Szpitala. Nie ma osobnych przycisków sortowania.",
      "Zostaw „Partii”: każdy wiersz to jedna partia, słupek jest w całości kolorowy i nie ma szarego ogona. Pod wykresem ma być zdanie tłumaczące, dlaczego go nie ma.",
      "Przełącz na „Województwa”: szesnaście wierszy, każdy z kolorową główką (partie) i cienkim szarym ogonem (reszta do sprawdzenia).",
      "Przełącz na „Szpitala”: to samo, ale wiersze to szpitale. Ma się pokazać pierwsze 25 i przycisk „Pokaż pozostałe N” - liczba musi się zgadzać z resztą listy.",
      "Wiersze są zawsze uporządkowane od największej liczby ZNALEZIONYCH miejsc, nie od największej liczby miejsc w ogóle.",
      "Przy podziale na szpitale kolumna z nazwą jest szersza niż w pozostałych podziałach — nazwy szpitali są długie, a słupki krótkie, więc miejsce idzie tam, gdzie jest potrzebne. Żadna nazwa nie ma być ucięta wielokropkiem.",
      "W legendzie ma być jedna pozycja „Nowa Lewica / SLD”, a nie dwie osobne w tym samym czerwonym.",
      "Najedź na szary ogon: dymek podaje samą liczbę osób z rejestru. Nie ma w nim partii ani nazwiska.",
      "W prawym górnym rogu karty jest przełącznik wykres/tabela - ma dalej działać i pokazywać te same liczby w kolumnach.",
      "Wyloguj się: przycisk przy wierszu ma mówić „Zaloguj się”, ma być czytelny (ciemnoniebieski albo ciemnobursztynowy napis, nie blady) i ma być klikalny.",
      "Kliknij go: ma zabrać na /login, a po zalogowaniu wrócić na /eksploruj/szpitale, a nie na stronę główną.",
      "Zaloguj się i kliknij „Zobacz osoby” przy dowolnym województwie: otwiera tabelę zawężoną do tego regionu, tylko nieopublikowane, od najnowszych wpisów.",
      "Zmruż oczy albo włącz skalę szarości: żaden napis na przycisku nie może zniknąć z tła.",
    ],
    link: "/eksploruj/szpitale",
    area: "public",
  },
  {
    id: "ranking-wspolautorow-na-gorze",
    title:
      "Statystyki zaczynają się od tego, kto je tworzy — z zamazanymi nazwami i przełącznikiem w profilu",
    description:
      "Ranking „Najaktywniejsi” był na samym dole strony i widzieli go " +
      "wyłącznie administratorzy; wszyscy inni dostawali jedno zdanie o tym, " +
      "ile osób coś robiło. Teraz jest na górze i widzą go wszyscy, ale " +
      "nazwy są zamazane (A•••••) — dopóki ich właściciel nie włączy " +
      "widoczności w /profil. Swoje własne miejsce widzisz zawsze, także " +
      "wtedy, gdy wypadasz poza pokazaną dwudziestkę piątkę. Serwer nie " +
      "wysyła nikomu poza administratorem uid, adresu ani awatara osoby, " +
      "która się nie zgodziła.",
    steps: [
      "Otwórz /eksploruj/statystyki bez logowania: ranking jest pierwszą sekcją, nazwy są zamazane, a pod tabelą jest zaproszenie do zalogowania.",
      "Zaloguj się jako zwykły użytkownik i wróć na tę stronę: Twój wiersz jest podświetlony i podpisany „· Ty”, a zaproszenie zmienia się w „Pokaż moją nazwę”.",
      "Wejdź w /profil, w karcie „Widoczność w statystykach” zobacz podgląd zamazanej nazwy i włącz przełącznik.",
      "Wróć na /eksploruj/statystyki — po odświeżeniu (odpowiedź jest buforowana do 5 minut) Twoja nazwa jest widoczna, a zaproszenie mówi, że można ją schować z powrotem.",
      "Zaloguj się jako administrator: nazwy, adresy i odnośniki do kolejki rewizji są jak dotąd.",
    ],
    link: "/eksploruj/statystyki",
    area: "public",
  },
  {
    id: "aktywnosc-bez-hurtu-ingestu",
    title:
      "Aktywność liczy decyzje, a nie zapisy: koniec z ingestem i publikowaniem krawędzi na szczycie rankingu",
    description:
      "Wykres i ranking liczyły każdy zapis osobno, więc dominowały je dwie " +
      "rzeczy, które nie są niczyją pracą redakcyjną. Węzły artykułów: każda " +
      "zescrapowana albo przechwycona strona zakładała węzeł i liczyła się " +
      "jako „propozycja zmiany” (48 z 51 propozycji najaktywniejszej osoby w " +
      "ostatnich 30 dniach). Oraz publikowanie: opublikowanie osoby z " +
      "kilkunastoma powiązaniami zostawiało w dzienniku ~25 wpisów i tyleż " +
      "kresek na wykresie. Teraz artykuły zakładane przez ingest nie liczą się " +
      "wcale (ale artykuł poprawiony ręcznie — owszem), a publikacja to jedna " +
      "nowa kategoria „Opublikowane osoby” — jedna na stronę, nie jedna na " +
      "powiązanie. Przy okazji wróciły notatki: od 2 sierpnia zapisują datę " +
      "jako znacznik czasu, a nie tekst, i licznik „Źródło lub zgłoszenie” ich " +
      "nie widział — w 30-dniowym oknie pokazywał 18 źródeł zamiast 272.",
    steps: [
      "Otwórz /eksploruj/statystyki i sprawdź, że w kaflach aktywności jest kategoria „Opublikowane osoby” (fioletowa), obok „Decyzji administratora”.",
      "Najedź na nią: opis mówi, że powiązania opublikowane razem ze stroną liczą się raz.",
      "Jako administrator opublikuj osobę z kilkoma powiązaniami, odczekaj do 5 minut (bufor) i sprawdź, że w rankingu przybyła 1 publikacja, a nie tyle, ile było powiązań.",
      "Dodaj artykuł przez /zrodla albo wtyczkę i sprawdź, że licznik „Propozycja zmiany” się nie zmienił.",
      "Dodaj źródło do notatki i sprawdź, że licznik „Źródło lub zgłoszenie” urósł — wcześniej stał w miejscu.",
    ],
    link: "/eksploruj/statystyki",
    area: "public",
  },
  {
    id: "tabela-kontrast-i-kolory",
    title:
      "Tabela eksploracji: czytelne kolory zamiast bladej zieleni, i kolor tylko tam, gdzie coś znaczy",
    description:
      "Zieleń i róż serwisu to kolory tła, a były używane jako kolor pisma: " +
      "nazwisko w tabeli, żeton filtru i przycisk „Pomóż sprawdzać” miały " +
      "kontrast 1,85:1 przy wymaganych 4,5:1, plakietka „szkic” 2,37:1, a " +
      "żeton Konfederacji czarny napis na granacie, czyli 1,29:1. Serwis ma " +
      "teraz drugą połowę palety: ciemne odcienie do pisania i blade do tła, " +
      "każdy zmierzony, więc każde zestawienie jest czytelne bez zgadywania. " +
      "Przy okazji strona wzięła trochę wyglądu strony podmiotu: zielone tło " +
      "pod nagłówkami kolumn, bladozieloną pigułkę z ikoną kalendarza na " +
      "dacie ostatniego zatrudnienia („od marca 2021” zamiast surowego „od " +
      "2019-03-01”) i nagłówki grup z licznikiem w panelu filtrów. Zieleni " +
      "jest przy tym tyle, ile coś mówi: zniknął pasek przy lewej krawędzi " +
      "paska filtrów i pasek przy lewej krawędzi każdego wiersza, bo " +
      "powtórzone w dziesięciu wierszach nie oddzielały niczego od niczego; " +
      "podświetlenie wiersza pod kursorem zostało, bo wskazuje ten jeden " +
      "wiersz. Nazwisko jest ciemnozielone i pogrubione, ale bez " +
      "podkreślenia - to nie jest odnośnik, tylko otwarcie panelu, więc " +
      "podkreślenie pojawia się dopiero pod kursorem. Przycisk otwierający " +
      "wyszukiwarki przestał być różowym kółkiem i jest znowu samą ikoną, " +
      "ciemną zamiast bladoróżowej: wypełnienie robiło z pomocniczej akcji " +
      "najgłośniejszy element wiersza, głośniejszy niż nazwisko obok. Kolor " +
      "niesie teraz znaczenie: zielone żetony mówią, czego tabela dotyczy, " +
      "niebieskie gdzie, szare zawężenia redakcyjne, bursztynowy „Tylko " +
      "szkice” i zielony „Tylko opublikowane” w tym samym kolorze co " +
      "plakietka na wierszach, które zostawiają - a ikonę ma z nich tylko " +
      "żeton kategorii, bo tylko jego napis („Szpitale”) sam nie mówi, czego " +
      "dotyczy.",
    steps: [
      "Wejdź na /eksploruj/tabela: nazwiska mają być ciemnozielone i pogrubione, a nie blade, i bez podkreślenia. Najedź kursorem na nazwisko - podkreślenie ma się pojawić dopiero wtedy.",
      "Ustaw filtr kategorii firm: żeton na pasku ma mieć wypełnione tło, ikonę sektora z lewej, a napis ma być czytelny, a nie w kolorze tła żetonu.",
      "Ustaw jeszcze filtr województwa i „Min. głosy”: te żetony mają być bez ikony, bo ich napisy („Region: ...”, „Min. 5 głosów”) same mówią, czego dotyczą. Ikonę ma tylko żeton kategorii.",
      "Ustaw filtr województwa i filtr kategorii naraz: żeton województwa ma być niebieski, a kategorii zielony, i mają się różnić na pierwszy rzut oka.",
      "Znajdź osobę z partią Konfederacja: napis na granatowym żetonie ma być biały, a nie czarny. PO ma mieć czarny napis na pomarańczowym, nie biały.",
      "Pod firmami: data ma stać w bladozielonej pigułce z ikoną kalendarza i brzmieć „od <miesiąc słownie> <rok>”, na przykład „od marca 2021”. Nigdzie nie może być surowej daty w rodzaju „od 2019-03-01”.",
      "Przesuń kursor po wierszach: wiersz ma się delikatnie podświetlać na zielono. Przy lewej krawędzi wiersza nie może stać zielony pasek - ani przy lewej krawędzi paska filtrów nad tabelą.",
      "Na szerokim ekranie sprawdź przycisk otwierający wyszukiwarki obok nazwiska: ma to być sama ciemna ikona, bez różowego kółka pod spodem, i ma być mniej widoczny niż nazwisko, obok którego stoi.",
      "Przewiń tabelę w dół na komputerze: nagłówki kolumn przyklejają się do góry i mają mieć bladozielone tło, przez które nie prześwitują przejeżdżające pod nimi wiersze.",
      "Zaloguj się i ustaw „Widoczność: Tylko szkice”: żeton filtru ma być bursztynowy, w tym samym kolorze co plakietki „szkic” przy nazwiskach. Po przełączeniu na „Tylko opublikowane” żeton ma być zielony.",
      "Zalogowany sprawdź kolumnę „Twój głos”: po oddaniu głosu na plus liczba i strzałka mają być ciemnozielone, a nie jasne, i tak samo czerwone na minus.",
      "Otwórz „Filtry”: nad każdą grupą ma być mała etykieta („Osoba i podmiot”, „Weryfikacja”, „Więcej filtrów”), a po prawej liczba ustawionych w niej filtrów, na przykład „2 filtry”. Grupa, w której nic nie ustawiono, nie ma liczby.",
      "W „Więcej filtrów” wybierz kilka partii: żetony w polu wyboru mają mieć kolory partii, te same co przy nazwiskach w tabeli. Wybierz partię, dla której serwis nie ma koloru (np. Razem): ma być szara z czytelnym napisem, a nie ciemna.",
      "Kliknij przycisk udostępniania: zdanie opisujące widok ma stać na bladozielonym tle z ikoną filtru, a oba przyciski kopiowania mają mieć ikony.",
      "Ustaw filtr województwa i nie ustawiaj żadnej firmy: pod tabelą pojawia się apel o zrzutkę. Jego tekst ma być czytelny i ciemny, a nie pomarańczowy na pomarańczowym tle.",
      "Wyloguj się i wejdź na /eksploruj/tabela: nad tabelą stoi niebieski baner „Zaloguj się...”. Jego tekst, pogrubiona liczba i ikona mają być ciemnoniebieskie, a nie blade.",
      "Kliknij nazwisko i w panelu sprawdź przycisk „Zaproponuj zmianę”: napis ma być ciemnobursztynowy na jasnym tle, a nie pomarańczowy na pomarańczowym. Po wysłaniu zmiany odnośnik „Podgląd zmiany” w potwierdzeniu ma być podkreślony i w tym samym ciemnym niebieskim co zdanie obok.",
      "Otwórz „Filtry” i wybierz cokolwiek w polu z listą: nazwa pola, która przeskakuje nad wybraną wartość, ma być czytelną szarością, a nie bladoszara.",
      "Zmruż oczy albo ustaw w systemie skalę szarości i przejrzyj całą stronę: nigdzie nie może zostać napisu, który znika z tła. To jest test, który zgłoszenie opisywało.",
    ],
    link: "/eksploruj/tabela",
    area: "public",
  },
  {
    id: "tabela-kolory-partii-i-szkic",
    title:
      "Tabela eksploracji: kolory partii, krótszy podpis pod firmami, „szkic” przy nazwisku",
    description:
      "Cztery poprawki po przeglądzie scalonych kolumn. Żetony partii mają " +
      "kolory partii - rysuje je ten sam komponent co profile, szuflada i " +
      "statystyki, więc ta sama partia nie jest już szara w tabeli, a " +
      "kolorowa wszędzie indziej; partia, dla której serwis nie ma koloru, " +
      "dostaje szarą plakietkę zamiast gołego tekstu. Podpis pod firmami " +
      "stracił etykietę „Ostatnie zatrudnienie:” i datę dzienną: są dwie " +
      "ikony, kalendarz z miesiącem i rokiem („od marca 2021”) oraz teczka ze " +
      "stażem („11 lat pracy”), każda z opisem po najechaniu. Staż jest " +
      "zaokrąglony do pełnych lat, bo wcześniej wychodziło „12.4 lat pracy”: " +
      "z kropką zamiast przecinka i z „lat” tam, gdzie po ułamku powinno stać " +
      "„roku”. Staż krótszy niż rok pisze się jako „poniżej roku”, a nie „0 " +
      "lat pracy”, i to samo zaokrąglenie obowiązuje teraz w kolumnie „Lata " +
      "pracy” na /eksploruj/nowe, gdzie do tej pory wciąż stała liczba z " +
      "kropką. " +
      "Dymek przy przycisku wyszukiwarek pojawia się po 0,2 sekundy " +
      "zamiast po dwóch - ostrzeżenie, że kliknięcie otwiera naraz wiele " +
      "kart, nie miało dotąd szans się pokazać. Kolumna „Widoczność” " +
      "zniknęła: nieopublikowana osoba ma plakietkę „szkic” przy nazwisku, " +
      "przy opublikowanej nie ma nic, bo to ona jest regułą, a sortowanie po " +
      "statusie zostało w menu sortowania na pasku.",
    steps: [
      "Wejdź na /eksploruj/tabela: żetony partii przy nazwiskach mają mieć kolory partii - PiS granatowy z białym napisem, PO pomarańczowy - takie same jak na stronie osoby.",
      "Znajdź osobę z partią, dla której serwis nie ma koloru (np. Razem): ma mieć szarą plakietkę, a nie sam napis na białym tle.",
      "Pod firmami mają być dwa podpisy z ikonami: kalendarz z „od <miesiąc słownie> <rok>” i teczka z „N lat pracy”. W samym wierszu nie może być już napisu „Ostatnie zatrudnienie:”, daty w rodzaju 2021-03-01 ani liczby z kropką („12.4 lat pracy”) - „Ostatnie zatrudnienie” zostaje tylko jako nazwa sortowania w menu.",
      "Najedź kursorem na każdy z tych podpisów - przeglądarka ma pokazać, co dana ikona znaczy: początek ostatniego zatrudnienia i łączny staż.",
      "Najedź na przycisk wyszukiwarek obok nazwiska (ikona otwierania w nowej karcie): dymek „Otwiera wiele kart wyszukiwania jednocześnie...” ma się pokazać od razu, a nie po dwóch sekundach nieruchomego kursora.",
      "Zaloguj się i ustaw „Widoczność: Tylko szkice”: kolumny „Widoczność” nie ma, a przy każdym nazwisku stoi mała plakietka „szkic”. Po przełączeniu na „Tylko opublikowane” nie ma żadnej plakietki - i tak ma być.",
      "Zalogowany otwórz menu sortowania na pasku: ma tam nadal być „Status”. Wybierz je - tabela ma się przeładować i nie może być pusta. Wylogowany tej pozycji nie ma.",
      "Otwórz zalogowany link /eksploruj/tabela?sortBy=visibility&sortDesc=true - lista ma się załadować, mimo że nie ma już nagłówka, w który dałoby się kliknąć.",
      "Zwęź okno do 390px: oba podpisy pod firmami mają się zmieścić bez poziomego przewijania, a długa nazwa partii ma zostać ucięta wielokropkiem, zamiast rozpychać kolumnę z nazwiskiem.",
      "Zaloguj się i otwórz /eksploruj/nowe: w kolumnie „Lata pracy” ma stać sama liczba całkowita („12”), nigdzie nie może być kropki ani części dziesiętnej. Klikaj „Następna osoba” kilka razy - osoba z krótkim stażem ma mieć „poniżej roku”, a osoba bez znanego zatrudnienia pustą komórkę, nie „0”.",
    ],
    link: "/eksploruj/tabela",
    area: "public",
  },
  {
    id: "tabela-pasek-zapytania",
    title: "Tabela eksploracji: jeden pasek zamiast ekranu filtrów",
    description:
      "Na /eksploruj/tabela pierwszy wiersz danych zaczynał się 697 pikseli " +
      "od góry na komputerze i 588 na telefonie - wcześniej były tam trzy " +
      "linijki tytułu, sześć zawsze otwartych list filtrów i karta z " +
      "postępem. Teraz jest jeden pasek: tytuł, przycisk „Filtry” z liczbą " +
      "aktywnych filtrów, żeton dla każdego filtru, który zawęża tabelę, " +
      "liczba osób, sortowanie i przycisk udostępniania. Zalogowany dostaje " +
      "pod nim drugą linijkę z postępem sprawdzania, swoim wkładem i " +
      "skrótami do czterech najczęściej używanych filtrów weryfikacji. " +
      "Kolumny są scalone: „Firmy” niosą datę ostatniego zatrudnienia i " +
      "staż („od marca 2021” i „11 lat pracy”), „Oceny” liczbę notatek, a " +
      "„Lata pracy” i „Notatki” przeniosły się do menu sortowania w " +
      "nagłówkach tych kolumn - obie liczby są więc nadal w wierszu, po " +
      "którym się sortuje. Kolumna „Eksploruj” " +
      "zniknęła - lupa robiła to samo co kliknięcie w nazwisko, a przycisk " +
      "wyszukiwarek stoi teraz obok nazwiska. Baner logowania, " +
      "apel o zrzutkę i lista wybranych firm są pod tabelą.",
    steps: [
      "Wejdź na /eksploruj/tabela wylogowany: nad tabelą ma być tylko jeden pasek z nagłówkiem „Powiązania osób i spółek publicznych”, a pierwsze nazwisko widoczne bez przewijania.",
      "Kliknij „Filtry”, wybierz kategorię i zamknij panel - na pasku ma przybyć żeton z nazwą kategorii, a licznik przy przycisku ma pokazać „Filtry (1)”.",
      "Kliknij x na tym żetonie: filtr znika z paska i z adresu strony, a liczba osób obok się zmienia.",
      "Ustaw kilka filtrów naraz i sprawdź, że żetony zawijają się do drugiej linijki zamiast chować się poza ekranem; potem kliknij „Wyczyść” - mają zniknąć wszystkie za jednym razem.",
      "Kliknij nagłówek kolumny „Firmy”, a potem otwórz jego menu i wybierz sortowanie po latach pracy - tabela ma się przeładować i nie może być pusta, a pod firmami mają stać dwa podpisy z ikonami: „od marca 2021” i „N lat pracy”, czyli liczba, po której właśnie posortowałeś.",
      "To samo w kolumnie „Oceny”: menu ma dawać sortowanie po sumie ocen i po liczbie notatek, a pod sumą ocen ma być podpis „N notatek”. Wiersz bez notatek ma zostać jednolinijkowy.",
      "Sprawdź przycisk sortowania na pasku: na świeżo otwartej tabeli ma pisać „Sortowanie” bez strzałki, a po wybraniu sortowania skróconą nazwę („Zatrudnienie”, „Oceny”, „Notatki”) i strzałkę kierunku.",
      "Otwórz ręcznie stary link /eksploruj/tabela?sortBy=latestEmploymentStart&sortDesc=true - tabela ma się wypełnić danymi, a nie pokazać „Brak danych”.",
      "Kliknij przycisk udostępniania po prawej stronie paska i sprawdź, że skopiowany adres po wklejeniu w nowej karcie odtwarza ten sam zestaw filtrów.",
      "Przejdź na drugą stronę wyników i otwórz udostępnianie ponownie: ma się pojawić pole „Dołącz stronę i liczbę wierszy”. Odznaczone - link prowadzi na pierwszą stronę; zaznaczone - adres dostaje page=2. Na pierwszej stronie i przy domyślnej liczbie wierszy tego pola nie ma, bo nie miałoby czego dodać.",
      "Zaloguj się: pod paskiem ma się pojawić druga linijka z paskiem postępu i zdaniem „sprawdzono X z Y osób”, „Twój wkład” w tej samej linijce i czterema skrótami: „+ Widoczność”, „+ Bez ocenionych”, „+ Od kiedy”, „+ Min. głosy”.",
      "Kliknij „+ Bez ocenionych”: lista, która się otworzy, ma mieć pozycję o dokładnie tej samej nazwie („Bez ocenionych”), a po jej wybraniu na wierszu ma zostać żeton „bez ocenionych”. Tak samo „+ Widoczność” i jej „Tylko szkice”.",
      "Kliknij „+ Min. głosy”, ustaw 5 - ma powstać żeton „min. 5 głosów”; kliknij w jego środek, żeby zmienić wartość na 10 bez czyszczenia filtru.",
      "Zwęź okno do szerokości telefonu (390px): mają zostać dwie kolumny - „Osoba” i „Firmy” - liczba osób ma nadal być widoczna na pasku, suma ocen ma się pokazać jako podpis pod nazwiskiem, i nie może być poziomego przewijania.",
      "Nadal na telefonie: przycisk sortowania ma mieć widoczną nazwę - to jedyne miejsce, z którego można tam sortować, bo nagłówki „Oceny” i „Wybory” są schowane - a plakietki wyborów mają wrócić do komórki „Firmy”, gdzie na komputerze jest ich osobna kolumna.",
      "Przewiń na sam dół strony: baner logowania (dla wylogowanego), apel o zrzutkę i lista wybranych firm mają być pod tabelą, w tej kolejności.",
    ],
    link: "/eksploruj/tabela",
    area: "public",
  },
  {
    id: "szpitale-swieze-liczby-dla-zalogowanych",
    title:
      "Rady nadzorcze szpitali: zalogowany widzi to, co dopiero opublikował",
    description:
      "Liczby na /eksploruj/szpitale są przeliczane drogo, więc odpowiedź " +
      "trzymana jest przez sześć godzin - i to w dwóch miejscach naraz, bo " +
      "kopię trzyma też CDN przed serwerem. Czyszczenie pamięci po publikacji " +
      "nigdy do tej kopii nie sięgało, więc admin, który właśnie opublikował " +
      "członka rady nadzorczej, po odświeżeniu strony i tak widział stan " +
      "sprzed swojej zmiany, bez żadnej informacji o tym. Teraz zalogowany " +
      "czytelnik pyta o świeże dane i dostaje odpowiedź, której CDN nie " +
      "zapisuje; wylogowany dalej dostaje wersję z pamięci, bo to ona jest " +
      "indeksowana. Przy okazji publikacja samej strony, bez zaznaczania " +
      "powiązań, też czyści pamięć serwera - wcześniej nie czyściła nic.",
    steps: [
      "Wejdź na /eksploruj/szpitale wylogowany i zapamiętaj liczbę miejsc w radach nadzorczych.",
      "Zaloguj się jako admin i opublikuj osobę zasiadającą w radzie nadzorczej szpitala razem z jej powiązaniem.",
      "Wróć na /eksploruj/szpitale jako zalogowany i odśwież - liczba ma już uwzględniać tę osobę, bez czekania.",
      "Otwórz tę samą stronę w oknie prywatnym (wylogowany). Tam liczba może być jeszcze stara - to jest zamierzone, wersja publiczna jest z pamięci.",
      "Sprawdź też publikację strony bez zaznaczania powiązań: po niej liczby na /eksploruj/statystyki mają się przeliczyć dla zalogowanego.",
    ],
    link: "/eksploruj/szpitale",
    area: "admin",
  },
  {
    id: "publikacja-strony-bez-powiazan-mowi-o-tym",
    title: "Nieudana publikacja powiązań mówi, że strona i tak poszła na żywo",
    description:
      "Strona i jej powiązania publikują się dwoma osobnymi zapisami, a " +
      "powiązania idą albo wszystkie, albo żadne. Jeśli któreś zostanie " +
      "odrzucone - druga strona wróciła do szkicu między otwarciem okna a " +
      "kliknięciem - strona jest już widoczna publicznie, a żadne powiązanie " +
      "nie. Wcześniej widać było samą treść błędu z serwera, więc wyglądało " +
      "to, jakby nie stało się nic; teraz okno mówi wprost, która połowa " +
      "się udała, i wskazuje kolejkę powiązań, bo na opublikowanej stronie " +
      "to okno już się nie otworzy.",
    steps: [
      "Jako admin wejdź na /admin/rewizje/<id> nieopublikowanej osoby, która ma powiązania czekające na publikację, i kliknij przełącznik publikacji.",
      "Zaznacz powiązania i opublikuj. Normalny przypadek: znika okno, na dole komunikat „Opublikowano stronę i N powiązań”.",
      "Żeby zobaczyć nowy komunikat, doprowadź do odmowy: w drugiej karcie ukryj instytucję, do której prowadzi jedno z zaznaczonych powiązań, i dopiero wtedy kliknij „Opublikuj”.",
      "W oknie ma się pokazać czerwona ramka „Strona została opublikowana, ale powiązania nie”, pod nią powód z serwera z nazwą blokującej strony, a pod nim odnośnik do kolejki powiązań.",
      "Okno ma zostać otwarte z zaznaczeniami, a przełącznik publikacji na stronie pod spodem ma się przestawić na „opublikowana” - bo taka jest prawda w bazie.",
      "Zamknij okno i otwórz je ponownie (na innej, nieopublikowanej stronie): czerwonej ramki ma już nie być.",
    ],
    link: "/admin/krawedzie",
    area: "admin",
  },
  {
    id: "szpitale-rady-nadzorcze",
    title: "Rady nadzorcze szpitali publicznych w podziale na partie",
    description:
      "Nowa strona pokazuje, z jakich partii są ludzie zasiadający w radach " +
      "nadzorczych szpitali publicznych. Rady społeczne SPZOZ są z zestawienia " +
      "wyłączone, bo zasiadanie w nich jest nieodpłatne - ale można je " +
      "obejrzeć osobno.",
    steps: [
      "Wejdź na /eksploruj/szpitale i sprawdź kafelki „W skrócie”.",
      "Przeczytaj pasek „Czym są nadzorowane szpitale publiczne” - szpitale w podziale na organ nadzoru mają się sumować do liczby szpitali z kafelków.",
      "Znajdź ramkę o radzie społecznej i sprawdź, że tłumaczy, dlaczego te miejsca są wyłączone, i podaje podstawę prawną.",
      "Przełącz przełącznik nad wykresem z „Rady nadzorcze” na „Rady społeczne” - wykres i tabela pod nim mają się zmienić razem.",
      "Sprawdź, że liczba wyłączonych miejsc podana w ramce zgadza się z tym, co widać po przełączeniu na „Rady społeczne”.",
      "Sprawdź w tabeli, że szpital prowadzony jako spółka ma radę nadzorczą, a SPZOZ radę społeczną albo „brak organu w KRS”.",
      "Sprawdź, że odnośnik w stopce prowadzi na tę stronę.",
    ],
    link: "/eksploruj/szpitale",
    area: "public",
  },
  {
    id: "tabela-osoba-i-historia",
    title: "Tabela: osoba i jej historia w dwóch kolumnach",
    description:
      "W tabeli „Eksploruj” imię i partie są teraz jedną kolumną „Osoba”, a " +
      "firmy, data ostatniego zatrudnienia i wybory drugą - „Historia”. Na " +
      "telefonie zostają dwie szerokie kolumny zamiast czterech wąskich, " +
      "więc plakietka partii nie jest już ucięta po sześciu literach ani " +
      "nazwa firmy po ośmiu. Sortowanie po dacie ostatniego zatrudnienia " +
      "siedzi od teraz na nagłówku „Historia” i jest wreszcie dostępne z " +
      "telefonu, a stare linki z ?sortBy=latestEmploymentStart działają " +
      "dokładnie jak dotąd.",
    steps: [
      "Wejdź na /eksploruj/tabela - w nagłówku mają być „Osoba” i „Firmy” zamiast „Imię i nazwisko”, „Partie” i osobnej kolumny z datą (kolumna scalona nazywała się „Historia” do czasu paska zapytania).",
      "Sprawdź kolumnę „Osoba”: plakietki partii mają stać obok nazwiska albo pod nim, a nie w osobnej kolumnie.",
      "Sprawdź kolumnę „Firmy”: mają w niej być plakietki firm, a pod nimi data ostatniego zatrudnienia. Plakietki wyborów stoją na komputerze w osobnej kolumnie „Wybory”, a poniżej 960 px wracają do tej samej komórki.",
      "Najedź na plakietkę firmy i na plakietkę wyborów - dymki z pełną nazwą firmy oraz z okręgiem, województwem i komitetem mają działać jak wcześniej.",
      "Zwęź okno poniżej 960 px albo wejdź z telefonu - kolumny mają być dwie, nazwa partii ma się mieścić w całości albo być ucięta dopiero na szerokości kolumny, a tabeli nie da się przewinąć w bok.",
      "Nadal na wąskim ekranie: pod firmami mają być lata pracy, bo osobnej kolumny na nie tu nie ma - od czasu kolorów partii jako dwa podpisy z ikonami, „od marca 2021” i „N lat pracy”, a nie jeden „od <data> · N lat pracy”.",
      "Kliknij nagłówek „Firmy” - tabela ma się posortować, a w adresie ma się pojawić sortBy=latestEmploymentStart.",
      "Zalogowany wejdź na /eksploruj/tabela?sortBy=latestEmploymentStart&sortDesc=true - lista ma się załadować (nie może być pusta), a strzałka sortowania ma stać przy „Firmach”.",
      "Kliknij nazwisko - w szufladzie mają być te same partie, firmy i wybory, w pełnej postaci.",
      "Rozszerz okno powyżej 960 px - obok tych dwóch kolumn mają wrócić „Wybory”, „Oceny” i „Twój głos”. „Lata pracy” i „Notatki” są od czasu paska zapytania pozycjami w menu sortowania nagłówków „Firmy” i „Oceny”, a nie kolumnami; kolumny „Eksploruj” nie ma wcale.",
    ],
    link: "/eksploruj/tabela",
    area: "public",
  },
  {
    id: "eksploruj-nowe-tabela-w-karcie",
    title: "„Eksploruj nowe”: tabela mieści się w karcie",
    description:
      "Tabela z osobą wystawała poza prawą krawędź swojej karty - na szerokim " +
      "ekranie widać ją było wiszącą na tle strony, a na laptopie 1280 px " +
      "ostatnie kolumny („Twój głos”, „Widoczność”, „Eksploruj”) były po " +
      "prostu ucięte i nie dało się do nich dojechać żadnym suwakiem. Teraz " +
      "tabela nigdy nie wychodzi poza kartę: jeśli zabraknie miejsca, " +
      "przewija się w środku. Przy okazji zostało pięć kolumn zamiast " +
      "jedenastu - „Osoba”, „Historia”, „Lata pracy”, „Twój głos” i " +
      "„Eksploruj”. Zniknęły „Notatki” (wszystkie notatki są w całości niżej " +
      "na tej samej stronie), „Widoczność” (w tej kolejce zawsze „Szkic”) " +
      "oraz „Głosy łącznie”, której liczba przeniosła się pod nazwisko jako " +
      "„Suma ocen”. Kolejka, sortowanie i głosowanie działają dokładnie tak " +
      "samo. (Od czasu paska zapytania /eksploruj/tabela ma własny, krótszy " +
      "zestaw kolumn - to /eksploruj/nowe zostało z tym opisanym tutaj.)",
    steps: [
      "Wejdź zalogowany na /eksploruj/nowe. Tabela nad kartą osoby ma się kończyć równo z krawędzią białej karty - nic nie ma wystawać poza nią na tło strony.",
      "Ustaw okno na około 1280 px szerokości i sprawdź prawą stronę wiersza: ikona „Eksploruj” i strzałki „Twój głos” mają być widoczne bez przewijania w bok. To są kroki 1 i 3 z paska nad tabelą, więc wcześniej nie dało się ich kliknąć na takim ekranie.",
      "Policz kolumny - mają być dokładnie: „Osoba”, „Historia”, „Lata pracy”, „Twój głos”, „Eksploruj”. Kolumn „Notatki”, „Głosy łącznie” i „Widoczność” już nie ma.",
      "Pod nazwiskiem osoby ma być drobny podpis „Suma ocen: N” - ta sama liczba, która wcześniej stała w kolumnie „Głosy łącznie”.",
      "Przełącz kolejność na „Najwyżej oceniane” i klikaj „Następna osoba”: „Suma ocen” pod nazwiskiem ma maleć albo zostawać taka sama, nigdy rosnąć. To potwierdza, że liczba pod nazwiskiem jest tą, po której sortuje się kolejka.",
      "Przewiń w dół do sekcji „Notatki”: są tam notatki tej osoby, także cudze, w całości - dlatego licznik notatek nie jest już potrzebny w tabeli.",
      "Wejdź na /eksploruj/tabela: na szerokim ekranie pod nazwiskiem nie ma „Sumy ocen”. Po pasku zapytania nie ma tam już kolumn „Notatki” ani „Głosy łącznie” - liczba ocen stoi w kolumnie „Oceny”, a na telefonie wraca jako podpis pod nazwiskiem. Kolumny „Widoczność” nie ma tam już wcale - od czasu kolorów partii zalogowany dostaje w jej miejsce plakietkę „szkic” przy nazwisku.",
      "Zwęź okno do szerokości telefonu i wróć na /eksploruj/nowe: jeśli tabela się nie mieści, ma się przewijać w poziomie wewnątrz karty, a sama strona nie ma jechać w bok.",
    ],
    link: "/eksploruj/nowe",
    area: "contributor",
  },
  {
    id: "spolki-skarbu-panstwa-maja-wlasciciela",
    title: "Spółki Skarbu Państwa mają wreszcie wpisanego właściciela",
    description:
      "KRS wskazuje Skarb Państwa jako udziałowca 110 spółek na stronie i " +
      "żadna z nich nie miała z nim narysowanego powiązania. Powód był " +
      "techniczny: właściciela rozpoznajemy albo po numerze KRS, albo po " +
      "kodzie TERYT gminy, a Skarb Państwa nie ma ani jednego, ani drugiego - " +
      "nie ma go w rejestrze i nie jest terytorium. Strona ma jednak własną " +
      "stronę „Skarb Państwa”, więc to ona jest teraz celem tych powiązań. " +
      "Spółki były i tak oznaczone jako publiczne, więc zmienia się nie to, " +
      "co o nich wiadomo, tylko to, że da się z nich przejść dalej: ze strony " +
      "Skarbu Państwa widać wszystkie te spółki, a z każdej z nich - " +
      "właściciela.",
    steps: [
      "Wejdź na stronę spółki Skarbu Państwa (np. Polska Grupa Zbrojeniowa) i sprawdź, że w powiązaniach jest „Skarb Państwa” jako właściciel.",
      "Kliknij „Skarb Państwa” - jego strona ma listować te spółki.",
      "Sprawdź na grafie takiej spółki, że linia do Skarbu Państwa jest podpisana „właściciel”, a nie „siedziba”.",
      "Sprawdź spółkę komunalną (np. wodociągi) - jej właścicielem ma dalej być gmina, a nie Skarb Państwa.",
    ],
    link: "/",
    area: "public",
  },
  {
    id: "usuniete-powiazanie-znika-tez-z-filtrow",
    title: "Usunięte powiązanie znika też z filtrów i ze statystyk",
    description:
      "Usunięcie powiązania przez admina jest „miękkie” - dokument zostaje, " +
      "tylko z oznaczeniem, żeby dało się odtworzyć kto i dlaczego je zdjął. " +
      "Grafy i strony podmiotów czytały to oznaczenie, ale trzy miejsca nie: " +
      "filtr „Siedziba spółki”, przeliczanie statystyk i sprawdzanie " +
      "siedziby przy imporcie z KRS. Skutek był taki, że usunięta siedziba " +
      "dalej trzymała spółkę w regionie, w którym nikt jej nie umieszczał, i " +
      "nie dało się tego cofnąć - a import, widząc „konflikt siedzib”, " +
      "odmawiał wpisania tej prawidłowej. Teraz usunięte powiązanie nie " +
      "liczy się nigdzie.",
    steps: [
      "Wejdź na stronę spółki i sprawdź, w jakim regionie ma siedzibę.",
      "Usuń powiązanie „siedziba” przyciskiem usuwania powiązania (jako admin), podając powód.",
      "Wejdź na /eksploruj/tabela?latest=true, otwórz „Filtry”, rozwiń „Więcej filtrów”, ustaw „Siedziba spółki” na ten region i sprawdź, że pracownicy tej spółki już się nie pokazują.",
      "Sprawdź, że powiązanie nadal jest widoczne w historii rewizji tej krawędzi razem z powodem usunięcia - usuwanie nie kasuje historii.",
    ],
    link: "/eksploruj/tabela",
    area: "admin",
  },
  {
    id: "rada-spoleczna-szpitali-nie-jest-zatrudnieniem",
    title: "Rada społeczna szpitala nie liczy się jako zatrudnienie",
    description:
      "Samodzielny publiczny zakład opieki zdrowotnej nie ma rady " +
      "nadzorczej. Ma radę społeczną - organ opiniodawczy z ustawy o " +
      "działalności leczniczej, złożony z przedstawicieli podmiotu " +
      "tworzącego i samorządu, który zbiera się kilka razy w roku i za " +
      "który się nie płaci. W KRS ten organ nazywa się wprost „RADA " +
      "SPOŁECZNA”, ale rejestr.io zgłasza jego członków dokładnie tak samo " +
      "jak członków każdej rady nadzorczej, więc na stronie wszystkie 892 " +
      "takie miejsca w 238 szpitalach były podpisane „Rada Nadzorcza” i " +
      "liczyły się jako praca. Teraz spółki niosą informację o tym, jaki " +
      "mają organ nadzoru, i miejsce w radzie społecznej wypada z kolumn " +
      "„Ostatnie zatrudnienie” i „Lata pracy” oraz z filtra „obecnie " +
      "zatrudnieni” - z tego samego powodu, dla którego nie liczymy pracy " +
      "w spółce, o której nie wiadomo, czy jest publiczna. Dotyczy 758 " +
      "osób; 578 z nich zmieni się data ostatniego zatrudnienia, a 492 " +
      "stracą ją całkiem, bo rada społeczna była jedyną rzeczą, jaką o " +
      "nich wiedzieliśmy. Samo powiązanie zostaje: osoba nadal jest przy " +
      "szpitalu w kolumnie „Firmy” i na grafie, zmieniają się tylko " +
      "liczniki. Dyrektor szpitala liczy się dalej - to etat, a nie " +
      "miejsce w radzie.",
    steps: [
      "Wejdź na stronę dowolnego SPZOZ (np. SPZOZ w Sanoku) i sprawdź w „Historii powiązań”, że członkowie organu nadzoru są podpisani „Rada Społeczna”, a nie „Rada Nadzorcza”.",
      "Na tej samej stronie znajdź dyrektora/kierownika (powiązanie „Zarząd”) i sprawdź, że jego podpis się NIE zmienił.",
      "Wejdź na stronę osoby, która ma tylko miejsce w radzie społecznej szpitala. Powiązanie ma być widoczne, ale „Lata pracy” mają wynosić 0.",
      "Wejdź na /eksploruj/tabela?sortBy=latestEmploymentStart&sortDesc=true - na górze nie powinno być osób, których jedynym powiązaniem jest rada społeczna szpitala.",
      "Wejdź na stronę spółki z prawdziwą radą nadzorczą (np. PKP SKM w Trójmieście) i sprawdź, że tam nadal jest „Rada Nadzorcza” i że lata pracy się liczą.",
      "Na stronie głównej, w „Ostatnio zatrudnieni”, sprawdź kartę z SPZOZ - ma mówić „Rada Społeczna”.",
    ],
    link: "/eksploruj/tabela?sortBy=latestEmploymentStart&sortDesc=true",
    area: "public",
  },
  {
    id: "wlasciciele-spolek-z-rejestru",
    title: "Spółki mają wreszcie właścicieli",
    description:
      "Strona wiedziała, w jakim mieście spółka jest zarejestrowana, i nic " +
      "poza tym - w całej bazie było 115 powiązań właścicielskich na 4024 " +
      "spółki. KRS podaje udziałowców w dziale 1 i teraz je czytamy: 964 " +
      "wpisy wskazują spółkę po numerze KRS, a 1675 gminę, powiat, " +
      "województwo albo Skarb Państwa. Nazwa właściciela to w rejestrze sam " +
      "tekst, bez kodu TERYT, więc trzeba ją rozwiązać - „GMINA MIASTA " +
      "NOWEGO MIASTA LUBAWSKIEGO” na „Nowe Miasto Lubawskie”. Wcześniej kod " +
      "brało się z siedziby samej spółki, przez co Gmina Miasta Gdańsk, " +
      "mająca 10,7% PKP SKM w Trójmieście, wychodziła jako Gdynia, a " +
      "wszyscy współwłaściciele zlewali się w jednego: Sądeckie Wodociągi " +
      "mają cztery gminy i miały jedną, a żywiecka spółka wodociągowa " +
      "szesnaście i też jedną. Przy okazji siedziba dostała własny typ " +
      "powiązania („siedziba” zamiast „właściciel”), bo inaczej gmina " +
      "będąca właścicielem spółki z sąsiedniego miasta przenosiłaby ją do " +
      "siebie.",
    steps: [
      "Wejdź na stronę PKP SKM w Trójmieście. Ma mieć trzech właścicieli: PKP S.A., Gminę Miasta Gdańsk i Województwo Pomorskie - a jako siedzibę nadal Gdynię.",
      "Sprawdź Sądeckie Wodociągi: cztery różne gminy jako właściciele, nie jedna.",
      "Na /eksploruj/tabela sprawdź kolumnę z regionem - ma pokazywać siedzibę, a nie gminę, która ma udziały.",
      "Użyj filtra „Siedziba spółki” (przycisk „Filtry”, sekcja „Więcej filtrów”) dla dowolnego powiatu i sprawdź, że lista się nie zmieniła w stosunku do tego, co było wcześniej.",
      "Wejdź na stronę gminy (np. Gdańsk) - ma listować i spółki z siedzibą, i te, w których ma udziały.",
      "Na grafie spółki z właścicielem-gminą sprawdź, że linia do siedziby jest podpisana „siedziba”, a do właściciela „właściciel”.",
    ],
    link: "/",
    area: "public",
  },
  {
    id: "kategorie-spolek-wedlug-glownej-dzialalnosci",
    title: "Więcej kategorii spółek, i trafniejszych",
    description:
      "Filtr „Kategoria” na Eksploruj miał trzy pozycje i mylił się w obie " +
      "strony. Spółka wpadała do kategorii, jeśli miała jej kod PKD " +
      "gdziekolwiek wśród dziesięciu zgłoszonych - a wodę i ścieki dopisuje " +
      "sobie prawie każdy zakład komunalny i każda duża fabryka, więc " +
      "„Wodociągi i kanalizacja” liczyły 674 spółki, z czego ćwierć to " +
      "ciepłownie, śmieciarki i zakłady chemiczne. Teraz decyduje " +
      "działalność przeważająca, czyli ta, którą spółka sama podaje jako " +
      "główną. Doszło sześć kategorii: Przychodnie, Ciepłownictwo, " +
      "Energetyka, Odpady i recykling, Komunikacja miejska i autobusowa " +
      "oraz Sport i rekreacja. Do „Szpitali” trafiły wreszcie 243 " +
      "samodzielne publiczne zakłady opieki zdrowotnej, które nie mają w " +
      "rejestrze ani jednego kodu PKD i przez to nie miały żadnej " +
      "kategorii. Spółka może być w dwóch kategoriach naraz i to nie jest " +
      "błąd: zakład gospodarki komunalnej dostarcza wodę i ciepło.",
    steps: [
      "Wejdź na Eksploruj → Tabela, kliknij „Filtry” i rozwiń listę „Typ podmiotu” (tak nazywa się filtr kategorii). Ma mieć wszystkie sektory, nie trzy pozycje.",
      "Wybierz „Ciepłownictwo”. Mają się pokazać przedsiębiorstwa energetyki cieplnej (MPEC, PEC, Ciepłownia), a nie wodociągi.",
      "Wybierz „Wodociągi i kanalizacja”. Nie powinno tam być ciepłowni ani zakładów chemicznych - sprawdź, że nie ma Grupy Azoty Puławy ani PCC Rokita.",
      "Wybierz „Szpitale” i poszukaj samodzielnego publicznego zakładu opieki zdrowotnej, np. SPZOZ w Sanoku. Wcześniej nie było go w żadnej kategorii.",
      "Wejdź na stronę spółki, która robi kilka rzeczy naraz (zakład gospodarki komunalnej), i sprawdź, że ma pod nazwą więcej niż jeden znacznik kategorii, a każdy prowadzi do filtra.",
      "Wybierz „Koleje” i sprawdź, że są tam operatorzy tramwajów (MPK Wrocław, MPK Kraków), a nie ma terminala Port Północny ani PKM Tychy.",
    ],
    link: "/eksploruj/tabela",
    area: "public",
  },
  {
    id: "admin-usuwanie-powiazania",
    title: "Admin może usunąć powiązanie ze strony podmiotu",
    description:
      "Na stronie osoby, spółki i regionu, w kolejce /eksploruj/nowe i w " +
      "szufladzie /eksploruj/tabela przy każdym powiązaniu widać teraz - " +
      "tylko dla admina - kosz. Kliknięcie pyta o powód i od razu zdejmuje " +
      "powiązanie ze strony i z grafu; nie trafia ono do kolejki rewizji, bo " +
      "nie ma tu drugiej opinii, na którą warto czekać. Powstało to dla " +
      "powiązań po źle scalonej osobie: zatrudnienia z niewłaściwej połowy " +
      "nie są niczyją tezą, tylko śmieciem po scaleniu. Powiązanie nie znika " +
      "z bazy - zostaje w niej razem z powodem i autorem usunięcia, więc " +
      "widać, kto i dlaczego je zdjął. Cofnąć to można na razie tylko w " +
      "bazie: żaden ekran w aplikacji nie przywraca usuniętego powiązania, " +
      "więc pytaj o powód serio. Przy okazji: usunięte powiązanie znika też " +
      "zalogowanym; wcześniej filtr omijał osoby oglądające wersje " +
      "niezatwierdzone, więc admin po usunięciu dalej widział je na stronie.",
    steps: [
      "Wejdź zalogowany jako admin na stronę osoby z powiązaniami, np. /entity/person/<id>. W „Historii powiązań” każdy wiersz ma po prawej czerwony kosz, obok ikony źródeł.",
      "Zaloguj się jako zwykły użytkownik (albo wyloguj) i odśwież tę samą stronę - kosza nie ma.",
      "Jako admin kliknij kosz. Okienko ma podać, o które powiązanie chodzi („Osoba - rola - firma”), a przycisk „Usuń powiązanie” ma być nieaktywny, dopóki nie wpiszesz powodu.",
      "Wpisz powód i potwierdź. Powiązanie ma zniknąć z listy bez odświeżania strony, a na dole pojawić się „Powiązanie zostało usunięte”.",
      "Odśwież stronę - powiązania ma dalej nie być, ani na liście, ani w grafie na dole.",
      "Otwórz stronę drugiej strony powiązania (np. firmy) - tam też ma go nie być.",
      "Wejdź na stronę spółki (/instytucja/...): kosz jest tak samo przy wierszach „Historii powiązań” oraz przy „Właścicielach” i „Spółkach zależnych”.",
      "Wejdź na stronę regionu (/region/krakow-teryt1261): powiązania są tam kartami, a kosz siedzi w rogu karty. Artykuły i tematy mają własne widoki i kosza nie mają - to nie jest błąd.",
      "Wejdź na /eksploruj/nowe jako admin: w „Historii powiązań” osoby z kolejki jest ten sam kosz. Usuń powiązanie - ma zniknąć bez przeładowania strony i bez przeskoku na inną osobę.",
      "Wejdź na /eksploruj/tabela, kliknij osobę, żeby otworzyć szufladę z boku: kosz jest i tam, przy powiązaniach na dole szuflady. To samo w /admin/notatki.",
      "Kliknięcie kosza nigdzie nie przechodzi - wiersz i karta same są linkami do drugiej strony powiązania, więc sprawdź, że po kliknięciu zostajesz na miejscu.",
    ],
    area: "admin",
  },
  {
    id: "graf-legenda-kolorow-partii",
    title: "Legenda grafu mówi, co znaczą kolory osób",
    description:
      "W grafie kółko osoby jest pomalowane na kolor jej partii, ale legenda " +
      "nad płótnem tłumaczyła dotąd tylko kształty - więc niebieskie, " +
      "granatowe i zielone kółka nie znaczyły dla czytelnika nic. Teraz " +
      "legenda wymienia partie, które faktycznie są na ekranie (nie całą " +
      "listę ośmiu), a niebieski jest podpisany jako osoba bez partii. Nowa " +
      "Lewica i SLD mają ten sam kolor - to ta sama partia po zmianie nazwy - " +
      "więc stoją w jednej pozycji. Przy okazji: osoba z partii, dla której " +
      "nie mamy koloru (np. " +
      "Razem), była rysowana na czarno - teraz jest niebieska jak reszta " +
      "bezpartyjnych. Podpisy osób w dalszym kręgu skracają drugie imię do " +
      "inicjału zamiast ucinać nazwisko: było „Sławomir Andrzej…”, jest " +
      "„Sławomir A. Nowicki”.",
    steps: [
      "Wejdź na stronę osoby, która ma powiązania z politykami (np. /osoba/pawel-orlowski-hvMeVASGU0uBMuwSsRM0), i zjedź do grafu.",
      "Nad płótnem sprawdź legendę: po kształtach mają być kolory partii widocznych w grafie, każdy z nazwą partii.",
      "Sprawdź, że nie ma tam partii, której nikt na płótnie nie reprezentuje, a Nowa Lewica i SLD (jeśli obie są) stoją razem w jednej pozycji.",
      "Sprawdź podpisy węzłów w drugim kroku: osoba z dwoma imionami ma być podpisana z nazwiskiem (np. „Sławomir A. Nowicki”), a nie uciętą po imionach.",
      "Sprawdź, że żaden węzeł osoby nie jest czarny.",
    ],
    area: "public",
  },
  {
    id: "osoba-fakty-z-artykulow",
    title: "Na stronie osoby widać fakty, które model przypisał właśnie jej",
    description:
      "Pod grafem powiązań doszła sekcja „Fakty z artykułów”: wszystkie " +
      "wydobyte z prasy fakty, które potok dopasował do tej konkretnej " +
      "osoby z bazy - dopasowanie idzie po identyfikatorze ustalonym przy " +
      "wgrywaniu, a nie po nazwisku, więc imiennik nie dostaje cudzych " +
      "faktów. Karty są te same co na /ekstrakcje, po dwie w rzędzie na " +
      "szerszym ekranie. Same fakty są tylko dla zalogowanych - to " +
      "niesprawdzone jeszcze zdania o konkretnej osobie, dokładnie z tego " +
      "samego powodu, dla którego notatki na stronie osoby też wymagają " +
      "logowania. Niezalogowany widzi tylko, ile ich znaleźliśmy, rozmazany " +
      "podgląd i przycisk „Zaloguj się lub załóż konto”. Rozmycie jest samą " +
      "dekoracją nad pustymi paskami: treść faktów w ogóle nie jest wysyłana " +
      "na taką stronę, więc nie ma jej ani w źródle strony, ani dla " +
      "wyszukiwarek.",
    steps: [
      "Zaloguj się i wejdź na stronę osoby, która ma dopasowane fakty (na seedzie: /osoba/anna-nowak-3).",
      "Zjedź na dół, pod graf powiązań - ma być nagłówek „Fakty z artykułów” i karty faktów.",
      "Na szerokim ekranie karty mają stać po dwie w rzędzie, na wąskim jedna pod drugą.",
      "Sprawdź, że karta ma przycisk „To nie ta osoba”. (Przyciski oceny doszły później - patrz „Fakty można oceniać od razu na stronie osoby”.)",
      "Wyloguj się i odśwież tę samą stronę - ma zostać nagłówek, zdanie „Znaleźliśmy N faktów…”, rozmazany podgląd i przycisk logowania.",
      "Otwórz źródło tej wylogowanej strony (Ctrl+U) i poszukaj treści faktu - nie ma go tam być.",
      "Kliknij „Zaloguj się lub załóż konto” i zaloguj się - ma cię odesłać z powrotem na stronę tej samej osoby, już z faktami.",
      "Wejdź na stronę osoby bez dopasowanych faktów - ani zalogowany, ani wylogowany nie ma zobaczyć nagłówka.",
    ],
    area: "public",
  },
  {
    id: "notatki-do-poprawy-wymagaja-dzialania",
    title: "Zgłoszone poprawki i braki od razu trafiają na listę do zrobienia",
    description:
      "Notatka dodana jako „Do poprawy” albo „Brakuje danych” od razu liczy " +
      "się jako wymagająca działania w panelu admina - wcześniej pojawiała " +
      "się tam dopiero, gdy ktoś ręcznie oznaczył ją jako „Nierozwiązaną”, " +
      "więc zgłoszenia czytelników przepadały. Same źródła nadal wchodzą na " +
      "tę listę tylko z ręki admina, a oznaczenie „Rozwiązane” zdejmuje z " +
      "niej każdy wpis.",
    steps: [
      "Na dowolnej stronie osoby lub instytucji dodaj notatkę przyciskiem " +
        "„Opisz błąd” (albo „Zgłoś brak”) i zapisz ją.",
      "Wejdź na /admin - kafelek „Notatki wymagające działania” liczy nowe " +
        "zgłoszenie i pokazuje je na liście z chipem „Do poprawy”.",
      "Kliknij „Przejdź do notatek” - tabela otwiera się z filtrem " +
        "„Wymagające działania” i tym samym zestawem wierszy.",
      "Ustaw status wiersza na „Rozwiązane” i odśwież /admin - zgłoszenie " +
        "znika z kafelka.",
    ],
    link: "/admin",
    area: "admin",
  },
  {
    id: "eksploruj-nowe-uporzadkowana-strona",
    title:
      "„Eksploruj nowe” czytelniejsze: trzy kroki i powiązania na wierzchu",
    description:
      "Strona do sprawdzania nowych osób została uporządkowana. Instrukcje " +
      "były pięcioma zdaniami w dużej niebieskiej ramce, która zajmowała " +
      "pół ekranu, zanim widać było kogokolwiek - teraz jest to jeden pasek " +
      "z trzema krokami („Eksploruj”, „Notatka”, „Głos”), które odhaczają " +
      "się same w miarę pracy, a pełne opisy chowają się pod „Jak to " +
      "działa?”. „Historia powiązań” przeniosła się nad kartę osoby i " +
      "notatki: to na jej podstawie ocenia się, czy ktoś jest ciekawy, więc " +
      "nie ma sensu szukać jej na samym dole. Filtry kolejki - kolejność, " +
      "typ podmiotu i próg ocen - stoją teraz razem w jednym pasku zamiast " +
      "w dwóch rzędach po obu stronach paska postępu, a obok nich widać, ile " +
      "osób zostało do sprawdzenia. Przy okazji: „Następna osoba” zawsze " +
      "przechodzi dalej - wcześniej co dziesiąte kliknięcie zostawiało na " +
      "tej samej osobie. Nic z tego nie zmienia tego, kto trafia do kolejki " +
      "ani jak się głosuje.",
    steps: [
      "Wejdź na /eksploruj/nowe zalogowany. Nad tabelą ma być wąski pasek z krokami „1 Eksploruj → 2 Notatka → 3 Głos”, a nie ramka z pięcioma zdaniami.",
      "Kliknij „Jak to działa?” - rozwinie się pełny opis kroków; kliknij jeszcze raz, żeby go schować. Wybór ma przetrwać odświeżenie strony.",
      "Kliknij ikonkę „Eksploruj” w wierszu tabeli - pierwszy krok ma dostać zielony ptaszek.",
      "Zapisz notatkę i oddaj głos - drugi i trzeci krok mają się odhaczyć, ramka paska zzielenieć, a opis kroków sam się schować.",
      "Przewiń w dół: zaraz pod tabelą ma być „Historia powiązań”, a dopiero pod nią karta osoby z wyszukiwarkami i notatki obok niej.",
      "Kliknij „Następna osoba” dziesięć razy z rzędu - za każdym razem ma się pojawić inna osoba niż przed kliknięciem.",
      "Sprawdź pasek filtrów nad krokami: przełącznik kolejności, „Min. suma głosów” i „Typ podmiotu” stoją w jednym rzędzie, a pod nimi zdanie opisujące kolejkę i liczba osób, które zostały.",
      "Zwęź okno do szerokości telefonu - kroki i filtry mają się zawijać, a nie uciekać poza ekran.",
    ],
    link: "/eksploruj/nowe",
    area: "contributor",
  },
  {
    id: "eksploruj-na-stronie-osoby",
    title: "Przycisk „Eksploruj” na stronie osoby",
    description:
      "Na stronie osoby, obok „Rewizji”, admin ma teraz przycisk " +
      "„Eksploruj” - ten sam, co ikonka w tabeli na /eksploruj. Otwiera " +
      "naraz rejestr.io, Wikipedię i wyszukiwarkę Google dla nazwiska, dla " +
      "nazwiska z „PKW” oraz dla każdej miejscowości, w której ta osoba " +
      "kandydowała. Wcześniej sprawdzenie osoby znalezionej przez " +
      "wyszukiwarkę wymagało odszukania jej jeszcze raz w tabeli.",
    steps: [
      "Zaloguj się jako admin i wejdź na stronę osoby, np. z wyników wyszukiwania. Obok przycisku „Rewizje” ma być „Eksploruj”.",
      "Wyłącz blokowanie wyskakujących okien i kliknij „Eksploruj” - ma się otworzyć karta rejestr.io, karta Wikipedii i po jednej karcie Google dla każdego zapytania.",
      "Sprawdź na osobie, która kandydowała w wyborach - wśród kart Google ma być wyszukiwanie „imię nazwisko <miejscowość>” dla jej okręgu.",
      "Wyloguj się (albo zaloguj jako zwykły użytkownik) i odśwież tę samą stronę - przycisku ma nie być, tak samo jak „Rewizji”.",
      "Zwęź okno poniżej 960 px - oba przyciski chowają się razem, jak dotąd.",
    ],
    area: "admin",
  },
  {
    id: "eksploruj-nowe-kolejnosc-najnowsi",
    title: "„Eksploruj nowe” zaczyna od najnowszych zatrudnień",
    description:
      "Kolejka do sprawdzania miała dotąd jedną kolejność: najwyżej oceniani " +
      "najpierw, niezależnie od tego, czy ktoś objął stanowisko w zeszłym " +
      "miesiącu czy dziesięć lat temu. Doszedł przełącznik z drugą " +
      "kolejnością - „Najnowsze zatrudnienia” - i to ona jest teraz " +
      "domyślna: osoby, które najpóźniej zaczęły pracę, z sumą ocen co " +
      "najmniej 3, żeby kolejka została krótką listą, a nie wszystkim, co " +
      "kiedykolwiek trafiło do bazy. Próg da się zmienić w polu obok, a " +
      "„Najwyżej oceniane” wraca do poprzedniego zachowania. W obu " +
      "kolejnościach wciąż pokazują się tylko osoby, na które nikt jeszcze " +
      "nie zagłosował. Wybór zapisuje się w adresie strony, więc link można " +
      "komuś podać. Filtr typu podmiotu działa jak wcześniej.",
    steps: [
      "Wejdź na /eksploruj/nowe zalogowany. Przełącznik ma stać na „Najnowsze zatrudnienia”, a obok ma być pole „Min. suma głosów” z wartością 3.",
      "Sprawdź w tabeli kolumnę „Ostatnie zatrudnienie” - klikając „Następna osoba” kilka razy, daty powinny iść od najnowszych w dół.",
      "Kolumna „Głosy łącznie” ma pokazywać co najmniej 3 przy każdej osobie.",
      "Zmień próg na 5. Adres ma dostać „minVotes=5”, a osoby z oceną 3 i 4 mają zniknąć.",
      "Wyczyść pole - ma wrócić do 3, bo to wartość domyślna.",
      "Przełącz na „Najwyżej oceniane”. Adres ma dostać „order=votes”, kolejność ma iść od najwyższej sumy ocen, a pole progu ma zniknąć.",
      "Odśwież stronę z takim adresem - przełącznik i próg mają zostać tam, gdzie je ustawiłeś.",
      "Ustaw „Typ podmiotu” na szpitale przy obu kolejnościach - lista ma się zawęzić, a licznik postępu u góry przeliczyć.",
    ],
    link: "/eksploruj/nowe",
    area: "contributor",
  },
  {
    id: "wyszukiwarka-szersza-na-komputerze",
    title: "Wyszukiwarka na głównej znów szeroka na komputerze",
    description:
      "Na komputerze pole wyszukiwania na stronie głównej sięga znów do dwóch " +
      "trzecich szerokości - tam, gdzie kończyła się kolumna, w której " +
      "stało wcześniej. Zwężone do 400 px kończyło się w jednej trzeciej, " +
      "przez co przycisk „Działaj z nami”, który ma być jego towarzyszem, " +
      "zaczynał się mniej więcej na środku pustej linii i wyglądał na " +
      "przycisk, który się obluzował. Na telefonie nic się nie zmienia - " +
      "pole nadal zajmuje całą linię, a przycisku tam nie ma.",
    steps: [
      "Wejdź na stronę główną na komputerze. Pole wyszukiwania ma sięgać mniej więcej dwóch trzecich szerokości, a „Działaj z nami” ma stać tuż za nim.",
      "Zwęź okno poniżej 960 px. Przycisk ma zniknąć, a pole zająć całą linię.",
      "Na telefonie sprawdź, że nad polem nadal jest zdanie o tym, co robi strona, a pod nim mapa koryciarstwa.",
      "Wpisz nazwisko - podpowiedzi mają się pokazywać jak wcześniej, na całej szerokości pola.",
    ],
    link: "/",
    area: "public",
  },
  {
    id: "notatki-jak-reszta-sekcji",
    title: "Notatki wyglądają jak reszta strony",
    description:
      "Karta „Notatki” była wypukłym kaflem z paskiem tytułu, wstawionym " +
      "między „Historię powiązań” i „Zmiany na stanowisku”, które są zwykłymi " +
      "sekcjami na tle strony - i odstawała od nich tak, jakby pochodziła z " +
      "innego serwisu. Teraz ma taki sam nagłówek z ikoną i taki sam wstęp " +
      "jak one. Notatki na stronie spółki, artykułu, tematu i w panelu " +
      "bocznym tabeli rysuje ten sam komponent, więc zmieniły się wszędzie " +
      "naraz. Same notatki, przyciski i zapisywanie działają bez zmian.",
    steps: [
      "Wejdź zalogowany na stronę osoby, która ma notatki. Nagłówek „Notatki” ma być taki sam jak „Historia powiązań” nad nim - bez ramki kafla i bez cienia.",
      "Sprawdź, że wstęp „Wiesz więcej na temat tej osoby?” jest drobnym, szarym tekstem, tak jak podpis pod „Zmiany na stanowisku”.",
      "Dodaj źródło, zapisz, potem „Edytuj” i „Anuluj”. Wszystko ma działać jak wcześniej.",
      "To samo na stronie spółki, artykułu i tematu oraz w panelu bocznym otwieranym z /eksploruj/tabela.",
      "Wyloguj się i wejdź na stronę spółki z cudzą notatką - ma się pokazać z zachętą do zalogowania. Na stronie osoby notatek nadal nie ma dla niezalogowanych.",
    ],
    area: "public",
  },
  {
    id: "postep-weryfikacji-po-zalogowaniu",
    title: "Postęp weryfikacji tylko dla zalogowanych",
    description:
      "Pasek „Postęp weryfikacji” nad tabelą na Eksploruj pokazuje się " +
      "dopiero po zalogowaniu. Mówi, ile wpisów zostało sprawdzonych, i " +
      "prowadzi do ekranu, na którym się je sprawdza - czyli do dwóch " +
      "rzeczy, których niezalogowany czytelnik i tak nie zrobi. Na telefonie " +
      "zabierał przy tym większość miejsca nad pierwszym wierszem tabeli.",
    steps: [
      "Wyloguj się i wejdź na /eksploruj/tabela. Nad tabelą nie ma postępu weryfikacji - po pasku zapytania od razu idzie tabela. (Od czasu paska zapytania postęp jest drugą linijką tego paska, a nie osobną kartą.)",
      "To samo na wąskim ekranie: pierwszy wiersz tabeli ma być widoczny bez przewijania.",
      "Zaloguj się i odśwież. Postęp ma wrócić jako druga linijka paska zapytania, razem z „Twój wkład” i przyciskiem „Pomóż sprawdzać” - na każdej szerokości, także na telefonie.",
      "Wejdź na /eksploruj/nowe (tylko dla zalogowanych). Tam pasek zostaje pełną kartą z legendą, jak wcześniej.",
    ],
    link: "/eksploruj/tabela",
    area: "public",
  },
  {
    id: "wstecz-po-wejsciu-we-wpis",
    title: "Przycisk „wstecz” wraca tam, skąd się przyszło",
    description:
      "Kliknięcie wpisu w grafie, w historii powiązań albo w kolejce rewizji " +
      "prowadzi na jego stronę przez adres techniczny, który zaraz " +
      "przekierowuje na czytelny. To przekierowanie zjadało z historii " +
      "przeglądarki stronę, z której się przyszło - nie ten adres " +
      "techniczny, tylko poprzednią stronę - więc „wstecz” zostawało na " +
      "miejscu albo cofało o krok za daleko. Teraz historia ma dokładnie " +
      "jeden wpis na odwiedzoną stronę.",
    steps: [
      "Wejdź na stronę osoby, która ma graf (np. z /eksploruj/tabela).",
      "Kliknij dwa razy w spółkę na grafie - ma otworzyć się strona tej spółki pod czytelnym adresem /instytucja/....",
      "Naciśnij „wstecz”. Ma wrócić na stronę osoby, a nie zostać na stronie spółki.",
      "Naciśnij „dalej”. Ma znów pokazać stronę spółki - w historii jest jeden wpis, nie dwa, więc jedno kliknięcie wystarcza.",
      "To samo z odnośnikiem w „Historii powiązań” na stronie osoby i z nazwą wpisu w /admin/rewizje.",
      "Wejdź na /entity/person/<id> wpisując adres ręcznie. Ma przenieść na /osoba/... tak jak wcześniej.",
    ],
    area: "public",
  },
  {
    id: "kategorie-firm-edytowalne",
    title: "Kategorie firmy można poprawić",
    description:
      "Kategoria firmy („Szpitale”, „Wodociągi i kanalizacja”, „Koleje”) " +
      "przestała być tylko wyliczana z kodów PKD i jest teraz zwykłym polem " +
      "wpisu: widać ją na stronie instytucji, jest w formularzu zmiany, " +
      "przechodzi przez rewizje i ma swoją historię. Kod PKD mówi, czym " +
      "firma się zajmuje, a nie do jakiej branży należy - kopalnia z własną " +
      "bocznicą ma kod kolejowy - więc wyliczenie bywa błędne i musi dać się " +
      "poprawić z poziomu strony. Jeśli ktoś ustawi kategorie ręcznie, " +
      "kolejny import spółek już ich nie nadpisze; puste zaznaczenie też " +
      "jest odpowiedzią i też jest chronione.",
    steps: [
      "Wejdź na stronę instytucji, która ma kategorię (np. spółka kolejowa). Obok „Instytucja publiczna” ma być szary znacznik z nazwą kategorii.",
      "Kliknij ten znacznik - ma przenieść na /eksploruj/tabela z ustawionym filtrem tej kategorii.",
      "Kliknij „Zaproponuj zmianę”. Pod pytaniem o właściciela ma być pole „Kategorie” z trzema pozycjami, wstępnie zaznaczone tym, co jest zapisane.",
      "Zmień zaznaczenie i wyślij. W podglądzie rewizji ma się pokazać wiersz „kategorie” ze starą i nową wartością po polsku, a nie „categories”.",
      "Wyczyść zaznaczenie do zera i wyślij. To też ma być rewizja ze zmianą „kategorie”, a nie „brak zmian”.",
      "Zatwierdź rewizję w /admin/rewizje i sprawdź stronę instytucji oraz filtr na /eksploruj/tabela. Filtr czyta listę firm z godzinnego cache - jeśli nie widać od razu, odczekaj lub odśwież z `?latest=true`.",
      "Sprawdź, że w podglądzie rewizji NIE ma osobnego wiersza „categoriesSource” - to pole techniczne.",
      "Na stronie osoby to samo pole nie ma się pojawiać: kategorie ma tylko instytucja.",
    ],
    link: "/eksploruj/tabela",
    area: "public",
  },
  {
    id: "karta-firmy-prowadzi-na-strone-spolki",
    title: "Karta firmy na Eksploruj prowadzi na stronę spółki",
    description:
      "Na /eksploruj/tabela zawężonej do firmy nazwa w karcie z jej danymi jest " +
      "teraz linkiem na stronę tej spółki. Gdy wybranych firm jest kilka i " +
      "karty się zwijają, ten sam link mają chipy z nazwami. Wcześniej z " +
      "tabeli nie dało się przejść na stronę spółki - trzeba było znaleźć ją " +
      "wyszukiwarką.",
    steps: [
      "Wejdź na /eksploruj/tabela?place=ZBcdQ9tUxVyv0o1mnpLH i przewiń pod tabelę - ma tam być karta z nazwą spółki (od czasu paska zapytania karta stoi pod tabelą, a nie nad nią).",
      "Kliknij nazwę w karcie: ma otworzyć /instytucja/… tej spółki.",
      "Wróć i wybierz trzy firmy albo więcej („Filtry” → „Więcej filtrów” → „Instytucje”) - karty mają się zwinąć do chipów z nazwami. Kliknięcie chipa ma prowadzić na stronę tej spółki.",
      "Rozwiń („Pokaż szczegóły”) - nazwa na każdej karcie ma być linkiem tak samo jak przy jednej firmie.",
      "Wejdź na samą stronę spółki (/instytucja/…): tam ta sama karta jest nagłówkiem strony, więc nazwa ma zostać zwykłym tekstem, bez linku do samej siebie.",
    ],
    link: "/eksploruj/tabela?place=ZBcdQ9tUxVyv0o1mnpLH",
    area: "public",
  },
  {
    id: "przekierowanie-starego-adresu-nietrwale",
    title: "Stary adres wpisu nie zapamiętuje się w przeglądarce na stałe",
    description:
      "Adres z nieaktualną nazwą w linku (np. po zmianie nazwy spółki albo " +
      "po powrocie strony instytucji) nadal przenosi na właściwą stronę, ale " +
      "robi to przekierowaniem tymczasowym (302), a nie trwałym (301). " +
      "Trwałe przeglądarka zapisywała u siebie na zawsze i przestawała pytać " +
      "serwer - przez to strona instytucji po powrocie wciąż otwierała " +
      "Eksploruj u każdego, kto zajrzał tam wcześniej, i nie sięgało tam " +
      "żadne wdrożenie.",
    steps: [
      "Otwórz stronę spółki, np. /instytucja/pkp-szybka-kolej-miejska-w-trojmiescie-ZBcdQ9tUxVyv0o1mnpLH - ma się otworzyć strona instytucji, a nie /eksploruj/tabela.",
      "Podmień w adresie samą nazwę na byle jaką, zostawiając końcowe id (np. /instytucja/cokolwiek-ZBcdQ9tUxVyv0o1mnpLH) - ma przenieść na poprawny adres z właściwą nazwą.",
      "Wróć na ten sam zły adres jeszcze raz: ma znowu przenieść, a nie zostać na nim.",
      "To samo sprawdź na osobie (/osoba/zla-nazwa-<id>) i na temacie (/temat/zla-nazwa-<id>).",
      "Jeśli u siebie wciąż lądujesz na /eksploruj/tabela z adresu /instytucja/..., to stare trwałe przekierowanie zapisane w przeglądarce sprzed tej zmiany - sprawdź w oknie prywatnym albo po wyczyszczeniu pamięci podręcznej.",
    ],
    link: "/instytucja/pkp-szybka-kolej-miejska-w-trojmiescie-ZBcdQ9tUxVyv0o1mnpLH",
    area: "public",
  },
  {
    id: "tabela-firmy-wszystkich-wierszy",
    title: "Kolumna „Firmy” znowu wypełniona w całej tabeli",
    description:
      "W tabeli na Eksploruj kolumna „Firmy” była pusta we wszystkich " +
      "wierszach poza pierwszym - mimo że dana osoba miała w bazie " +
      "zatrudnienie. Zapytanie o powiązania całej strony wyników traktowało " +
      "pierwszy wiersz jako temat, a pozostałe dziewięć jako jego sąsiadów, " +
      "więc ich własne firmy nigdy nie wracały z serwera. Teraz każdy wiersz " +
      "jest pytany o swoje powiązania osobno. Przy okazji działa znowu " +
      "przycisk „Rozwiń” na grafie przy domyślnej głębokości 1.",
    steps: [
      "Wejdź na /eksploruj/tabela?sortBy=latestEmploymentStart&sortDesc=true - kolumna „Firmy” ma być wypełniona w każdym wierszu, w którym osoba ma zatrudnienie, a nie tylko w pierwszym.",
      "Sprawdź konkretnie Marzenę Słomkę (trzeci wiersz przy tym sortowaniu) - ma pokazywać firmę, a nie pustą komórkę.",
      "Kliknij nazwisko z dalszego wiersza: firmy w szufladzie i w kolumnie mają się zgadzać.",
      "Przejdź na drugą stronę wyników i na inne sortowanie - to samo ma być prawdą tam.",
      "Wejdź na stronę dowolnej osoby, na grafie kliknij sąsiedni węzeł i wybierz „Rozwiń” przy suwaku głębokości ustawionym na 1 - mają dojść jego powiązania, narysowane bledszym, zewnętrznym pierścieniem.",
    ],
    link: "/eksploruj/tabela?sortBy=latestEmploymentStart&sortDesc=true",
    area: "public",
  },
  {
    id: "filtr-kategoria-koleje",
    title: "Filtr kategorii firm: koleje",
    description:
      "Do filtra kategorii na Eksploruj doszła trzecia pozycja - „Koleje” - " +
      "obok szpitali oraz wodociągów i kanalizacji. Łapie przewoźników " +
      "kolejowych (pasażerskich i towarowych), spółki od infrastruktury " +
      "torowej i producentów taboru, a do tego imiennie te spółki grupy PKP, " +
      "których po kodach PKD nie da się rozpoznać - i imiennie odsiewa firmy " +
      "drogowe czy kopalnie, które mają kod kolejowy tylko dlatego, że mają " +
      "własną bocznicę. Kategorie wylicza pipeline przy imporcie spółki, " +
      "więc firma dostaje etykietę „Koleje” dopiero po kolejnym przejściu " +
      "importu spółek.",
    steps: [
      "Wejdź na /eksploruj/tabela i rozwiń filtry. Lista „Kategoria” ma mieć trzy pozycje: Szpitale, Wodociągi i kanalizacja, Koleje.",
      "Wybierz „Koleje” - w tabeli mają zostać tylko osoby powiązane ze spółkami kolejowymi (np. PKP), a adres ma dostać `?category=koleje`.",
      "Sprawdź, że są tam też przewoźnicy z nowszym PKD: PKP Szybka Kolej Miejska w Trójmieście, Łódzka Kolej Aglomeracyjna, Koleje Dolnośląskie, Koleje Wielkopolskie.",
      "I spółki bez kolejowego PKD: Polskie Koleje Państwowe, PKP Informatyka, PKP Cargotabor, PGE Energetyka Kolejowa Operator.",
      "A nie ma być: Instytutu Badawczego Dróg i Mostów, Kopalni Wapienia „Czatkowice”, Orlen Aviation ani Polskich Kolei Linowych.",
      "Odśwież stronę z tym adresem: filtr ma się odtworzyć z linku, a nie wrócić do „wszystkie”.",
      "To samo sprawdź na /eksploruj/nowe - ta sama lista kategorii, ta sama zawartość po wybraniu „Koleje”.",
      "Jeśli lista wyników jest pusta, to znaczy, że import spółek nie przeliczył jeszcze kategorii.",
    ],
    link: "/eksploruj/tabela",
    area: "public",
  },
  {
    id: "graf-osoby-dwa-kroki",
    title: "Strona osoby przemeblowana, graf czytelniejszy",
    description:
      "Na stronie osoby kolejność sekcji odpowiada teraz temu, po co się na " +
      "nią wchodzi: najpierw historia powiązań, potem notatki, a graf na " +
      "końcu. Sam graf pokazuje domyślnie powiązania w dwóch krokach - nie " +
      "tylko tam, gdzie ta osoba pracowała, ale też z kim tam siedziała i " +
      "gdzie jeszcze siedzą tamci. Każdy węzeł ma ikonę mówiącą, czy to " +
      "osoba, instytucja czy region; nad płótnem jest legenda i przełącznik " +
      "zasięgu, a najechanie na węzeł wygasza wszystko, co z nim nie sąsiaduje.",
    steps: [
      "Wejdź na stronę osoby z wieloma powiązaniami (np. przez wyszukiwarkę wpisz nazwisko) i sprawdź kolejność: karta osoby, „Historia powiązań”, notatki, graf.",
      "W grafie porównaj węzły: osoba to kółko z sylwetką, instytucja to prostokąt z budynkiem, region to prostokąt z mapą. Legenda nad płótnem mówi to samo.",
      "Sprawdź, że osoba, której to strona, jest największa i ma obwódkę, a węzły drugiego kroku są mniejsze i bledsze.",
      "Najedź kursorem na dowolny węzeł - reszta grafu ma zblednąć, a podpisy zniknąć wszędzie poza jego sąsiadami.",
      "Kliknij węzeł raz: na pasku pod płótnem pojawia się jego nazwa z przyciskiem „Otwórz stronę”. Kliknij dwa razy: strona się otwiera.",
      "Przełącz zasięg na „1 krok” i z powrotem na „2 kroki” - graf ma się przerysować, a przy dużej liczbie dalszych powiązań pod płótnem pojawia się „Pominięto N dalszych powiązań”.",
    ],
    area: "public",
  },
  {
    id: "extraction-matched-person",
    title: "Fakt z artykułu pokazuje, do kogo z bazy został przypisany",
    description:
      "Potok wyszukiwania faktów potrafi już powiedzieć, które osoby z naszej " +
      "bazy są w artykule wymienione, i każdy fakt jest łączony z tą z nich, " +
      "której imię i nazwisko nosi. Na karcie faktu ta osoba jest " +
      "podlinkowana i podpisana jako osoba w bazie. Łączenie po nazwisku " +
      "bywa mylne - dwie osoby o tym samym nazwisku wyglądają tak samo - " +
      "więc pod nazwiskiem jest przycisk To nie ta osoba, którym można " +
      "zgłosić, że fakt dotyczy kogoś innego.",
    steps: [
      "Wejdź na /ekstrakcje i rozwiń artykuł: fakt dopasowany do kogoś z bazy ma pod nazwiskiem podpis osoba w bazie, a niedopasowany tylko osoba.",
      "Kliknij podlinkowane nazwisko - ma otworzyć stronę tej osoby w bazie, nie artykuł.",
      "Kliknij To nie ta osoba - napis ma się zmienić na Zgłoszono złe dopasowanie, a karta ma zostać na miejscu (to nie jest ocena faktu).",
      "Kliknij jeszcze raz - zgłoszenie ma zostać cofnięte.",
      "Wejdź na /ekstrakcje/kategoryzacja - ta sama informacja i ten sam przycisk mają być na karcie do oceny.",
      "Zgłoś złe dopasowanie i wróć na stronę po dłuższej chwili - fakt ma dalej być podpisany jako zgłoszony (podliczenie głosów idzie w tle, a odpowiedź jest przez minutę cache'owana).",
    ],
    link: "/ekstrakcje",
    area: "contributor",
  },
  {
    id: "home-intro-and-no-cta-on-phone",
    title: "Strona główna na telefonie: zdanie, wyszukiwarka, mapa",
    description:
      "Na wąskim ekranie nad wyszukiwarką jest jedno zdanie o tym, co ta " +
      "strona robi - zabrakło go, kiedy logo i nagłówek zeszły z pierwszego " +
      "ekranu. Przycisk „Działaj z nami” znika z telefonów, żeby mapa " +
      "koryciarstwa była pierwszą rzeczą pod wyszukiwarką; ten sam " +
      "odnośnik jest teraz w stopce, więc dalej można do niego trafić.",
    steps: [
      "Na telefonie (albo zwęż okno poniżej 960 px) wejdź na stronę główną - nad wyszukiwarką ma być jedno zdanie o tym, co robimy.",
      "Sprawdź, że pod wyszukiwarką nie ma już przycisku „Działaj z nami” i że zaraz pod nią zaczyna się mapa.",
      "Przewiń na sam dół - w stopce, w „O projekcie”, ma być „Działaj z nami”, prowadzące na /pomoc.",
      "Rozszerz okno powyżej 960 px - wraca logo, nagłówek i przycisk obok wyszukiwarki, a zdanie znika (mówi to samo, co nagłówek).",
    ],
    link: "/",
    area: "public",
  },
  {
    id: "tabela-starts-at-the-table",
    title: "Tabela na telefonie zaczyna się od tabeli",
    description:
      "Na wąskim ekranie filtry są zwinięte pod jeden przycisk, nagłówek jest " +
      "mniejszy, a banerek logowania nie wypycha już przycisku poza ekran. " +
      "Pierwszy wiersz tabeli był 1300 px w dół - trzy machnięcia palcem - i " +
      "jest teraz od razu pod filtrem. Na komputerze wszystko zostaje po " +
      "staremu, filtry są rozwinięte.",
    steps: [
      "Na telefonie (albo zwęż okno poniżej 960 px) wejdź na /eksploruj/tabela - tabela ma być widoczna bez przewijania albo po jednym machnięciu.",
      "Kliknij przycisk „Filtry i wyszukiwanie” - filtry mają się rozwinąć i zwinąć ponownie.",
      "Ustaw jakiś filtr, na przykład partię, i zwiń panel - na przycisku ma być „Filtry (1)”, żeby nie filtrował po cichu.",
      "Wyloguj się i sprawdź niebieski banerek: przycisk „Zaloguj się” ma być pod tekstem, w całości na ekranie.",
      "Spróbuj przewinąć stronę w bok - nie ma czego, nic nie wystaje poza ekran.",
      "Rozszerz okno powyżej 960 px - filtry mają być rozwinięte, bez przycisku do zwijania.",
    ],
    link: "/eksploruj/tabela",
    area: "public",
  },
  {
    id: "reviewer-queue-one-button",
    title: "Kolejka rewizji: jeden przycisk zamiast pięciu",
    description:
      "Wiersz w kolejce ma teraz jeden przycisk - „Rozpatrz” - który otwiera " +
      "porównanie rewizji tego wpisu z tą jedną podświetloną i przewiniętą " +
      "na widok. Decyzje zapadają tam, gdzie widać całą zmianę, a nie w " +
      "najwęższej kolumnie tabeli. Autor i data to jedna kolumna " +
      "„Zgłoszenie” na początku wiersza, a „Czego dotyczy” nie rozpycha się " +
      "już na tytuł artykułu.",
    steps: [
      "Jako admin wejdź na /admin/rewizje/kolejka.",
      "Sprawdź pierwszą kolumnę „Zgłoszenie” - w jednym miejscu ma być autor, kiedy zgłosił i status.",
      "Sprawdź ostatnią kolumnę - ma być w niej dokładnie jeden przycisk.",
      "Kliknij „Rozpatrz” - otwiera się porównanie rewizji tego wpisu, a kolumna z tą rewizją jest podświetlona i widoczna bez przewijania w bok.",
      "Zatwierdź albo odrzuć ją tam i wróć do kolejki - przycisk przy rozpatrzonej zmienia się na „Zobacz”.",
      "Ustaw filtr „Rodzaj” na „Wszystko” i znajdź rewizję powiązania - jej przycisk ma prowadzić na /admin/rewizje-krawedzi, bo powiązania recenzuje się tam.",
      "Znajdź rewizję artykułu o długim tytule - kolumna „Czego dotyczy” ma być wąska, tytuł ucięty po dwóch liniach, a cały widoczny w dymku po najechaniu.",
    ],
    link: "/admin/rewizje/kolejka",
    area: "admin",
  },
  {
    id: "drawer-admin-revisions-link",
    title: "Skrót do rewizji także w panelu bocznym",
    description:
      "Przycisk „Rewizje”, który admin ma na stronie osoby, jest teraz również " +
      "w panelu bocznym otwieranym z tabeli - w tej samej linii co „Zaproponuj " +
      "zmianę” i głosy. Nie trzeba już wychodzić z tabeli, żeby dojść do " +
      "ekranu, na którym stronę się publikuje.",
    steps: [
      "Jako admin wejdź na /eksploruj/tabela i kliknij nazwisko - w panelu, w linii z głosami, ma być przycisk „Rewizje”.",
      "Kliknij go - ma otworzyć listę rewizji tej samej osoby, którą panel pokazywał.",
      "Wróć do tabeli, otwórz inną osobę i sprawdź, że przycisk prowadzi do niej, a nie do poprzedniej.",
      "Zaloguj się jako zwykły użytkownik i powtórz - „Zaproponuj zmianę” ma być, „Rewizji” nie.",
    ],
    link: "/eksploruj/tabela",
    area: "admin",
  },
  {
    id: "admin-feedback-settled-dimmed",
    title: "Załatwione zgłoszenia schodzą na drugi plan",
    description:
      "W kolejce zgłoszeń widać teraz na pierwszy rzut oka, czym nikt nie " +
      "musi się już zajmować: zgłoszenia ze statusem „Załatwione” i „Nie " +
      "robimy” są wyszarzone. Nie znikają - najechanie kursorem przywraca im " +
      "pełny kontrast.",
    steps: [
      "Jako admin wejdź na /admin/opinie.",
      "Ustaw jednemu zgłoszeniu status „Załatwione” - jego karta ma od razu zblednieć.",
      "Najedź na tę kartę kursorem - ma wrócić do pełnego kontrastu, a status dalej ma się dać zmienić.",
      "Ustaw innemu status „W trakcie” - ta karta ma zostać normalna, bo to wciąż robota do zrobienia.",
      "Kliknij na dole „Pokaż zamknięte” - pod „Zamknięte” mają być same wyszarzone karty.",
    ],
    link: "/admin/opinie",
    area: "admin",
  },
  {
    id: "kto-kogo-zastapil",
    title: "Kto kogo zastąpił w spółce",
    description:
      "Na stronie instytucji jest nowa sekcja „Kto kogo zastąpił”: pary " +
      "ustępujący - obejmujący stanowisko, dobrane w obrębie jednej spółki i " +
      "jednej funkcji. Zmiany z tego samego dnia zebrane są w jedno " +
      "wydarzenie, bo tak właśnie rejestr zapisuje wymianę całej rady. Na " +
      "stronie osoby to samo widać od jej strony, w sekcji „Zmiany na " +
      "stanowisku”, a w historii powiązań przy takim wpisie stoi linijka " +
      "„Wcześniej: …”.",
    steps: [
      "Wejdź na stronę dużej spółki (np. przez wyszukiwarkę wpisz „Tauron”) i zjedź do sekcji „Kto kogo zastąpił”.",
      "Znajdź kartę z kilkoma zmianami z jednej daty - ma mieć jeden nagłówek z datą i odznakę „N zmian tego samego dnia”, a nie N osobnych kart.",
      "Sprawdź opis przerwy przy strzałce: „tego samego dnia”, „po N dniach przerwy” albo „wpisy nachodzą na siebie o N dni”.",
      "Kliknij nazwisko po obu stronach strzałki - ma otwierać stronę tej osoby.",
      "Zwęź okno do szerokości telefonu - wiersz ma się przełamać w pionie, strona nie może przewijać się w bok.",
      "Wejdź na stronę osoby, która kogoś zastąpiła (np. /osoba/marzena-slomka-a8sCGsKrCC6OyVDmkOeg) - pod historią powiązań ma być sekcja „Zmiany na stanowisku” z liczbą „N z M powiązań”.",
      "Wyloguj się i otwórz tę samą stronę spółki - zmian ma być mniej, a pod sekcją ma stać informacja, ilu nie pokazujemy, bo brakuje strony jednej z osób.",
      "Zaloguj się z powrotem i odśwież tę stronę (F5, nie klikając w menu) - napis „nie pokazujemy” ma zniknąć, a brakujące osoby mają się pojawić z nazwiskami.",
    ],
    link: "/eksploruj/tabela",
    area: "public",
  },
  {
    id: "instytucja-ma-wlasna-strone",
    title: "Instytucja ma znów własną stronę",
    description:
      "Kliknięcie w spółkę nie przenosi już do tabeli osób przefiltrowanej " +
      "do niej, tylko na stronę tej spółki: numery rejestrowe z odnośnikiem " +
      "do rejestr.io, siedziba, właściciele, spółki zależne, obecny skład, " +
      "historia powiązań i graf. Tabela jest nadal dostępna przyciskiem " +
      "„Eksploruj powiązania”.",
    steps: [
      "W wyszukiwarce u góry wpisz nazwę spółki i wybierz ją - ma się otworzyć adres /instytucja/… , a nie /eksploruj/tabela.",
      "Sprawdź kartę na górze: nazwa, „Instytucja publiczna”, numer KRS jako podkreślony odnośnik (nie jasnozielony) prowadzący do rejestr.io.",
      "Kliknij „Eksploruj powiązania” - ma otworzyć starą tabelę przefiltrowaną do tej spółki.",
      "Sprawdź, że sekcja „Historia powiązań” pojawia się raz, a nie dwa razy (kiedyś te same powiązania rysowały się też jako kafelki niżej).",
      "Wejdź na stronę osoby i kliknij w jej miejsce pracy - ma prowadzić na stronę spółki.",
      "Otwórz stronę instytucji bez numeru KRS (ministerstwo, urząd) - zamiast KRS mają być REGON i NIP.",
    ],
    link: "/",
    area: "public",
  },
  {
    id: "entity-page-admin-revisions-link",
    title: "Skrót do rewizji i publikacji ze strony osoby",
    description:
      "Admin na stronie osoby wchodzi wprost na jej listę rewizji, gdzie " +
      "stronę się publikuje, zamiast szukać jej po id w /admin/rewizje. " +
      "Przycisk stoi pod ołówkiem i oceną, razem z resztą tego, co można na " +
      "tej stronie zrobić.",
    steps: [
      "Jako admin wejdź na /eksploruj/tabela i kliknij dowolną osobę.",
      "Przy nazwisku, pod przyciskiem edycji i oceną, kliknij „Rewizje i publikacja” - ma otworzyć listę rewizji tej właśnie osoby.",
      "Sprawdź na górze tamtej strony, czy osoba jest opublikowana, i w razie potrzeby opublikuj ją.",
      "Wróć na stronę osoby i sprawdź, że przycisk prowadzi tam samo.",
      "Wyloguj się (albo zaloguj jako zwykły użytkownik) i otwórz tę samą stronę - przycisku ma nie być.",
      "Zwęź okno poniżej 960 px - przycisk chowa się razem z edycją i oceną, tak jak one.",
    ],
    link: "/eksploruj/tabela",
    area: "admin",
  },
  {
    id: "home-compact-on-phone",
    title: "Strona główna na telefonie zaczyna się od wyszukiwarki",
    description:
      "Na wąskim ekranie strona główna nie otwiera się już logiem i nagłówkiem " +
      "na całe pierwsze przewinięcie - pierwsza jest wyszukiwarka. Znikają też " +
      "sekcja „Przeglądaj osoby” z dwoma kafelkami i przycisk „Albo zacznij " +
      "działać”, bo prowadzą tam, gdzie wyszukiwarka i „Działaj z nami”. Na " +
      "komputerze wszystko zostaje po staremu.",
    steps: [
      "Na telefonie (albo zwęź okno poniżej 960 px) wejdź na stronę główną - u góry ma być wyszukiwarka, bez logo i bez zdania „Jesteśmy największym…”.",
      "Sprawdź przycisk „Działaj z nami” pod wyszukiwarką - ma zaczynać się w tej samej linii co pole wyszukiwania, nie bardziej z lewej.",
      "Przewiń stronę - między mapą a sekcją „Zostało nam jeszcze dużo osób” nie ma już „Przeglądaj osoby” ani kafelków „Tabela powiązań” i „Przeglądaj nowe”.",
      "W sekcji „Zostało nam jeszcze dużo osób” ma być jeden przycisk „Chcę pomóc! (ankieta)”, bez „Albo zacznij działać”.",
      "Kliknij wyszukiwarkę i wybierz „Lista wszystkich osób” - tabela ma się otworzyć, mimo że kafelka do niej już nie ma.",
      "Rozszerz okno powyżej 960 px - logo, nagłówek, sekcja „Przeglądaj osoby” i drugi przycisk mają wrócić.",
    ],
    link: "/",
    area: "public",
  },
  {
    id: "queue-plain-entry-links",
    title: "Nazwy wpisów w kolejce bez niebieskiego",
    description:
      "Kolejka zmian pokazuje nazwy wpisów tak samo jak profil - czarnym " +
      "tekstem, który podkreśla się dopiero pod kursorem, zamiast kolumny " +
      "niebieskich odnośników. Klikają tak samo jak wcześniej.",
    steps: [
      "Wejdź na /admin/rewizje/kolejka i spójrz na kolumnę z nazwami wpisów - mają być czarne, bez podkreślenia.",
      "Najedź kursorem na nazwę - ma się podkreślić.",
      "Kliknij ją - ma otworzyć stronę wpisu, tak jak dotąd.",
      "Porównaj z listą na /profil - obie mają wyglądać tak samo.",
      "Znajdź wiersz z powiązaniem albo z usuniętym wpisem - nazwa ma być zwykłym tekstem, bez odnośnika.",
    ],
    link: "/admin/rewizje/kolejka",
    area: "admin",
  },
  {
    id: "profile-proposal-filters",
    title: "Filtrowanie własnych propozycji, mniej niebieskiego",
    description:
      "Kafelki ze stanami na profilu nie tylko liczą propozycje - kliknięcie " +
      "zawęża listę do tego stanu, a ponowne kliknięcie ją przywraca. Nazwy " +
      "wpisów nie są już podkreślonymi, niebieskimi odnośnikami.",
    steps: [
      "Zaloguj się i wejdź na /profil, do sekcji „Twoje propozycje zmian”.",
      "Sprawdź nazwy wpisów na liście - mają być czarne jak reszta tekstu, podkreślają się dopiero pod kursorem.",
      "Kliknij kafelek „Oczekujące” - lista ma pokazać tylko oczekujące, a liczby na kafelkach mają zostać bez zmian.",
      "Kliknij ten sam kafelek jeszcze raz (albo „Pokaż wszystkie”) - wraca pełna lista.",
      "Kafelek ze stanem, w którym nic nie masz (np. „Odrzucone 0”), ma być wyszarzony i nieklikalny.",
      "Przy aktywnym filtrze „Zatwierdzone” sprawdź podpis pod kafelkami - ma uprzedzać, że są w nim też zastąpione.",
    ],
    link: "/profil",
    area: "contributor",
  },
  {
    id: "qa-link-in-admin-panel",
    title: "Lista QA schodzi z paska na panel",
    description:
      "Pasek u góry nie nosi już przycisku „QA” ani licznika, który przy " +
      "każdym zgłoszonym problemie robił się czerwony na każdej podstronie. " +
      "Wejście do listy jest teraz w panelu administracyjnym, a sama lista " +
      "zostaje otwarta dla każdego zalogowanego.",
    steps: [
      "Zaloguj się i przejdź po kilku podstronach - w pasku pod górnym menu nie ma już przycisku „QA” ani liczby przy nim.",
      "Wejdź na /admin i znajdź kafelek „QA” wśród podstron - ma prowadzić na /qa.",
      "Wpisz /qa ręcznie w adres jako zwykły (nieadministrujący) użytkownik - strona ma się otworzyć normalnie.",
    ],
    link: "/admin",
    area: "contributor",
  },
  {
    id: "home-recent-employments",
    title: "Co nowego na stronie głównej",
    description:
      "Na dole strony głównej leci lista tego, czego się właśnie " +
      "dowiedzieliśmy, od najświeższego: objęte stanowiska, a między nimi - " +
      "w tym samym porządku dat - okrągłe staże, na kafelkach z konfetti. " +
      "Przewijanie dokłada następne, a kliknięcie kafelka prowadzi do strony " +
      "osoby, nie firmy.",
    steps: [
      "Wejdź na stronę główną i przewiń na sam dół, do sekcji „Co nowego”.",
      "Poszukaj kafelka z konfetti i strzelającą serpentyną przy inicjałach - to czyjś okrągły staż. Ma być w kolorze bursztynowym, a nie zielonym jak reszta.",
      "Sprawdź, gdzie taki kafelek stoi: między zatrudnieniami, dokładnie tam, gdzie wypada jego data - a nie zebrany z innymi na początku albo na końcu listy.",
      "Porównaj z /eksploruj/staz - tam te same osoby mają być bez konfetti, na zwykłych kafelkach.",
      "Sprawdź daty na kafelkach - mają iść od najnowszej w dół, a nie w losowej kolejności.",
      "Porównaj daty na kafelkach: stanowisko wciąż zajmowane („obecnie”) ma mieć datę na zielono, zakończone - na szaro.",
      "Najedź myszą na kafelek - ma się delikatnie unieść, a strzałka po prawej zmienić kolor.",
      "Przewijaj dalej - po chwili ma dojść kolejna porcja, bez klikania czegokolwiek.",
      "Kliknij dowolny kafelek - ma otworzyć stronę osoby, a nie instytucji.",
      "Zwęź okno do szerokości telefonu - kafelki mają ustawić się w jednej kolumnie zamiast dwóch.",
      "Przewiń do samego końca listy - ma pojawić się napis, że to już wszystko, co wiemy.",
    ],
    link: "/",
    area: "public",
  },
  {
    id: "tabela-columns-on-phone",
    title: "Tabela na telefonie tylko z czterema kolumnami",
    description:
      "Na wąskim ekranie tabela „Eksploruj” pokazuje już tylko imię i " +
      "nazwisko, partie, firmy oraz wybory. Kolumny do eksploracji - " +
      "notatki, głosy, twój głos, widoczność i przyciski - znikają, bo " +
      "wszystko to jest w panelu, który otwiera się po kliknięciu nazwiska.",
    steps: [
      "Na telefonie (albo zwęź okno poniżej 960 px) wejdź na /eksploruj/tabela.",
      "Sprawdź, że w nagłówku są tylko „Imię i nazwisko”, „Partie”, „Firmy” i „Wybory”.",
      "Znajdź osobę z długą nazwą partii („Konfederacja”) - plakietka ma być ucięta wielokropkiem, a nie rozpychać kolumny.",
      "Sprawdź, że tabeli nie da się przewinąć w bok: żadna kolumna nie wystaje poza ekran.",
      "Kliknij nazwisko - panel ma się otworzyć od dołu, z głosami i notatkami tej osoby.",
      "Rozszerz okno powyżej 960 px - mają wrócić wszystkie kolumny, razem z „Głosy łącznie” i „Eksploruj”.",
      "Zaloguj się i powtórz to samo na wąskim ekranie - kolumny „Widoczność” też ma nie być.",
    ],
    link: "/eksploruj/tabela",
    area: "public",
  },
  {
    id: "feedback-from-qa",
    title: "Uwaga z listy QA idzie prosto do zespołu",
    description:
      "Zgłoszony tu problem - i każda uwaga dopisana do wpisu - trafia tam, " +
      "gdzie zgłoszenia z przycisku „Zgłoś”: na kanał zespołu i do panelu. " +
      "Nie trzeba pisać tego samego drugi raz.",
    steps: [
      "Rozwiń dowolny wpis, wpisz uwagę i kliknij „Coś nie działa”.",
      "Sprawdź komunikat na dole - ma powiedzieć, że zgłoszenie poszło do zespołu.",
      "Jako admin wejdź na /admin/opinie: zgłoszenie ma tam być, z chipem „QA” i nazwą wpisu.",
      "Kliknij ten chip - ma wrócić dokładnie na ten wpis na /qa.",
      "Kliknij „Działa” bez wpisywania uwagi przy innym wpisie - to samo sprawdzenie, ale w panelu nic nowego się nie pojawia.",
      "Kliknij drugi raz to samo z tą samą uwagą - też nie ma powstać nowe zgłoszenie.",
    ],
    link: "/qa",
    area: "contributor",
  },
  {
    id: "feedback-button",
    title: "Przycisk „Zgłoś” na każdej stronie",
    description:
      "Każdy - także niezalogowany - może powiedzieć, co jest nie tak, bez " +
      "zakładania konta i bez szukania kontaktu. Zgłoszenie zabiera ze sobą " +
      "stronę, na której było pisane.",
    steps: [
      "Otwórz dowolną stronę osoby i kliknij „Zgłoś” w prawym dolnym rogu.",
      "Wybierz rodzaj, napisz kilka słów i wyślij - ma pojawić się podziękowanie.",
      "Zalogowany: sprawdź, że e-mail jest już wpisany, a pod spodem jest napisane, że zgłoszenie będzie podpisane.",
      "Wyczyść pole e-mail i wyślij ponownie - opis ma się zmienić na anonimowy.",
      "Wyloguj się i zgłoś coś jeszcze raz - ma się udać tak samo.",
    ],
    area: "public",
  },
  {
    id: "admin-feedback-queue",
    title: "Kolejka zgłoszeń w panelu admina",
    description:
      "Wszystkie zgłoszenia w jednym miejscu, ze statusem i notatką, a na " +
      "stronie głównej panelu licznik nieruszonych.",
    steps: [
      "Jako admin wejdź na /admin i sprawdź kafelek „Nowe zgłoszenia”.",
      "Przejdź do /admin/opinie i zmień status jednego zgłoszenia.",
      "Odśwież stronę - status i notatka mają się utrzymać, a licznik na /admin zmniejszyć.",
      "Sprawdź, że zgłoszenie anonimowe jest oznaczone jako anonimowe i nie pokazuje konta.",
    ],
    link: "/admin/opinie",
    area: "admin",
  },
  {
    id: "person-notes-require-login",
    title: "Notatki o osobie tylko dla zalogowanych",
    description:
      "Na stronie osoby karta „Notatki” pokazuje się dopiero po " +
      "zalogowaniu. Notatki to niezweryfikowane twierdzenia o konkretnym " +
      "człowieku, więc nie wyświetlamy ich anonimowym czytelnikom. Strony " +
      "spółek, regionów i tematów zostają bez zmian.",
    steps: [
      "Wyloguj się i wejdź na stronę osoby, która ma notatki - karty „Notatki” ma nie być.",
      "Zaloguj się i odśwież tę samą stronę - karta ma się pojawić razem z notatkami.",
      "Wylogowany otwórz stronę spółki albo tematu - tam karta „Notatki” ma być widoczna jak dotąd.",
    ],
    area: "public",
  },
  {
    id: "elections-column-narrower",
    title: "Węższa kolumna wyborów i przewijanie tabeli w bok",
    description:
      "Nazwa komitetu wyborczego i pełna nazwa okręgu przeniosły się z " +
      "plakietki do dymka, więc kolumna „Wybory” nie rozpycha już tabeli. " +
      "Kolumny, które i tak nie mieszczą się na ekranie, da się teraz " +
      "przewinąć w bok - wcześniej były po prostu ucięte.",
    steps: [
      "Wejdź na /eksploruj/tabela i znajdź osobę z wyborami - plakietka ma pokazywać rok i okręg, ucięty wielokropkiem, jeśli jest długi.",
      "Najedź na plakietkę - dymek ma podać pełną nazwę okręgu, województwo i komitet, jeśli jest znany.",
      "Na komputerze przewiń stronę w bok - kolumny od „Głosy łącznie” w prawo mają być dostępne.",
      "Przewiń stronę w dół - nagłówek tabeli ma nadal przyklejać się pod paskiem u góry.",
      "Przewiń w bok przy przyklejonym nagłówku - nagłówek ma jechać razem z kolumnami.",
      "Wejdź na inną stronę, np. /o-nas - poziomego paska przewijania ma tam nie być.",
    ],
    link: "/eksploruj/tabela",
    area: "public",
  },
  {
    id: "drawer-bottom-on-phone",
    title: "Panel boczny od dołu na telefonie",
    description:
      "Na wąskim ekranie panel osoby wysuwa się od dołu i zajmuje prawie " +
      "całą wysokość, zamiast wciskać mapę i historię zatrudnienia w pasek " +
      "przy krawędzi.",
    steps: [
      "Na telefonie (albo w przeglądarce zwęź okno poniżej 960 px) wejdź na /eksploruj/tabela i kliknij wiersz z osobą.",
      "Sprawdź, że panel wjeżdża od dołu, ma zaokrąglone górne rogi i mieści mapę oraz historię zatrudnienia bez poziomego przewijania.",
      "Zamknij go krzyżykiem i kliknięciem w przyciemnione tło nad panelem.",
      "Rozszerz okno powyżej 960 px i kliknij wiersz - panel ma wrócić do prawej krawędzi.",
      "Obróć telefon na poziomo przy otwartym panelu - ma się przeskalować do nowej wysokości, a nie zostać za wysoki.",
    ],
    link: "/eksploruj/tabela",
    area: "public",
  },
  {
    id: "qa-changelog",
    title: "Lista zmian do sprawdzenia",
    description:
      "Ta strona. Każda nowa zmiana na stronie dostaje tu wpis z instrukcją, " +
      "co kliknąć, żeby ją zobaczyć. Zalogowany użytkownik oznacza, czy " +
      "działa, i zostawia uwagi.",
    steps: [
      "Otwórz QA z paska na górze - licznik pokazuje, ilu zmian Ty jeszcze nie sprawdziłeś.",
      "Rozwiń wpis i sprawdź, że kroki opisują to, co faktycznie widać.",
      "Kliknij „Działa” albo „Coś nie działa” i dopisz uwagę.",
      "Odśwież stronę - Twój wybór i uwaga mają się utrzymać.",
      "Przełącz filtr na „Wszystkie” - sprawdzony wpis ma zniknąć z listy „Do sprawdzenia”.",
      "Zaloguj się na drugie konto - ten sam wpis ma tam nadal czekać na sprawdzenie.",
    ],
    link: "/qa",
    area: "contributor",
  },
  {
    id: "person-places-map",
    title: "Mapa miejsc osoby w panelu bocznym",
    description:
      "Panel boczny osoby rysuje na mapie Polski województwa, w których " +
      "pracowała, zamiast wyliczać je tekstem.",
    steps: [
      "Wejdź na /eksploruj/tabela i kliknij wiersz z osobą.",
      "W panelu bocznym znajdź mapę i sprawdź, że podświetlone województwa zgadzają się z listą pracodawców.",
      "Kliknij osobę bez znanych miejsc pracy - mapy ma nie być zamiast pustej.",
    ],
    link: "/eksploruj/tabela",
    area: "public",
  },
  {
    id: "vote-label-under-pill",
    title: "Opis oceny pod pigułką, nie obok",
    description:
      "Etykieta oceny („Grube koryto”, „Ciekawe”) trafiła pod przycisk, żeby " +
      "nie rozpychała wiersza na wąskim ekranie.",
    steps: [
      "Otwórz stronę dowolnej osoby i najedź na ocenę.",
      "Sprawdź na telefonie (albo w wąskim oknie), że opis nie ucina sąsiednich elementów.",
    ],
    area: "public",
  },
  {
    id: "my-contributions",
    title: "Co się stało z moimi zgłoszeniami",
    description:
      "Profil pokazuje rewizje zgłoszone przez zalogowanego użytkownika wraz " +
      "z decyzją recenzenta.",
    steps: [
      "Zaloguj się i wejdź na /profil.",
      "Znajdź sekcję z własnymi rewizjami i sprawdź statusy (oczekuje / przyjęta / odrzucona).",
      "Kliknij rewizję - ma prowadzić do tego, czego dotyczy.",
    ],
    link: "/profil",
    area: "contributor",
  },
  {
    id: "reviewer-queue",
    title: "Jeden ekran do przeglądania kolejki rewizji",
    description:
      "Kolejka rewizji pokazuje różnicę, przycisk przyjęcia i odrzucenia w " +
      "jednym miejscu, razem z powodem odrzucenia.",
    steps: [
      "Jako admin wejdź na /admin/rewizje/kolejka.",
      "Sprawdź, że różnica wymienia tylko pola, które faktycznie się zmieniają.",
      "Odrzuć rewizję z powodem i sprawdź, że powód widać przy niej później.",
    ],
    link: "/admin/rewizje/kolejka",
    area: "admin",
  },
  {
    id: "cite-existing-relation",
    title: "Artykuł jako źródło istniejącej relacji",
    description:
      "Można wskazać artykuł jako źródło powiązania, które już jest w bazie, " +
      "bez zakładania go od nowa.",
    steps: [
      "Otwórz stronę artykułu i użyj przycisku dodania źródła do istniejącej relacji.",
      "Wybierz osobę i jej pracodawcę, których powiązanie już istnieje.",
      "Wróć na stronę osoby i sprawdź, że artykuł jest wymieniony przy tym zatrudnieniu.",
    ],
    area: "contributor",
  },
  {
    id: "person-search-by-city",
    title: "Szukanie osoby po mieście, w którym pracowała",
    description:
      "Wyszukiwarka osób dopasowuje też miasta pracodawców, nie tylko imię i " +
      "nazwisko.",
    steps: [
      "W wyszukiwarce na górze wpisz nazwę miasta, np. „Katowice”.",
      "Sprawdź, że wśród wyników są osoby zatrudnione w spółkach z tego miasta.",
      "Sprawdź, że szukanie po nazwisku nadal zwraca to co wcześniej.",
    ],
    area: "public",
  },
];

/** What a reader concluded about one entry. */
export type QaCheckStatus = "ok" | "issue";

/** One reader's verdict on one changelog entry.
 *
 * Stored in `qaChecks` under the id `${itemId}_${userUid}`, so a person has at
 * most one verdict per entry and the firestore rule can check ownership from
 * the document id alone - the same shape `votes` uses.
 */
export type QaCheck = {
  itemId: string;
  userUid: string;
  status: QaCheckStatus;
  /** What was wrong, or anything worth saying about a change that works. */
  feedback?: string;
  createdAt?: string;
  updatedAt?: string;
};

export function qaCheckId(itemId: string, userUid: string): string {
  return `${itemId}_${userUid}`;
}

/** Where an entry stands for one person.
 *
 * Verification is per reader, not per entry: an entry somebody else has been
 * through is still unchecked for everybody who has not looked at it, because
 * what QA is worth is a second pair of eyes. A verdict says only what its
 * author found; it never settles the entry for anyone else.
 */
export type QaItemState = "unchecked" | "ok" | "issue";

export function qaItemState(
  itemId: string,
  checks: readonly QaCheck[],
  userUid: string | undefined,
): QaItemState {
  if (!userUid) return "unchecked";
  const mine = checks.find(
    (check) => check.itemId === itemId && check.userUid === userUid,
  );
  return mine?.status ?? "unchecked";
}

export const qaStateConfig: Record<
  QaItemState,
  { title: string; color: string }
> = {
  unchecked: { title: "Do sprawdzenia", color: "grey" },
  ok: { title: "Sprawdzone", color: "success" },
  issue: { title: "Zgłoszony problem", color: "error" },
};

/** How many entries are in each state for this reader, for the badge on the
 * toolbar. */
export function qaStateCounts(
  items: readonly QaItem[],
  checks: readonly QaCheck[],
  userUid: string | undefined,
): Record<QaItemState, number> {
  const counts: Record<QaItemState, number> = {
    unchecked: 0,
    ok: 0,
    issue: 0,
  };
  for (const item of items) counts[qaItemState(item.id, checks, userUid)] += 1;
  return counts;
}

/** Whether anybody other than `userUid` reported a problem with an entry.
 *
 * Someone else's report does not decide this reader's verdict, but it is worth
 * knowing before they start: it says what to look for. */
export function qaReportedByOthers(
  itemId: string,
  checks: readonly QaCheck[],
  userUid: string | undefined,
): boolean {
  return checks.some(
    (check) =>
      check.itemId === itemId &&
      check.status === "issue" &&
      check.userUid !== userUid,
  );
}

/** How a verdict reads in prose - on a card in Slack, in the admin queue, and
 * under "Co napisali inni". */
export const qaStatusLabels: Record<QaCheckStatus, string> = {
  ok: "Działa",
  issue: "Coś nie działa",
};

/** Whether a verdict is worth putting in front of the team, and not just
 * recording as this reader's own tick.
 *
 * Everything somebody writes on /qa goes through the same intake as the "Zgłoś"
 * button - the same endpoint, the same Slack channel, the same queue - so what
 * decides is whether there is anything to tell. A plain "działa" with nothing
 * written is a checkbox, and re-saving the same verdict with the same words is
 * not news either: both would arrive as noise in a channel whose value is that
 * everything in it deserves reading.
 */
export function qaVerdictIsReportable(
  status: QaCheckStatus,
  note: string,
  previous: QaCheck | null,
): boolean {
  const text = note.trim();
  if (status === "ok" && !text) return false;
  if (
    previous?.status === status &&
    (previous.feedback ?? "").trim() === text
  ) {
    return false;
  }
  return true;
}

/** What the report says.
 *
 * The entry and the verdict travel in `FeedbackContext.qa`, so this is the
 * checker's own words - and a stand-in when a problem was reported without
 * any, because a report with an empty body is rejected by the API and losing
 * it would be worse than forwarding a bare "something is wrong here". An "ok"
 * never reaches this without a note; `qaVerdictIsReportable` stops it first.
 */
export function qaFeedbackMessage(note: string): string {
  return note.trim() || "Zgłoszono problem bez opisu.";
}

/** The report kind a verdict files as.
 *
 * A problem is a bug; a change that works but drew a comment is somebody
 * saying how it could be better, which is what `idea` already means. Nothing
 * about the QA origin is lost either way - `context.qa` carries it.
 */
export function qaFeedbackKind(status: QaCheckStatus): "bug" | "idea" {
  return status === "issue" ? "bug" : "idea";
}
