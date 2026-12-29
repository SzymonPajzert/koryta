# Kolumny benchmarku — jak je zbiera skrypt

Jedna linia = **jedna sprawa osoby**: strona, w momencie gdy zapadła decyzja
(opublikowana, wstrzymana, odrzucona). Osoba, której decyzja nigdy nie zapadła w
okresie obserwacji, nie ma wiersza.

Kolumny „as-of" czytane są **ze snapshotu z dnia decyzji albo wcześniejszego**,
nigdy z dzisiejszej bazy. Starzenie się cech nie szkodzi — wiersz może wiedzieć
o osobie mniej, niż wiedziała baza, ale nie może wiedzieć więcej.

Jeśli osoba ma więcej niż jedną decyzję, domyślnie bierzemy **pierwszą**.

## Z czego czytamy

Prawie wszystko jest już policzone na węźle, w polu `nodes.stats`. Dlatego
pobieramy tylko trzy rzeczy:

| zbiór | po co |
|---|---|
| `nodes` | osoba, jej pola i gotowe podsumowanie `stats` |
| `audit` | decyzja: kto, kiedy, jaka |
| `declarationCandidacies`, `declarationPublications` | kanał oświadczeń |

`edges`, `votes`, `extractions` i `notes` **nie są potrzebne** — ich treść jest
zsumowana w `stats`. To spadek z ~315 tys. dokumentów na snapshot do ~40 tys.,
czyli z ~7 minut do ~1 minuty.

Czego przy tym nie widzimy, opisane jest przy sekcjach 5–7.

---

## 1. Identyfikacja i czas

| kolumna | skąd | opis |
|---|---|---|
| `person_id` | `nodes.id` | Identyfikator węzła osoby na koryta.pl. Klucz, po którym łączymy krawędzie, głosy, fakty i `audit`. |
| `person_type` | `nodes.type` | Zawsze `person`. `nodes` trzyma też firmy, artykuły i regiony, więc bez tego filtra wiersze byłyby o wszystkim. |
| `full_name` | `nodes.name` | Nazwa w dniu decyzji. Może różnić się od dzisiejszej — dlatego „as-of", nie z teraz. |
| `birth_date` | `nodes.birthDate` | Data urodzenia (63,8%). Rozróżnia imienników o tej samej nazwie. |
| `snapshot_date` | nazwa eksportu | Dzień, z którego odczytano wiersz. Provenance. |
| `first_seen` | różnice snapshotów | Pierwszy dzień, w którym osoba pojawiła się w jakimkolwiek snapshocie. Punkt zero dla czasu. |
| `merged_into` | `nodes.merged_into` | Id strony, do której tę scalono (0,4%). Niepuste = grobowiec, nie osoba; nic nie wolno do niej dopinać. |
| `deleted` | `nodes.deleted` | Czy strona usunięta (0,4%). |
| `delete_reason` | `nodes.delete_reason` | Powód usunięcia (0,4%). Wprost mówi, czy to „duplikat", „scalenie", czy decyzja merytoryczna. |

## 2. Etykieta — co się stało

| kolumna | skąd | opis |
|---|---|---|
| `decision` | `audit.action` | `publish` / `approve` / `reject` / `delete` / `merge` / `unpublish` / `split`. Rdzeń benchmarku. |
| `decision_at` | `audit.at` | Kiedy zapadła (jest w 100% wpisów). |
| `decision_by` | `audit.user` | Kto ją podjął. Zarazem kanał — patrz sekcja 3. |
| `decision_collection` | `audit.collection` | Czy dotyczy `nodes` (osoba), czy `edges` (powiązanie). |
| `days_to_decision` | wyliczane | `decision_at − first_seen`, w dniach. |
| `was_public` | `nodes`, regułą `was_public` | Czy strona była publiczna **po** decyzji. Reguła: `deleted` → nie; inaczej `published`, a przed 2026-07-22 `revision_id`. |
| `published_field` | `nodes.published` | Surowe pole strony (100%). |

## 3. Kanał — jak i przez kogo

