"""Which PKW candidacies a decision, or a table's row, is about.

Person first: the candidates a voivodeship's councils had at the term's
election are looked up in the text by surname, then confirmed by a first name
close by and by the council's own name in the text („Rady Miejskiej w
Busku-Zdroju” for a candidacy in Busko-Zdrój). Names are compared folded and
ending by ending (`scrapers.kbw.text.same_word`), so a genitive, a dative and
an OCR'd scan without diacritics all find the nominative PKW wrote.
"""

import re
from collections import defaultdict
from collections.abc import Iterable, Iterator, Mapping
from dataclasses import dataclass, field, replace
from datetime import date

from scrapers.kbw.decisions import role_at
from scrapers.kbw.text import fold, same_word
from util.polish import MONTH_NUMBER_GENITIVE

_MONTHS = frozenset(fold(month) for month in MONTH_NUMBER_GENITIVE)
#: The words a committee's name follows, and how far a person's name in it
#: may reach: „Komitet Wyborczy Wyborców Nasza Gmina Jana Kowalskiego”.
_COMMITTEE = frozenset({"komitet", "komitetu", "kww", "kw", "kkw"})
_COMMITTEE_REACH = 5
#: The word a councillor's own name follows, right after a committee's too.
_TITLES = frozenset({"pan", "pana", "panu", "pani", "pania"})
#: Who signs a council's resolution: „Przewodniczący Rady Miejskiej w Końskich
#: Jan Kowalski”; and how far a signature may stand from the words it follows.
_SIGNS = ("przewodniczacy", "przewodniczaca", "wiceprzewodnicz")
_SIGNED_REACH = 10

#: The general local elections, by year, and the day each was held: a decision
#: belongs to the last one before it.
ELECTION_DAYS: dict[int, date] = {
    2014: date(2014, 11, 16),
    2018: date(2018, 10, 21),
    2024: date(2024, 4, 7),
}

#: The last day of the term each of them opened: four years from the vote, and
#: the one of 2018 by statute (Dz.U. 2022 poz. 2418). The last one's runs.
TERM_ENDS: dict[int, date] = {
    2014: date(2018, 11, 16),
    2018: date(2024, 4, 30),
}

#: The offices a change of composition can be about: the councils' seats, and
#: the mayors', whose mandate ends the same way.
OFFICES = frozenset(
    {
        "Rada gminy",
        "Rada miasta",
        "Rada powiatu",
        "Rada dzielnicy",
        "Sejmik",
        "Wójt",
        "Burmistrz",
        "Prezydent",
    }
)
COUNCILS = OFFICES - {"Wójt", "Burmistrz", "Prezydent"}

#: How many words from a surname its first name may stand.
_NAME_REACH = 3
#: The words a council's own name follows, and how far: „Rady Miejskiej w …”. A place
#: elsewhere can be the komisarz's town or a court's.
_COUNCIL = frozenset({"rada", "rady", "rade", "radzie"})
_COUNCIL_REACH = 7
_TOKEN = re.compile(r"[a-z0-9]+")


def term_year(day: date | None, section: int) -> int:
    """The general election a decision of `day` belongs to: the last one before it.
    The section KBW keeps it in tells where the day is not known, and in April 2024,
    when the term of 2018 still ran beside the new one."""
    if day is None or (
        section == 2018 and ELECTION_DAYS[2024] <= day <= TERM_ENDS[2018]
    ):
        return section
    years = [year for year, held in ELECTION_DAYS.items() if held <= day]
    return max(years) if years else section


@dataclass(frozen=True)
class Candidacy:
    """One row of PeoplePKW: a person standing for one seat in one election."""

    pkw_name: str
    first_name: str
    last_name: str
    election_year: int
    teryt: str
    office: str
    won: bool | None
    committee: str | None

    @property
    def key(self) -> tuple[str, int, str, str, str]:
        return (
            self.pkw_name,
            self.election_year,
            self.teryt,
            self.office,
            self.committee or "",
        )

    @property
    def surname_words(self) -> list[str]:
        return fold(self.last_name).split()

    @property
    def first_word(self) -> str:
        words = fold(self.first_name).split()
        return words[0] if words else ""