| kolumna | skąd | opis |
|---|---|---|
| `channel` | `audit.user` | `ekspert` (konto `of0B...`, 69%), `automat` (`pipeline-declarations`, 26%), `pipeline` (0,5%), `migracja` (reszta — **do odfiltrowania**). |
| `channel_auto` | `declarationPublications.autoPublished` | Publikacja automatem (2 306 wpisów). |
| `channel_hand` | `declarationPublications.handPublished` | Publikacja ręczna (53). |
| `channel_pressed_by` | `audit.pressed_by` / `declarationPublications.pressedBy` | Kto nacisnął publikację. |
| `channel_reason` | `audit.reason` / `declarationPublications.reason` | Uzasadnienie decyzji, gdy zapisane. |
| `held_at` | `declarationPublications.heldAt` | Czy i kiedy wstrzymano publikację (761). |

> **Uwaga.** Konta zaczynające się od `migration:` to porządki, nie decyzje.
> Trzeba je wykluczyć, bo inaczej `delete` i `merge` zawyżają wynik.

## 4. Cechy as-of — osoba

Wszystko czytane z węzła **w dniu decyzji**, nie dzisiaj.

| kolumna | skąd | opis |
|---|---|---|
| `parties` | `nodes.parties` | Partie przypisane do osoby (65,1%). |
| `n_parties` | wyliczane | Liczba partii. |
| `teryt_wojewodztwo` | `nodes.teryt` | Województwa (kody TERYT). |
| `has_wikipedia` | `nodes.wikipedia` | Czy jest link do Wikipedii (6,4%). |
| `has_birth_date` | `nodes.birthDate` | Czy podano datę urodzenia. |
| `has_rejestrio` | `nodes.rejestrIo` | Czy jest profil w rejestr.io (55,3%). |
| `has_content` | `nodes.content` | Czy strona ma treść (3,5%). |
| `has_krs` | `nodes.krsNumber` | Czy podano numer KRS (28,4%). |
| `is_public_flag` | `nodes.isPublic` | Flaga publiczności (28,5%), liczona inaczej niż `was_public`. |

## 5. Cechy as-of — powiązania

Wszystko z `nodes.stats.edges.all`. Nie pobieramy `edges`.

| kolumna | skąd | opis |
|---|---|---|
| `experience_months` | `stats.edges.all.experienceMonths` | Łączny staż w miesiącach. |
| `latest_employment_start` | `stats.edges.all.latestEmploymentStart` | Data ostatniego zatrudnienia. |
| `currently_employed` | `stats.edges.all.currentlyEmployed` | Czy obecnie pracuje. |
| `n_linked_nodes` | `len(stats.edges.all.targetNodeIds)` | Do ilu węzłów jest powiązana. |
| `n_current_employers` | `len(currentlyEmployedTargetNodeIds)` | Ile obecnych miejsc pracy. |
| `n_seats` | `len(stats.edges.all.seatNodeIds)` | Ile miejsc w organach. |
| `n_elections` | `len(stats.edges.all.elections)` | Ile kandydatur. |

> **Czego nie widzimy.** `stats` daje sumy, nie rozbicie po typie krawędzi.
> Nie odróżnimy `employs` od `owns` ani `mentions`. Jeśli to potrzebne, trzeba
> pobrać `edges` (157 tys. dokumentów na snapshot — najdroższa pozycja).

## 6. Cechy as-of — fakty i notatki

Z `stats`, bez pobierania `extractions` i `notes`.

| kolumna | skąd | opis |
|---|---|---|
| `n_facts` | `stats.factsCount` | Ile faktów dopasowano do osoby. |
| `n_notes` | `stats.notesCount` | Ile notatek na stronie. |

> **Czego nie widzimy.** Ile **różnych artykułów** stoi za faktami, ani jakich
> typów. Jeden artykuł to jedno źródło — przy fraud detection to może mieć
> znaczenie. Wtedy trzeba pobrać `extractions` (29 tys.).

## 7. Cechy as-of — głosy

Z `stats.votes`, bez pobierania `votes`.