#: The city a powiat's council sits in where it is a powiat of its own, and no gmina
#: of the first bears its name: „Rada Powiatu w Kielcach”.
_POWIAT_SEATS = {
    "0206": "Jelenia Góra", "0209": "Legnica", "0221": "Wałbrzych",
    "0223": "Wrocław", "0403": "Bydgoszcz", "0415": "Toruń", "0609": "Lublin",
    "0801": "Gorzów Wielkopolski", "0809": "Zielona Góra", "1006": "Łódź",
    "1010": "Piotrków Trybunalski", "1206": "Kraków", "1210": "Nowy Sącz",
    "1415": "Ostrołęka", "1419": "Płock", "1425": "Radom", "1609": "Opole",
    "1807": "Krosno", "1816": "Rzeszów", "1820": "Tarnobrzeg", "2002": "Białystok",
    "2212": "Słupsk", "2402": "Bielsko-Biała", "2404": "Częstochowa",
    "2405": "Gliwice", "2412": "Rybnik", "2604": "Kielce", "2814": "Olsztyn",
    "3007": "Kalisz", "3010": "Konin", "3013": "Leszno", "3021": "Poznań",
    "3209": "Koszalin",
}  # fmt: skip


@dataclass
class Places:
    """The names a council goes by in the text, from TERC: a gmina's or a
    Warsaw dzielnica's own name, a powiat's adjective and the gminas in it
    („Rada Powiatu w Policach”), the voivodeship's adjective for a sejmik."""

    gmina_names: Mapping[str, str]
    powiat_names: Mapping[str, str]
    woj_names: Mapping[str, str]
    _powiat_gminas: dict[str, list[str]] = field(default_factory=dict)

    def __post_init__(self) -> None:
        by_powiat: dict[str, list[str]] = defaultdict(list)
        for code, name in self.gmina_names.items():
            by_powiat[code[:4]].append(name)
        self._powiat_gminas = dict(by_powiat)

    def names(self, teryt: str, office: str) -> list[str]:
        if office == "Sejmik" or teryt.endswith("0000"):
            return [self.woj_names.get(teryt[:2], "")]
        if office == "Rada powiatu" or teryt.endswith("00"):
            return [
                self.powiat_names.get(teryt[:4], ""),
                _POWIAT_SEATS.get(teryt[:4], ""),
                *self._powiat_gminas.get(teryt[:4], []),
            ]
        return [self.gmina_names.get(teryt[:6], "")]


#: How a place's last consonant changes before the locative's „-e”: Góra, w Górze;
#: Żmigród, w Żmigrodzie; Bardo, w Bardzie; and before an „-a” alone: Łęka, w Łęce.
_LOCATIVE = {"d": "dzi", "t": "ci", "r": "rz"}
_LOCATIVE_A = {"k": "c", "g": "dz", "ch": "sz"}


def _place_forms(word: str) -> list[str]:
    """A place's word, and its forms that `same_word` does not know: a soft ending,
    Toruń, Torunia, w Toruniu; and a locative that changes a consonant."""
    if word == "miasto":
        return [word, "miescie"]
    forms = [word, word + "ia", word + "iu"]
    stem = word[:-1] if word[-1] in "ao" else word
    changes = _LOCATIVE | _LOCATIVE_A if word.endswith("a") else _LOCATIVE
    for consonant, changed in changes.items():
        if stem.endswith(consonant):
            forms.append(stem.removesuffix(consonant) + changed + "e")
    return forms


def _mentions(tokens: list[str], name: str) -> bool:
    """Whether every word of a place's name stands in the text, in any case."""
    # TERC's „Dobra (Szczecińska)” is „Rada Gminy Dobra”.
    wanted = [word for word in fold(name.partition(" (")[0]).split() if len(word) >= 3]
    if not wanted:
        return False
    return all(
        any(same_word(token, form) for token in tokens for form in _place_forms(word))
        for word in wanted
    )


def _placed(names: list[str], tokens: list[str]) -> int:
    """2 where the text names the council by one of `names` after „Rady …”, 1 where
    the name stands only elsewhere, 0 where it does not."""
    councils = (
        tokens[i + 1 : i + 1 + _COUNCIL_REACH]
        for i, word in enumerate(tokens)
        if word in _COUNCIL or word.startswith("sejmik")
    )
    if any(_mentions(words, name) for words in councils for name in names):
        return 2
    return int(any(_mentions(tokens, name) for name in names))


def _names_there(candidacy: Candidacy, around: list[str]) -> int:
    """How many of the candidate's names stand `around`, less those that do not."""
    names = fold(candidacy.pkw_name).split()
    there = sum(any(same_word(word, name) for word in around) for name in names)
    return 2 * there - len(names)


@dataclass(frozen=True)
class Hit:
    candidacy: Candidacy
    #: Where the name starts in the folded text.
    position: int
    #: How well the text fits the candidacy: `_placed`, then `_names_there`.
    fit: tuple[int, int]


_RAW = re.compile(r"(\w+)|([,.;:|()])")


def _stops(text: str, count: int) -> set[int]:
    """The folded words a comma, a full stop, a colon or a cell's edge comes
    right before, by their index in `fold(text).split()`."""
    stops: set[int] = set()
    seen = 0
    for match in _RAW.finditer(text):
        if match.group(1):
            seen += len(fold(match.group(1)).split())
        else:
            stops.add(seen)
    return stops if seen == count else set()


def _in_committees(tokens: list[str], stops: set[int]) -> Iterator[int]:
    """The words of the committees' names, by their index: „KWW Jana Kowalskiego”
    is no Jan Kowalski. After a comma, a full stop or „Pan” somebody's own begins,
    but not after the „,,” a scan has for the quote that opens one."""
    for i, word in enumerate(tokens):
        # Voters' committees alone are named after people; a scan joins their words.
        voters = [
            k for k in range(i, min(i + 3, len(tokens))) if "wyborcow" in tokens[k]
        ]
        if word.startswith("komitet") and voters:
            start = voters[0] + 1
        elif word in _COMMITTEE or word.startswith("kww"):
            start = i + 1
        else:
            continue
        for j in range(start, min(len(tokens), start + _COMMITTEE_REACH)):
            if (j in stops and j > start) or tokens[j] in _TITLES:
                break
            yield j


def _in_signatures(tokens: list[str]) -> Iterator[int]:
    """The words of whoever signs a paper, by their index: after a chairman's title,
    after „podpisany przez”, and after an act's last clause, „wchodzi w życie z dniem
    podjęcia”, whose title a scan can lose."""
    for i, word in enumerate(tokens):
        closes = word.endswith(("podjecia", "podpisania")) and "zycie" in "".join(
            tokens[max(0, i - 4) : i + 1]
        )
        signed = word == "przez" and tokens[max(0, i - 1)].startswith("podpisan")
        if closes or signed or word.startswith(_SIGNS):
            yield from range(i + 1, i + 1 + _SIGNED_REACH)


class Pool:
    """A voivodeship's local candidacies of the three elections, by the first
    three letters of each word of the surname."""

    def __init__(self, candidacies: Iterable[Candidacy]) -> None:
        self._by_key: dict[tuple[str, str], list[Candidacy]] = defaultdict(list)
        self._given: dict[tuple[str, str], set[str]] = defaultdict(set)
        names: set[str] = set()
        for candidacy in candidacies:
            if candidacy.office not in OFFICES or not candidacy.surname_words:
                continue
            head = candidacy.surname_words[0][:3]
            if len(head) == 3:
                self._by_key[(candidacy.teryt[:2], head)].append(candidacy)
                first = candidacy.first_word
                self._given[(candidacy.teryt[:2], first[:2])].add(first)
                names.update(fold(candidacy.first_name).split())
                names.update(candidacy.surname_words)
        #: Every word of every first name and surname, and each candidate's
        #: first name: never boilerplate.
        self.names = frozenset(names)
        self.given = frozenset().union(*self._given.values())

    def _others_name(self, word: str, candidacy: Candidacy) -> bool:
        """Whether a word is a first name of the voivodeship's candidates, and none
        of this one's: „Rafael Ryszard ROKOSZ” is no Ryszard, but „ROKOSZ Jan Ryszard”
        is the Ryszard Jan PKW has."""
        given = self._given.get((candidacy.teryt[:2], word[:2]), ())
        return any(same_word(word, name) for name in given) and not any(
            same_word(word, own) for own in fold(candidacy.pkw_name).split()
        )

    def named(
        self,
        text: str,
        woj: str,
        years: Iterable[int],
        places: Places,
        offices: frozenset[str] = OFFICES,
        common: frozenset[str] = frozenset(),
    ) -> list[Hit]:
        """The candidacies of `woj` in `years` whose person the text names.

        A word of `common` (`boilerplate`) stands for no name: „Wojewodzie”
        is the voivode the decision goes to, not a candidate so named."""
        folded = fold(text)
        found = [(m.group(0), m.start()) for m in _TOKEN.finditer(folded)]
        tokens = [word for word, _ in found]
        # „13 maja 2023”: a month, not Maja.
        silent = {
            i
            for i, word in enumerate(tokens)
            if word in common or (word in _MONTHS and i and tokens[i - 1].isdigit())
        }
        stops = _stops(text, len(tokens))
        silent.update(_in_committees(tokens, stops), _in_signatures(tokens))
        wanted_years = set(years)
        hits: dict[tuple, Hit] = {}
        for index, (word, position) in enumerate(found):
            if len(word) < 3 or word.isdigit() or index in silent:
                continue
            for candidacy in self._by_key.get((woj, word[:3]), ()):
                if (
                    candidacy.election_year not in wanted_years
                    or candidacy.office not in offices
                ):
                    continue
                parts = candidacy.surname_words
                if not all(
                    index + k < len(tokens) and same_word(tokens[index + k], part)
                    for k, part in enumerate(parts)
                ):
                    continue
                first = candidacy.first_word
                before = range(max(0, index - _NAME_REACH), index)
                after = range(
                    index + len(parts),
                    min(len(tokens), index + len(parts) + _NAME_REACH),
                )
                # A name right after somebody else's first name is a middle one.
                near = [
                    i
                    for i in (*before, *after)
                    if i not in silent
                    and same_word(tokens[i], first)
                    and not (
                        i
                        and i not in stops
                        and i - 1 not in silent
                        and self._others_name(tokens[i - 1], candidacy)
                    )
                ]
                if not first or not near:
                    continue
                start = min(found[near[0]][1], position)
                around = tokens[
                    max(0, index - _NAME_REACH) : index + len(parts) + _NAME_REACH
                ]
                fit = (
                    _placed(places.names(candidacy.teryt, candidacy.office), tokens),
                    _names_there(candidacy, around),
                )
                known = hits.get(candidacy.key)
                if known is None:
                    hits[candidacy.key] = Hit(candidacy, start, fit)
                elif fit > known.fit:
                    hits[candidacy.key] = replace(known, fit=fit)
        return list(hits.values())