| kolumna | skąd | opis |
|---|---|---|
| `votes_interesting` | `stats.votes.interesting` | Ocena „ciekawa". |
| `votes_quality` | `stats.votes.quality` | Ocena „jakość". |
| `human_voted` | `stats.votes.humanVoted` | Czy głosował człowiek. |
| `n_model_votes` | `sum(stats.votes.models.values())` | Ile głosów oddali modele. |
| `model_votes` | `stats.votes.models` | Rozbicie na modele (`pipeline`, `pipeline-capture`, `pipeline-succession`). |

> **Czego nie widzimy.** Kierunku głosów ludzi — jest tylko prawda/fałsz
> „głosował". Jeśli negatyw D1 (ludzie nie chcieli tej osoby) ma być kolumną,
> `votes` trzeba pobrać (89 tys.). To jedyne miejsce, gdzie wciąż nie wiem.

## 8. Cechy as-of — grupowanie i kolejka

| kolumna | skąd | opis |
|---|---|---|
| `node_group_size` | `stats.nodeGroupSize` | Ile stron reprezentuje tę samą osobę. Duża liczba = duplikaty albo imiennicy, czyli wprost sygnał fraudu. |
| `queue_tier` | `stats.queueTier` | Priorytet w kolejce moderacji. **Do sprawdzenia**, czy nie jest liczony po decyzji. |
| `search_where` | `stats.searchLine.all.where` | Miejscowość, z której osoba została znaleziona. |
| `search_what` | `stats.searchLine.all.what` | Kontekst, przy którym została znaleziona. |

## 9. Fraud — to, co chcemy przewidywać

Sygnały, że wpis okazał się fałszywy. To etykieta, nie cecha — czytana z danych
**po** decyzji.

| kolumna | skąd | opis |
|---|---|---|
| `later_deleted` | `nodes.deleted` w późniejszym snapshocie | Czy stronę usunięto po publikacji. |
| `later_merged` | `nodes.merged_into` | Czy scalono z inną (duplikat). |
| `declaration_status` | `declarationCandidacies.status` | `found` / `not_found` / `unconfirmed`. `not_found` = osoby nie ma na stronie BIP. |
| `declaration_reason` | `declarationCandidacies.reason` | `not_listed`, `unnamed`, `unreachable`, `no_declarations`, ... |
| `declaration_outcome` | `declarationExtracts.outcome` | Co zrobiono z wyciągiem z oświadczenia. |

> **Uwaga.** `n_removed_candidacies` (kandydatury usunięte jako „to ktoś inny")
> liczyliśmy z `edges`, których już nie pobieramy. Da się je odtworzyć z różnic
> `stats.edges.all.elections` między dniami, ale to osobna robota.

## 10. Pochodzenie wiersza

| kolumna | opis |
|---|---|
| `source_files` | Które pliki snapshotu weszły w wiersz. |
| `script_version` | Wersja skryptu — żeby zamrożony benchmark był odtwarzalny. |

---

## Pola, które są etykietą — nie wolno ich użyć jako cechy

Siedzą w `stats` i wyglądają jak cechy, ale mówią odpowiedź:

- **`stats.isApproved`** — to jest decyzja o zatwierdzeniu.
- **`stats.edges.approved`** — drzewo krawędzi liczone dopiero po zatwierdzeniu
  (u niezatwierdzonej osoby jest samo zero).
- **`stats.queueTier`** — do sprawdzenia, czy nie jest ustawiany po decyzji.

To samo dotyczy `nodes.published` i `nodes.revision_id` — używamy ich do
**zbudowania** etykiety, nie jako wejścia modelu.

## Czego świadomie nie zbieramy

- **`nodes.publishedDate`** (2,1%) i **`nodes.date`** (1,1%) — zbyt rzadkie;
  datę decyzji bierzemy z `audit`.
- **`declarationLinks`** — tego eksportu nie ma, a nic go nie czyta.
- **KRS, firmy, pełny profil** — bierzemy z obecnych kolekcji, nie ze snapshotu.
  Kopie służą tylko decyzjom i cechom z dnia.