def _half_of(hit: Hit, other: Hit) -> bool:
    """Whether the name read is half of the other's double surname, „Maria
    Kwiatek-Róża” as a Maria Kwiatek."""
    return (
        set(hit.candidacy.surname_words) < set(other.candidacy.surname_words)
        and hit.candidacy.first_word == other.candidacy.first_word
        and abs(hit.position - other.position) < 30
    )


def settle(hits: list[Hit], won: bool | None = None) -> list[Hit]:
    """The hits the text pins down: per person, the one candidacy it fits best
    (`Hit.fit`) of those whose council it names too. A name with no council
    beside it, or that fits two namesakes alike, pins nothing down; but of two in
    one council, the one PKW has as `won`: a mandate that ended was won, and a
    seat taken over was not."""
    by_person: dict[tuple[str, str], list[Hit]] = defaultdict(list)
    for hit in hits:
        if not any(_half_of(hit, other) for other in hits):
            person = (fold(hit.candidacy.last_name), hit.candidacy.first_word)
            by_person[person].append(hit)
    kept = []
    for group in by_person.values():
        best = max(hit.fit for hit in group)
        fitting = [hit for hit in group if hit.fit == best]
        if won is not None and len({hit.candidacy.teryt for hit in fitting}) == 1:
            fitting = [hit for hit in fitting if hit.candidacy.won is won] or fitting
        if best[0] and len(fitting) == 1:
            kept.append(fitting[0])
    return kept


def boilerplate(
    texts: Iterable[str],
    names: frozenset[str] = frozenset(),
    given: frozenset[str] = frozenset(),
    share: float = 0.03,
    least: int = 20,
) -> frozenset[str]:
    """The words more than `share` of the texts use, and at least `least` of
    them: the decisions' own vocabulary, which no name is read from. Not one of
    `names`, nor one of `given` in another case: Piotr is in as many decisions
    as „postanowienie”, and „Piotra” in one of eighteen."""
    counts: dict[str, int] = defaultdict(int)
    total = 0
    for text in texts:
        total += 1
        for word in set(_TOKEN.findall(fold(text))):
            counts[word] += 1
    floor = max(least, share * total)
    return frozenset(
        word
        for word, n in counts.items()
        if n >= floor
        and word not in names
        and not any(same_word(word, name) for name in given)
    )


def roles(
    text: str, hits: list[Hit], *, ended: bool, took_over: bool
) -> list[tuple[Hit, str]]:
    """Each hit with the side of the change it stands on.

    A decision that only states an end puts everybody it names on the leaving
    side. Otherwise the words before each name decide (`role_at`), and where
    they do not, or put two people on one side, the election: the winner is who
    left, the candidate who lost is who came in from the list."""
    if ended and not took_over:
        return [(hit, "ended") for hit in hits]
    folded = fold(text)
    out = []
    for hit in hits:
        role = role_at(folded, hit.position)
        out.append((hit, role or by_vote(hit)))
    one_side = len(hits) == 2 and len({role for _, role in out}) == 1
    if one_side and {hit.candidacy.won for hit in hits} == {True, False}:
        return [(hit, by_vote(hit)) for hit in hits]
    return out


def by_vote(hit: Hit) -> str:
    return "ended" if hit.candidacy.won else "took_over"
