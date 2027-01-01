"""Telling a person's oświadczenie majątkowe from the rest of a BIP page.

A BIP rarely puts the name in the file's address (47% of the declarations
found in the 10-22 crawl did, all on one half of the sites and none on the
other), so a link is matched by what a reader sees: its label, the table row or
list item it stands in, the heading above it, and the page's title (see
``scrapers.common.links.LinkContext``). Names are compared as stems on folded
text, so "radnego Jana Kowalskiego" finds Jan Kowalski and "Kowalskiej" finds
Kowalska.

Pure functions; the crawler's people mode (``jobs.bip_crawler.people``) walks
the pages and downloads what these pick.
"""

from __future__ import annotations

import functools
import re
import unicodedata
from collections import Counter
from collections.abc import Callable, Container, Iterable
from dataclasses import dataclass

from entities.util import decode_url
from scrapers.bip.classify import host_of, is_document_url, normalize_url, path_of
from scrapers.common.links import LinkContext

# On folded text: lower case, ASCII, words separated by single spaces.
#: Not "doświadczenie" (experience, on every job advert) nor "poświadczenie":
#: Brzostek's sitemap seeded three requests for public information "...dla
#: kobiet doświadczających przemocy" as declaration pages (11-13).
DECLARATION = re.compile(r"(?<![dp])oswiadcz")
ASSETS = re.compile(r"majatk")
#: A file's own label dating it the way a declaration is dated, "wg stanu na
#: 31.12.2025 r.": Tarnów's person base files each councillor's as "Grażyna
#: Barwacz - wg stanu na 31.12.2025 r." under "Baza osób", nothing around them
#: saying declaration (11-05). Only beside the seeker's name in that label.
STATED_AS_OF = re.compile(r"(?:^| )(?:wg|wedlug) stanu na")
OFFICE = re.compile(
    r"(?:^| )(?:rad[ay]|radn\w*|sejmik\w*|wojt\w*|burmistrz\w*|prezydent\w*|starost\w*|"
    r"zarzad\w*|marszal\w*|kadencj\w*)"
)
#: Sections that never hold declarations but eat a unit's page budget; and a
#: request for public information, whatever it asks about, or a list of
#: property appraisers ("rzeczoznawcy majątkowi"): Brzostek's FOIA requests
#: sit under "... podlegających składaniu oświadczenia majątkowego", and the
#: walk read ~80 of them (11-13).
#: A request for public information, and the office's answer to it.
PUBLIC_INFORMATION = re.compile(r"udostepnieni[a-z]* informacji publicznej")
NEGATIVE = re.compile(
    r"przetarg|zamowien|ogloszen|nabor|kariera|uchwal|protokol|budzet|podatk|zarzadzeni|"
    r"ochron|odpad|zezwolen|konkurs|petycj|skarg|rodo|dostepnos|kontakt|ankiet|wybor|"
    r"rekrutac|planowan|zagospodarow|inwestycj|dotacj|sprawozdan|interpelac|aktualnosc|"
    r"rzeczoznawc|" + PUBLIC_INFORMATION.pattern
)
#: A declaration-like file that is a blank form or guidance, not anybody's;
#: or nobody's asset declaration: a GDPR clause for those who file them, a
#: lustration or de minimis statement, the site's easy-to-read and
#: accessibility texts, which a page titled with a seeker lent them (10-31);
#: or a letter explaining one ("Wyjaśnienia do oświadczenia majątkowego"),
#: which took slots of Czeladź's, Brzeziny's and Łowicz's councillors (11-13);
#: or a statement of civil-law contracts or of management control, a reply to
#: an interpellation, the privacy policy, or the page's own print.
#: Głogów's "RODO oświadczenia majątkowe.docx", "Poradnik, jak prawidłowo
#: wypełnić oświadczenie majątkowe?" and "OŚWIADCZENIE MAJĄTKOWE
#: szablon.doc" went to three councillors as unnamed declarations (11-13).
BLANK_FORM = re.compile(
    r"wzor|druk|formularz|instrukcj|zasad|informacj|objasnien|rozporzadzen|ustaw|"
    r"klauzul|przetwarzan\w* danych|lustrac|de minimis|pomoc\w* publiczn|"
    r"konflikt\w* interes|latw\w* do czytania|dostepnosc|cookie|"
    r"polity[kc]\w* ?prywatn|umow\w* cywilno ?prawn|kontrol\w* zarzadcz|interpelac|"
    r"wyjasnien|szablon|poradnik|generuj pdf|(?:^| )rodo(?= |$)"
)
#: A Word file, by its raw label and name: one that names nobody is a form to
#: fill in or no declaration at all, as 87 of the 88 the crawl had stored were
#: (2027-01-01). Not a scanner's "DOC010124.pdf".
WORD_FILE = re.compile(
    r"^(?!.*pdf).*(?<![a-z0-9])(?:docx?|odt|rtf)(?![a-z0-9=])", re.I | re.S
)
#: A letter explaining a declaration, said by the row or heading that names its
#: writer, or by a link to it: Iłża's dokument 1090, "Wyjaśnienia do
#: oświadczenia majątkowego - Józef Skrobisz", labels its file "122 kB" (11-13).
EXPLANATION = re.compile(r"(?:^| )wyjasnien[a-z]*(?: [a-z0-9]+){0,3} oswiadcz")
#: A page or a row of blank forms, folded: "Wzory oświadczeń majątkowych",
#: "Druki do pobrania", "Formularz - oświadczenie majątkowe radnego". Narrower
#: than BLANK_FORM, whose "informacja" or "ustawa" a declarations page's own
#: heading can say; and not "druku", as any page's "wersja do druku" says.
FORMS = re.compile(r"(?:^| )(?:wzor(?:y|u|ow|em)?|formularz\w*|druk(?:i|ow)?)(?= |$)")
#: A list of the people who must file, folded: Łódź's "Lista osób zobowiązanych
#: do składania oświadczeń majątkowych", its files "Stan na dzień 09.11.2026 r."
#: (BZK_lista_091126_20261112.pdf), the names and posts of the city's staff and
#: its companies' boards. Its page says declarations, so its files went to each
#: of 75 candidacies nothing named, as their unnamed declarations (11-13).
OBLIGED = re.compile(r"(?:^| )(?:lista|listy|wykaz\w*) osob\w* z?obowiazan")
YEAR = re.compile(r"(?<!\d)(20[12]\d)(?!\d)")
#: A term's number, raw: "VII" in "Rady Powiatu we Włodawie VII kadencji".
_ROMAN = re.compile(r"(?=[IVX])X{0,3}(?:IX|IV|V?I{0,3})")


def fold(text: object) -> str:
    raw = unicodedata.normalize("NFKD", str(text or "").lower().replace("ł", "l"))
    return re.sub(r"[^a-z0-9]+", " ", raw.encode("ascii", "ignore").decode()).strip()


#: Between a letter and a digit glued to it: Wrota Lubelszczyzny prefixes a
#: file name it already holds with one ("0murat_piotr.pdf", "3durlak.pdf").
_DIGITS = re.compile(r"(?<=[a-z])(?=[0-9])|(?<=[0-9])(?=[a-z])")


def url_words(url: str) -> str:
    """A URL's words, decoded and folded, digits parted from letters."""
    return _DIGITS.sub(" ", fold(decode_url(url)))


def stem(word: str, *, min_a: int = 5) -> str:
    """Enough of a name to find it declined: Kowalski -> kowalsk, Kowalskiej -> kowalsk.

    A final "a" goes from words of ``min_a`` letters up: five for surnames, so
    Sowa stays "sowa" rather than finding Sowiński; four for first names, so
    Anna finds "Anny" and Ewa stays "ewa".
    """
    word = fold(word).replace(" ", "")
    for ending in ("dzka", "dzki", "ska", "ski", "cka", "cki"):
        if word.endswith(ending):
            return word[:-1]
    if word.endswith("a") and len(word) >= min_a:
        return word[:-1]
    return word


@dataclass(frozen=True)
class Seeker:
    """One person to find on a unit's BIP: a candidacy's key and name stems.

    ``form`` is "m" or "f" for a surname that tells a man's from a woman's
    (Kowalski, Kowalska), "" for one that does not (Nowak, or a man's Gąska,
    a noun). ``own`` holds the stems of the seeker's other given names and of
    the rest of a double surname: beside the surname they are nobody else's.
    ``declined`` is a man's surname as it declines when it loses its e
    (`_declined`).
    """

    key: str
    first: str
    last: str
    form: str = ""
    own: tuple[str, ...] = ()
    declined: str = ""
    #: The surname as the list spells it, a double one whole, for a search box
    #: that wants whole words ("Mendelewska", not the stem "mendelewsk":
    #: `liferay`).
    surname: str = ""
    #: The first name whole, folded: its stem is a Stanisław's and a Stanisława's.
    given: str = ""

    @classmethod
    def of(
        cls, key: str, first_name: str, last_name: str, middle_name: str = ""
    ) -> Seeker:
        # A double surname is matched by its longer part; labels drop one now and then.
        parts = [p for p in re.split(r"[-\s]+", last_name or "") if p]
        longest = max(parts, key=len) if parts else ""
        folded = fold(longest)
        form = (
            "m"
            if folded.endswith(("ski", "cki", "dzki"))
            else "f"
            if folded.endswith(("ska", "cka", "dzka"))
            and fold(first_name).endswith("a")
            else ""
        )
        middles = [w for w in re.split(r"[-\s]+", middle_name or "") if w]
        own = tuple(stem(w, min_a=4) for w in middles) + tuple(
            stem(p) for p in parts if p is not longest
        )
        # A woman's Stolarek does not decline: "Anny Stolarek".
        declined = "" if fold(first_name).endswith("a") else _declined(folded)
        # "Malinowska - Grupińska" as "Malinowska-Grupińska".
        surname = re.sub(r"\s*-\s*", "-", " ".join((last_name or "").split()))
        return cls(
            key,
            stem(first_name, min_a=4),
            stem(longest),
            form,
            own,
            declined,
            surname,
            fold(first_name),
        )

    @property
    def name(self) -> tuple[str, str]:
        return self.first, self.last

    def named_in(
        self, text: str, url: str = "", first_names: frozenset[str] = frozenset()
    ) -> tuple[bool, bool]:
        """(surname, first name too) in folded ``text``; a long surname may run
        into ``url`` with no separator, a first name too (`_in_address`)."""
        if not self.last:
            return False, False
        if _vocabulary(self.last) or self.last in _DATED.findall(text):
            # "członka zarządu" is nobody's surname: Kraśnik gave Tadeusz
            # Członka another member's file for it (11-13). Such a surname
            # counts only with a name of theirs beside it, Maj, Marszałek or a
            # month with their initial too: the "r." of "2024 r., koniec
            # kadencji" is nobody's.
            names = (*_first_forms(self.first), *self.own)
            if not any(_word(self.last).search(w) for w in _NOT_NAMES):
                names = (*names, self.first[:1])
            if _beside(self.last, names).search(text) is None:
                return False, False
            return True, self._first_in(text)
        last = _word(self.last).search(text) is not None
        if not last and url and len(self.last) >= 6:
            last = _run_into(self.last, self.first, self.own).search(url) is not None
        if not last:
            # "Kurka" alone is a surname of its own, "Jana Kurka" Jan Kurek.
            declined = bool(self.declined) and bool(_word(self.declined).search(text))
            return (True, True) if declined and self._first_in(text) else (False, False)
        first = self._first_in(text) or (
            bool(self.first)
            and bool(url)
            and len(self.first) >= 4
            and _in_address(self.first, self.last, url, first_names)
        )
        return True, first

    def _first_in(self, text: str) -> bool:
        """Whether folded ``text`` has the first name in a form of its own."""
        return bool(self.first) and any(
            _word(form).search(text) for form in _first_forms(self.first)
        )


def _declined(surname: str) -> str:
    """A folded surname as it declines when it loses its e, or "": Stolarek's
    "Stolarka", Wróbel's "Wróbla", Kozieł's "Kozła"."""
    if surname.endswith("ek"):
        return surname[:-2] + "k"
    if surname.endswith("iel"):
        return surname[:-3] + "l"
    if surname.endswith("el"):
        return surname[:-2] + "l"
    return ""


@functools.cache
def _first_forms(first: str) -> tuple[str, ...]:
    """A first name's stem and the stems its declension needs besides: Marek's
    "Marka", Paweł's "Pawła" lose the e; Ewa's "Ewy" the a of a short name;
    Jerzy's "Jerzego" the y."""
    forms = [first]
    if len(first) >= 4 and first.endswith(("ek", "el")):
        forms.append(first[:-2] + first[-1])
    if len(first) == 3 and first.endswith("a") or len(first) >= 4 and first[-1] == "y":
        forms.append(first[:-1])
    return tuple(forms)


#: What may follow a name's stem in Polish, folded: Kowalsk-i/-iego/-iemu,
#: Nowak-a/-iem, Ann-a/-y/-ie. Nothing longer, so "Nowak" does not find
#: "Nowakowski" and "Jan" does not find "Janina".
_ENDINGS = (
    "",
    "a",
    "e",
    "i",
    "o",
    "u",
    "y",
    "em",
    "ie",
    "im",
    "om",
    "ow",
    "ej",
    "ego",
    "emu",
    "owi",
    "owie",
    "ach",
    "ami",
    "iego",
    "iej",
    "iemu",
    "ich",
    "imi",
    "owa",
    "owej",
)


@functools.cache
def _word(stem_: str) -> re.Pattern[str]:
    endings = "|".join(sorted(_ENDINGS, key=len, reverse=True))
    return re.compile(r"(?:^| )" + re.escape(stem_) + r"(?:" + endings + r")(?= |$)")


#: What a file name runs into the start of a name besides the person's own:
#: "omkowalskijan", "zakonczeniekowalski".
_BEFORE_A_NAME = (
    r"(?:om|osw(?:m(?:aj)?)?|oswiadczenie|korekta|poczatek|rozpoczecie|koniec"
    r"|zakonczenie)"
)


@functools.cache
def _run_into(last: str, first: str, own: tuple[str, ...]) -> re.Pattern[str]:
    """A surname's stem in an address's words with only their own names or an
    initial run into its start ("jkowalski", "annamariakowalska"), and into its
    end an ending, then their first name or its initial ("kowalskijan",
    "kowalskij"). Anything else makes another surname or another person of it:
    "kolodziejczyk" is no Kołodziej's, "podlipski" no Lipski's, "jankowalski"
    no Adam Kowalski's."""
    endings = "|".join(sorted(_ENDINGS, key=len, reverse=True))
    before, after = "[a-z]", ""
    if first:
        firsts = "|".join(re.escape(f) for f in _first_forms(first))
        names = "|".join([firsts, *(re.escape(o) for o in own if o)])
        initial = re.escape(first[0])
        before = rf"(?:{initial}?(?:{names})[a-z]*|{initial}?[a-z])"
        after = rf"(?:(?:{firsts})(?:{endings})|{initial})?"
    return re.compile(
        rf"(?<![a-z]){_BEFORE_A_NAME}?{before}?{re.escape(last)}(?:{endings}){after}"
        r"(?![a-z])"
    )


@functools.cache
def _beside(last: str, names: tuple[str, ...]) -> re.Pattern[str]:
    """A surname's stem with one of ``names`` (stems) beside it, either order."""
    endings = "|".join(sorted(_ENDINGS, key=len, reverse=True))
    if not any(names):
        return re.compile(r"(?!)")
    given = "(?:" + "|".join(re.escape(n) for n in names if n) + f")(?:{endings})"
    surname = re.escape(last) + f"(?:{endings})"
    return re.compile(rf"(?:^| )(?:{given} {surname}|{surname} {given})(?= |$)")


#: Words that start with a capital in a BIP label without being anybody's name.
_NOT_NAMES = frozenset(
    fold(w)
    for w in """oświadczenie oświadczenia majątkowe majątkowy majątkowego radny radnego
    radna radnej radnych rada rady gminy gmina miasta miasto powiatu powiat województwa
    sejmiku sejmik wójt wójta burmistrz burmistrza prezydent prezydenta starosta
    starosty zastępca zastępcy sekretarz sekretarza skarbnik skarbnika kierownik
    kierownika dyrektor dyrektora przewodniczący przewodniczącego urząd urzędu
    miejski miejskiej gminny gminnego powiatowy powiatowego korekta korekty pobierz
    plik pliki rok roku stan stanu dzień początek koniec kadencji kadencja
    uzupełnienie załącznik pan pani członek członka zarządu zarząd biuletyn
    informacji publicznej bip pdf doc docx radni kierownicy pracownicy dyrektorzy
    członkowie ośw""".split()
)
#: Words an office files a declaration by, folded: beside a first name alone they
#: are nobody's surname ("jurek_coroczne_2025.pdf").
_FILING_WORDS = frozenset(
    """osw maj maja roczne coroczne poczatkowe koncowe pierwsze rozpoczecie zakonczenie
    sprostowanie wyjasnienie wyjasnienia aneks kor skan scan wymazany zredagowany
    anonimiz anonymised data przed zlozone mandatu html prezes przewodniczaca
    wiceprzewodniczaca wiceprzewodniczacy wicestarosta""".split()
)
#: Words beside a first name in the names of places, not of people: Kazimierz
#: Dolny, Kazimierz Biskupi, Kazimierza Wielka, Góra Świętej Małgorzaty.
_PLACE_WORDS = frozenset(
    fold(w)
    for w in """dolny dolnym dolnego biskupi biskupim biskupiego wielka wielkiej
    świętej""".split()
)
_TOKEN = re.compile(r"[A-Za-zĄĆĘŁŃÓŚŹŻąćęłńóśźż]+(?:-[A-Za-zĄĆĘŁŃÓŚŹŻąćęłńóśźż]{2,})?")
#: Words an initial follows in an address or a patron's name, not a person's:
#: "ul. J. Słowackiego", "Szkoła Podstawowa im. M. Konopnickiej".
_BEFORE_A_NAMESAKE = frozenset("ul al pl os im ks sw gen prof dr nr".split())


@functools.cache
def _vocabulary(last: str) -> bool:
    """Whether a surname's stem is a word of a declarations page (`_NOT_NAMES`):
    Członka, Radny, Starosta, Początek, Koniec; Marszałek, or Maj, which is
    short for majątkowe too."""
    return any(_word(last).search(w) for w in (*_NOT_NAMES, "marszalek", "maj"))


#: Months that are surnames too, where a year follows: "- kwiecień 2024 r.pdf".
_DATED = re.compile(
    r"(?:^| )(styczen|luty|marzec|kwiecien|czerwiec|lipiec|sierpien|wrzesien"
    r"|pazdziernik|listopad|grudzien)a? (?=(?:19|20)\d\d(?!\d))"
)


def _name_like(token: str) -> bool:
    """Whether a raw word may be part of a person's name: capitalised and no
    vocabulary; not a file code's initials ("OM_ŁB_2024A", gmina Bolesławiec,
    11-13) nor a term's number ("Włodawie VII kadencji")."""
    return (
        token[0].isupper()
        and len(token) > 1
        and fold(token) not in _NOT_NAMES
        and not (token.isupper() and len(token) <= 2)
        and _ROMAN.fullmatch(token) is None
    )


def person_named(text: str, first_names: frozenset[str]) -> bool:
    """Whether raw ``text`` names a person in full (`people_in`): "Jan Nowak",
    "NOWAK Jan", not "ul. Jana Pawła II" nor Kazimierz Dolny."""
    return bool(people_in(_parted(text), first_names))


def initialled_names(text: str) -> list[tuple[str, str]]:
    """(initial, name) for each "B. Kułacz" in raw ``text``: not after an address
    or patron's abbreviation, nor in a chain like "S.A." or "M.St."."""
    text = text or ""
    tokens = list(_TOKEN.finditer(text))
    found = []
    for i, match in enumerate(tokens[:-1]):
        token, after = match.group(), tokens[i + 1]
        word = after.group()
        if not (
            len(token) == 1
            and token.isupper()
            and re.fullmatch(r"\.\s*", text[match.end() : after.start()])
        ):
            continue
        if i and fold(tokens[i - 1].group()) in _BEFORE_A_NAMESAKE:
            continue
        if len(word) < 2 or not word[0].isupper() or fold(word) in _NOT_NAMES:
            continue
        if len(word) <= 3 and text[after.end() :][:1] == ".":
            continue  # "M.St.", "S.A."
        found.append((token, word))
    return found


def names_somebody(
    text: str, *, initials_only: bool = False, initials: bool = True
) -> bool:
    """Whether raw (unfolded) ``text`` holds what looks like a person's name: an
    initial and a capitalised word ("B. Kułacz"), or two capitalised words in a
    row, none of them the vocabulary of a declarations page.

    ``initials_only`` takes the first form alone, for a page title: titles carry
    office and place names too ("Rada Miejska Chojnowa"). ``initials=False``
    takes the second alone: on a page about one seeker, "J. Kaczmarka" is the
    seeker in a form ``Seeker.named_in`` misses, not somebody else.
    """
    if initials and initialled_names(text):
        return True
    if initials_only:
        return False
    previous = False
    for match in _TOKEN.finditer(text or ""):
        name_like = _name_like(match.group())
        if name_like and previous:
            return True
        previous = name_like
    return False


def _could_be(seekers: list[Seeker], initial: str, word: str) -> bool:
    """Whether a seeker could be "initial. word": the same first letter, and a
    surname, or a part of a double one, that starts as the word does (declined,
    Kaczmarek is "Kaczmarka")."""
    first, starts = fold(initial), {part[:4] for part in fold(word).split()}
    return any(
        s.first.startswith(first)
        and any(part[:4] in starts for part in (s.last, *fold(s.surname).split()))
        for s in seekers
    )


def _initialled_elsewhere(raw: str, people: list[Seeker]) -> bool:
    """Whether raw text on a page about ``people`` names an initial and a
    surname none of them could be: Głogów filed Łukasz Kogut's "Ł. Kogut ośw.
    majątkowe stan na 31.12.23.pdf" on Mariusz Kędziora's page (11-13), and
    the page lent it him. "J. Kaczmarka" on Jan Kaczmarek's stays his."""
    return bool(people) and any(
        not _could_be(people, initial, word) for initial, word in initialled_names(raw)
    )


#: What the seekers' own council or office is called, folded, by a candidacy's
#: ``office``. A big BIP files the declarations of its staff, its youth council
#: and, in Warsaw, 18 district councils beside the council's: the 10-29 walk of
#: bip.warszawa.pl read 149 declaration pages and found none of 96 councillors.
_OFFICE_TERMS = {
    "Rada gminy": r"rad\w* gmin\w*|radn\w*",
    "Rada miasta": r"rad\w* miast\w*|rad\w* miejsk\w*|rad\w* m st|radn\w*",
    "Rada powiatu": r"rad\w* powiat\w*|radn\w*",
    "Sejmik": r"sejmik\w*|radn\w* wojewodztw\w*",
    "Rada dzielnicy": r"dzielnic\w*",
    "Wójt": r"wojt\w*",
    "Burmistrz": r"burmistrz\w*",
    "Prezydent": r"prezydent\w*",
}


def office_terms(
    offices: Iterable[str], places: Iterable[str] = ()
) -> re.Pattern[str] | None:
    """The folded words naming the seekers' own councils and offices, or None.

    A district council's seekers want their own district (``places``: unit names
    like "Bemowo (dzielnica)"); anybody else's want no district at all: Warsaw's
    BIP files 18 district councils beside the city's, "radnych Dzielnicy Bemowo"
    as close to "radni" as "radnych m.st. Warszawy" is.
    """
    offices = set(offices)
    terms = {_OFFICE_TERMS[o] for o in offices if o in _OFFICE_TERMS}
    if "Rada dzielnicy" in offices:
        districts = {fold(p.split(" (")[0]) for p in places if "(dzielnica)" in p}
        if districts:
            terms.discard(_OFFICE_TERMS["Rada dzielnicy"])
            terms |= {re.escape(d) for d in districts if d}
    if not terms:
        return None
    words = "(?:" + "|".join(sorted(terms)) + ")"
    if "Rada dzielnicy" in offices:
        return re.compile(r"(?:^| )" + words)
    return re.compile(r"^(?!.*(?:^| )dzielnic)(?:.*? )?" + words)


#: A ``download=`` that says which file, not how to send it: Phoca Download's
#: ?download=17628:kowalski-krzysztof, each file of a category page on the
#: page's address. Dropped, the council's files were one, and the first that
#: came down was every councillor's (11-13, Olsztynek).
_WHICH_DOWNLOAD = re.compile(r"download=\d+(?::|%3A)", re.I)


def same_file(url: str) -> str:
    """A file however its address is spelt: http or https, with www. or without,
    asked for as a download or not (Wrota Lubelszczyzny links each file twice,
    plain and with ?download=1: two of a councillor's three picks were one)."""
    base, _, query = normalize_url(url).partition("?")
    kept = "&".join(
        pair
        for pair in query.split("&")
        if pair
        and (not pair.lower().startswith("download=") or _WHICH_DOWNLOAD.match(pair))
    )
    clean = f"{base}?{kept}" if kept else base
    return host_of(clean) + path_of(clean)


#: What a page link naming a seeker by first name and surname scores beside the
#: surname's 3: a person's own page, read before the menus around it. Gdańsk
#: lists each year's councillors as links to their pages, its titles all alike;
#: the walk read every year's menus first, 840 pages and no declaration (11-01).
#: A platform whose menus outscore it passes its own (`jobs.bip_crawler.ezeto`).
FULL_NAME = 3.0


def link_score(
    link: LinkContext,
    seekers: list[Seeker],
    depth: int,
    prefer: re.Pattern[str] | None = None,
    full_name: float = FULL_NAME,
) -> float:
    """How likely following a page link leads to the unit's declarations;
    ``prefer`` (`office_terms`) names the seekers' own council, ``full_name``
    is what a seeker's first name and surname add (`FULL_NAME`)."""
    text = fold(link.anchor) + " " + url_words(link.url)
    # Where it stands, when its label says nothing: the menu sections above it
    # and the heading over it. Brzeg's "Rok 2024" under "oświadczenia
    # majątkowe radnych > kadencja 2024-2029" ranked 446th of the 891 links of
    # its first page, the councillors' own pages of Hażlach 335th of 4,308.
    context = fold(link.path + " " + link.heading)
    score = 0.0
    if DECLARATION.search(text) and ASSETS.search(text):
        score += 10
    elif DECLARATION.search(text) or ASSETS.search(text):
        score += 4
    elif DECLARATION.search(context) and not NEGATIVE.search(text):
        score += 8 if ASSETS.search(context) else 6
        if prefer is not None and prefer.search(context):
            score += 3
    if OFFICE.search(text):
        score += 2
    if prefer is not None and prefer.search(text):
        score += 3
    named = [s.named_in(text) for s in seekers]
    if any(surname for surname, _ in named):
        score += 3
    # First name and all: a person's own page (`FULL_NAME`).
    if any(surname and first for surname, first in named):
        score += full_name
    # A label that says it is a seeker's declaration, first name and all, is
    # read before the next person on a list: Mazowieckie's councillors' pages
    # each link a page per declaration, and the walk read 120 people's pages,
    # out of time, before any (11-01). So is a bare "Pokaż" whose row says so.
    if declarants(link, seekers):
        score += 8
    years = [int(y) for y in YEAR.findall(text)]
    if years and max(years) >= 2018:
        score += 1
    if NEGATIVE.search(text):
        score -= 4
    return score - 0.5 * depth


#: What a link labelled with somebody the unit does not seek loses
#: (`somebody_else`), after the cut, so a small unit still reads them all.
#: Powiat iławski's list links each of ~700 declarations under the filer's
#: name, 2 above its pager, and its walk read 150 of them, two of the six it
#: sought among them (11-18). 5 puts them below the list's pages five levels
#: of its pager down (0.5 a level) and above the site's menu, which a
#: declarations page lifts as much (`DECLARATIONS_BONUS`).
SOMEBODY_ELSE = 5.0


def somebody_else(
    link: LinkContext, seekers: list[Seeker], first_names: frozenset[str]
) -> bool:
    """Whether a link's label names a person (`person_named`: "Marcin
    Bednarczyk Członek Zarządu", "Daniel Zalewski, oświadczenie majątkowe")
    whom no seeker's surname in its label or address could be."""
    if not person_named(link.anchor, first_names):
        return False
    text = fold(link.anchor) + " " + url_words(link.url)
    return not any(s.named_in(text)[0] for s in seekers)


def declarants(link: LinkContext, seekers: list[Seeker]) -> set[tuple[str, str]]:
    """The names of the seekers whose declaration a link's label says it is,
    first name and all, or its row around a bare "Pokaż" (Rybnik: "Joanna
    Brzózka Oświadczenie majątkowe 2026-04-30 Pokaż")."""
    return {
        s.name
        for raw in (link.anchor, link.row)
        if DECLARATION.search(fold(raw)) and not EXPLANATION.search(fold(raw))
        for s in seekers
        if all(s.named_in(fold(raw))) and not _joined_to_another(s, [raw])
    }


#: A spaced dash or bar between a person's name and their office in a label.
_LABEL_TAIL = re.compile(r"\s+[-–—|]\s+")


def named_by_label(link: LinkContext, seekers: list[Seeker]) -> set[tuple[str, str]]:
    """The seekers a link's label names, first name and all, when the label is
    a name and nothing more (two to four words, no digits), or a name before a
    spaced dash or bar: SkyCMS's "Lakwa Henryk - Przewodniczący Zarządu
    Powiatu" (11-13). On the raw label: fold() takes the dash away."""
    head = _LABEL_TAIL.split(link.anchor or "", maxsplit=1)[0]
    for label in dict.fromkeys((fold(link.anchor), fold(head))):
        words = label.split()
        if 2 <= len(words) <= 4 and not any(c.isdigit() for c in label):
            if named := {
                s.name
                for s in seekers
                if all(s.named_in(label)) and not _joined_to_another(s, [link.anchor])
            }:
                return named
    return set()


def says_declarations(link: LinkContext) -> bool:
    """Whether a link says it leads to declarations: its label or address, or
    the menu sections and heading above a label that is no tender's."""
    text = fold(link.anchor) + " " + url_words(link.url)
    if DECLARATION.search(text):
        return True
    context = fold(link.path + " " + link.heading)
    return bool(DECLARATION.search(context) and not NEGATIVE.search(text))


@dataclass(frozen=True)
class Candidate:
    """A document link one seeker might be named in (``key`` "" when nobody is)."""

    key: str
    url: str
    anchor: str
    context: str
    page_url: str
    declaration_like: bool
    first_name: bool
    score: float
    #: The link says another of the seeker's own names too (`Seeker.own`): a
    #: middle name, the other half of a double surname.
    middle: bool = False


def _years(text: str) -> list[int]:
    return [int(y) for y in YEAR.findall(text)]


def _base_score(declaration_like: bool, url: str, around: str) -> float:
    """A file's rank before whose it is counts: a declaration, a PDF, a
    recent year in its words."""
    base = (3.0 if declaration_like else 0.0) + (1.0 if ".pdf" in url.lower() else 0.0)
    years = _years(around)
    if years:
        base += 1.5 if max(years) >= 2024 else 1 if max(years) >= 2019 else 0
    return base


_ID_QUERY = re.compile(r"[?&](?:id|zid|iddok|idplik)=[^&#]*", re.I)
#: An AkcessNet page, menu item or article: its "&id=" makes it look like a
#: file, and a page titled with one seeker's name lent them its ~100 menu links.
_AKCESSNET_PAGE = re.compile(r"/index\.php\?(?:[^#]*&)?idg=\d", re.I)


def is_file_link(url: str) -> bool:
    """A link to a document, when more than an ``?id=`` query says so.

    ``is_document_url`` takes any ``?id=`` for a file, and on a CMS of
    ``index.php?id=N`` pages that makes every menu link one.
    """
    return is_document_url(url) and is_document_url(_ID_QUERY.sub("", url))


def _plain(text: str) -> str:
    """``text`` without diacritics, its case and punctuation kept: the dot in
    "L.Barwinek" tells an initial from the word "w" in "Kowalski w Gminie"."""
    raw = unicodedata.normalize(
        "NFKD", (text or "").replace("ł", "l").replace("Ł", "L")
    )
    return "".join(c for c in raw if not unicodedata.combining(c))


#: Where a file's name runs two words together, in `_plain` text: a capital
#: after small letters ("NowakJan", "NowakJ"), a word after two capitals
#: ("JANowak"; "NOwak" is a slip) or after a digit ("0nowak").
_RUN_TOGETHER = re.compile(
    r"(?<=[a-z]{2})(?=[A-Z][a-z]{2})|(?<=[a-z]{2})(?=[A-Z](?![A-Za-z]))"
    r"|(?<=[A-Z]{2})(?=[A-Z][a-z]{2})|(?<=[0-9])(?=[A-Za-z]{3})"
    r"|(?<=[a-z]{2}[A-Z])(?=[0-9])"
)


def _parted(text: str) -> str:
    """``text`` as `_plain` leaves it, its words run together parted by "_"."""
    return _RUN_TOGETHER.sub("_", _plain(text))


#: What an address encoded twice still holds once decoded: "Zieli%C5%84ski.pdf".
_ESCAPED = re.compile(r"%[0-9A-Fa-f]{2}")
#: A file's own name in its address, whatever stands behind it there.
_FILE_NAME = re.compile(
    r"([^/?&=]+)[.-](?:pdf|docx?|odt|rtf|xlsx?|ods|jpe?g|png|tiff?|zip|7z|rar)"
    r"(?![A-Za-z0-9])",
    re.I,
)


def _file_path(url: str) -> str:
    """A file's address without its host, decoded, its words parted."""
    path = decode_url(path_of(url))
    return _parted(decode_url(path) if _ESCAPED.search(path) else path)


def _file_name(path: str) -> str:
    """What `_file_path` calls the file: what stands before a document's
    extension, wherever it is, or else the last part of the address."""
    found = _FILE_NAME.findall(path)
    return str(found[-1]) if found else path.rsplit("/", 1)[-1]


#: What stands between the words of one name: spaces, or a file name's signs.
_BETWEEN = re.compile(r"\s+|[_+.-]+")


def _given(word: str, first_names: frozenset[str]) -> bool:
    """Whether a word is a first name, declined or not; one in small letters
    only as it stands or a man's genitive: "dane" in a file's name is no Dana."""
    if word[0].isupper():
        return _first_name(word.lower(), first_names)
    return word not in _NOT_FIRST_NAMES and stem(word, min_a=4) in first_names


def _no_name(word: str) -> bool:
    """Whether a word of `_plain` text is no part of a person's name."""
    folded = word.lower()
    return (
        len(word) < (2 if word.istitle() else 3)
        or folded in _NOT_NAMES
        or folded in _PLACE_WORDS
        or _ROMAN.fullmatch(word.upper()) is not None
        or (word == folded and folded in _FILING_WORDS)
    )


def people_in(text: str, first_names: frozenset[str]) -> list[list[str]]:
    """The people `_parted` text names in full, each as the folded words that
    stand together, a first name (a stem in ``first_names``) among them: "NOWAK
    Jan", "nowak_jan_2024.pdf", "Olszycka - Nowak Ewa"; not after an address's
    or a patron's abbreviation ("ul. Jana Pawła II") nor in a place's name
    (`_PLACE_WORDS`)."""

    def joined(found: re.Match[str]) -> str:
        # One surname; not "Jan Nowak - Radny" nor "Nowak Jan - Lis Anna".
        pair = found.groups()
        apart = any(_no_name(w) or _given(w, first_names) for w in pair)
        return found.group() if apart else "-".join(pair)

    text = _SPACED.sub(joined, text)
    runs: list[tuple[str, list[str]]] = []  # the word before a name, and the name
    end, before = -1, ""
    for found in _LETTERS.finditer(text):
        word = found.group()
        if _no_name(word):
            end = -1
        else:
            if (
                end < 0
                or not _BETWEEN.fullmatch(text[end : found.start()])
                or word[0].isupper() != runs[-1][1][0][0].isupper()
            ):
                runs.append((before, []))
            runs[-1][1].append(word)
            end = found.end()
        before = word.lower()
    return [
        [word.lower() for word in name]
        for ahead, name in runs
        if len(name) > 1
        and ahead not in _BEFORE_A_NAMESAKE
        and any(_given(word, first_names) for word in name)
    ]


def _surname_part(seeker: Seeker, word: str) -> bool:
    """Whether a word is their surname, or a part of a double one."""
    parts = [stem(p) for p in re.split(r"[-\s]+", seeker.surname) if p]
    return any(_word(part).search(word) for part in parts)


def _another(seeker: Seeker, person: list[str]) -> bool:
    """Whether a person `people_in` names is not the seeker: a name there is no
    part of their surname, and none is a first name of theirs ("Marek Nowak" is
    no Anna Marek)."""
    others = [w for w in person if not _surname_part(seeker, w)]
    return not any(_theirs(seeker, w) for w in others) and any(
        w not in _FILING_WORDS for w in others
    )


#: Men's names that are a woman's with an "a": Stanisław, Stanisława.
_TWIN_NAMES = frozenset(
    """adrian bogumil boguslaw bronislaw czeslaw dominik feliks gabriel henryk
    jaroslaw jozef kamil longin ludwik mieczyslaw miroslaw roman ryszard seweryn
    slawomir stanislaw teodor waclaw wieslaw wladyslaw zdzislaw""".split()
)
#: What stands before a man's name declined: "radnego Romana Nowak", "r. Henryka".
_OF_HIM = frozenset(
    """radnego pana r p wojta burmistrza prezydenta starosty sekretarza skarbnika
    dyrektora kierownika czlonka zastepcy przewodniczacego""".split()
)


def _of_the_other_sex(seeker: Seeker, text: str) -> bool:
    """Whether folded ``text`` gives the surname, as it stands, a first name in
    the other sex's form of the seeker's: "nowak_stanislawa.pdf" is no Stanisław
    Nowak's, "Stanisław Nowak" no Stanisława's."""
    given, last = seeker.given, fold(seeker.surname)
    hers = given.endswith("a")
    man = given[:-1] if hers else given
    if man not in _TWIN_NAMES or re.search(rf"(?:^| ){given}(?= |$)", text):
        return False
    twin = man if hers else man + "a"
    pair = rf"(?:{twin} {re.escape(last)}|{re.escape(last)} {twin})"
    found = re.search(rf"(?:^|([a-z0-9]+) ){pair}(?= |$)", text)
    return found is not None and (hers or found.group(1) not in _OF_HIM)


def _second_name_differs(
    seeker: Seeker, person: list[str], first_names: frozenset[str]
) -> bool:
    """Whether a person `people_in` names has the seeker's surname and first name
    and a second one that is not theirs, whose own is known: "Jan Adam Nowak" is
    no Jan Piotr Nowak."""
    surnames = {stem(p) for p in re.split(r"[-\s]+", seeker.surname) if p}
    if not [o for o in seeker.own if o not in surnames]:
        return False
    others = [w for w in person if not _surname_part(seeker, w)]
    return (
        len(others) < len(person)
        and any(_theirs(seeker, w) for w in others)
        and any(_given(w, first_names) and not _theirs(seeker, w) for w in others)
    )


def _may_be(seeker: Seeker, person: list[str], lent: bool) -> bool:
    """Whether a person `people_in` names may be the seeker though the surname
    was not found there: a first name of theirs is there, and, but on their own
    page (``lent``), a part of a double surname or a word that starts as the
    surname does or lost its first letter ("grbacz_jan.pdf", "ewa_ukasik.pdf")."""

    def near(word: str) -> bool:
        last = seeker.last
        return _surname_part(seeker, word) or word[0] == last[:1] or last[1:] in word

    first = any(_theirs(seeker, w) and not _surname_part(seeker, w) for w in person)
    return first and (lent or any(near(w) for w in person))


@functools.cache
def _mention(stem_: str) -> re.Pattern[str]:
    """A surname's stem and its ending as a word of `_plain` text, digits
    after it allowed ("d.litwiniuk12"); a long one may carry an initial
    written onto it ("JMaterek"), caught in the first group."""
    endings = "|".join(sorted(_ENDINGS, key=len, reverse=True))
    glued = "([a-z])?" if len(stem_) >= 5 else "()"
    return re.compile(
        r"(?<![a-z0-9])" + glued + re.escape(stem_) + r"(" + endings + r")(?![a-z])"
    )


#: Endings of a -ski/-cki/-dzki surname, folded, that say whose it is: Kowalska,
#: Kowalskiej are a woman's; Kowalski, Kowalskiego, Kowalskiemu, Kowalskim a man's.
_HERS, _HIS = frozenset({"a", "iej"}), frozenset({"i", "iego", "iemu", "im"})
#: An initial before a surname: "L.Barwinek", "L.-Barwinek", "8571_s-kuropatwa";
#: not the "r." of "za 2023 r. Kowalski".
_INITIAL_BEFORE = re.compile(
    r"(?:^|[^a-z0-9\s]|(?<![0-9])\s)([a-z])\s*([._+-])[\s._+-]*$"
)
#: An initial after one: "Kułaj.W", "semeniuk_d-pk", "Szatkowski D."; not the
#: "w" of "Kowalskiego - w związku".
_INITIAL_AFTER = re.compile(r"[._+-]+([a-z])(?![a-z0-9])|\s+([a-z])\.")
#: A two-letter initial, case and dot required: "Sz. Kowalski" (Szymon), "Nowak
#: Cz." (Czesław); not "cz. 1" (część).
_INITIAL2_BEFORE = re.compile(r"(?:^|[^A-Za-z0-9])([CS][zZ]|C[hH])\.[\s_-]*$")
_INITIAL2_AFTER = re.compile(
    r"\s+([CS][zZ]|C[hH])\.(?!\s*(?:\d|[IVXivx]+(?![A-Za-z])))"
)
#: A capital alone beside a surname in small letters, an initial with no dot or
#: after a number: "M Nowak", "8 M. Nowak", "Nowak R odwołanie"; not "I" or "V".
_CAPITAL_BEFORE = re.compile(r"(?:^|[^A-Za-z0-9])([A-HJ-UWYZ])(?:\s|[._+-])[\s._+-]*$")
_CAPITAL_AFTER = re.compile(r"\s+([A-HJ-UWYZ])(?![A-Za-z0-9])")
#: The other part of a double surname, before the sought one and after it.
_PART_BEFORE = re.compile(r"(?<![a-z])([a-z]{3,})[‐–-]$")
_PART_AFTER = re.compile(r"^[‐–-]([a-z]{3,})(?![a-z])")
_WORD_BEFORE = re.compile(r"([a-z]+)[^a-z0-9]*$")
_WORD_AFTER = re.compile(r"[^a-z0-9]*([a-z]+)")
#: How a first name declines: Jan-a/-owi/-em/-ie, Ann-y/-ie/-ę/-ą, Jerz-ego/-emu.
#: No -ów or -owa: those make Józefów and Tomaszów places, not people.
_FIRST_ENDINGS = ("a", "e", "i", "u", "y", "ie", "em", "iem", "owi", "ego", "emu")
#: First names of the offices' staff that no councillor on the list has, whose
#: names the walk knows (`jobs.bip_crawler.people.first_names_of`).
STAFF_FIRST_NAMES = """Ada Bianka Diana Donata Iwo Jędrzej Jowita Laura Magda Martin
    Mirela Natasza Nina Olimpia Oliwia Paula Rozalia Sara Tamara""".split()
#: Words that match a first name's stem without being any form of it: "maj" is
#: Maja's stem, but in "osw_maj_zeman_t" it is majątkowe.
_NOT_FIRST_NAMES = frozenset({"maj"})


def _first_name(word: str, first_names: frozenset[str]) -> bool:
    """Whether a `_plain` word is a first name (a stem in ``first_names``), declined
    or not: Michał, Michała, Iwony."""
    if len(word) < 3 or word in _NOT_FIRST_NAMES:
        return False
    stems = {stem(word, min_a=4)} | {
        word[: -len(e)] for e in _FIRST_ENDINGS if word.endswith(e)
    }
    if word.endswith(("ka", "la", "ra")):  # "Marka", "Pawła", "Sylwestra"
        stems.add(f"{word[:-2]}e{word[-2]}")
    if word.endswith(("ego", "emu")):  # "Jerzego"
        stems.add(f"{word[:-3]}y")
    return bool(stems & first_names)


def _in_address(first: str, last: str, url: str, first_names: frozenset[str]) -> bool:
    """Whether a first name's stem is in an address's words as itself, run
    into the surname or a number ("0krzysztof_adam_koltys", "nowakmichal")
    but not inside another first name ("wojcik_mariusz" is no Maria's,
    "kowalczyk_karolina" no Karol's), the surname ("michalek_dariusz" is no
    Michał's) or two words ("maria_nowak" no Marian's)."""
    longer = [n for n in first_names if len(n) > len(first) and n.startswith(first)]
    for word in _DIGITS.sub(" ", url).split():
        if _first_name(word, first_names) and not _word(first).search(word):
            continue
        surname = [m.span() for m in re.finditer(re.escape(last), word)]
        for match in re.finditer(re.escape(first), word):
            if any(a <= match.start() and match.end() <= b for a, b in surname):
                continue
            if any(word.startswith(n, match.start()) for n in longer):
                continue
            return True
    return False


def _theirs(seeker: Seeker, word: str) -> bool:
    """Whether a word is a form of the seeker's first or other own names."""
    return any(
        _word(name).search(word)
        for name in (*_first_forms(seeker.first), *seeker.own)
        if name
    )


def _capital_beside(cased: str, start: int, end: int) -> re.Match[str] | None:
    """An initial only its capital tells, beside the surname at ``start`` to
    ``end``: in a label all in capitals one of two letters alone."""
    before, after = cased[:start], cased[end:]
    found = _INITIAL2_BEFORE.search(before) or _INITIAL2_AFTER.match(after)
    if found or cased[start:end].isupper():
        return found
    return _CAPITAL_BEFORE.search(before) or _CAPITAL_AFTER.match(after)


def _past_part(text: str, part: re.Pattern[str], first_names: frozenset[str]) -> str:
    """What stands on one side of a surname without the other ``part`` of a
    double one: the initial of "J. Olszycka-Nowak" is Nowak's too."""

    def kept(found: re.Match[str]) -> str:
        word = found.group(1)
        if word in _NOT_NAMES or word in _FILING_WORDS:
            return found.group()
        return found.group() if _first_name(word, first_names) else ""

    return part.sub(kept, text)


def _verdict(
    seeker: Seeker, cased: str, match: re.Match[str], first_names: frozenset[str]
) -> str:
    """Whose one mention of the seeker's surname is: "another" (the other
    one's -ski/-ska form, or a first name beside it that is not theirs),
    "namesake" (an initial that is not), "initial" (their own), "neutral"
    (nothing either way) or "skip" ("p." for pani or pan, which says
    nothing)."""
    plain = cased.lower()
    glued, ending = match.group(1) or "", match.group(2)
    if seeker.form == "m" and ending in _HERS:
        return "another"
    if seeker.form == "f" and ending in _HIS:
        return "another"
    before = _past_part(plain[: match.start()], _PART_BEFORE, first_names)
    after = _past_part(plain[match.end() :], _PART_AFTER, first_names)
    start, end = len(before), len(plain) - len(after)
    letter, prior = glued, ""
    if not letter and (found := _INITIAL_BEFORE.search(before)):
        # "p. Wąsowicz", "__p_orzelska": pani or pan; "P. Wąsowicz" a Paweł.
        if cased[found.start(1)] == "p":
            return "skip"
        letter = found.group(1)
        if chain := _INITIAL_BEFORE.search(before[: found.start(1)]):
            prior = chain.group(1)
    elif not letter and (found := _INITIAL_AFTER.match(after)):
        letter = found.group(1) or found.group(2)
    elif not letter and (found := _capital_beside(cased, start, end)):
        letter = found.group(1).lower()
    if letter and seeker.first:
        if seeker.first.startswith(letter):
            return "initial"
        # The initial of a second given name says nothing unless the seeker's
        # is known: J. B. Nowak may be a Jan, if no Jan Adam, and B. Nowak
        # alone may be somebody else.
        if prior and seeker.first.startswith(prior) and not seeker.own:
            return "neutral"
        return (
            "neutral" if any(o.startswith(letter) for o in seeker.own) else "namesake"
        )
    for found in (_WORD_BEFORE.search(before), _WORD_AFTER.match(after)):
        if not found:
            continue
        word = found.group(1)
        if _first_name(word, first_names) and not _theirs(seeker, word):
            return "another"
    return "neutral"


def _whose(seeker: Seeker, raws: Iterable[str], first_names: frozenset[str]) -> str:
    """Whose ``raws`` make the seeker's surname: "own" when one has their
    first name too; else "another" when one gives it to somebody of another
    first name or the other form of it; else "initial" when one has their
    initial, "namesake" when one has another; "neutral" when none says either
    way, "" when there is no mention."""
    verdicts: set[str] = set()
    for raw in raws:
        if not raw:
            continue
        cased = _parted(raw)
        if seeker.named_in(_DIGITS.sub(" ", fold(cased)))[1]:
            return "own"
        if any(
            any(_word(seeker.last).search(word) for word in person)
            and _another(seeker, person)
            for person in people_in(cased, first_names)
        ):
            verdicts.add("another")
        for match in _mention(seeker.last).finditer(cased.lower()):
            verdicts.add(_verdict(seeker, cased, match, first_names))
    for verdict in ("another", "initial", "namesake", "neutral"):
        if verdict in verdicts:
            return verdict
    return ""


#: Two words a hyphen joins, nothing between, in lower-cased `_plain` text: a
#: double surname ("goralczyk-niewiadomska_malgorzata_260423.pdf"). Not a
#: third joined on: a slug's "malgorzata-niewiadomska-cudak" is no surname.
_JOINED = re.compile(r"(?<![a-z0-9‐–-])([a-z]{3,})[‐–-]([a-z]{3,})(?![a-z0-9‐–-])")
#: Two capitalised words a hyphen with spaces joins: "Góralczyk - Niewiadomska
#: Małgorzata", as Łódź lists her; a double surname when a first name is beside.
_SPACED = re.compile(
    r"(?<![A-Za-z])([A-Z][a-z]{2,}|[A-Z]{3,}) [-–] ([A-Z][a-z]{2,}|[A-Z]{3,})"
    r"(?![A-Za-z])"
)
#: Words parted by something besides hyphens: where hyphens alone part them
#: ("malgorzata-niewiadomska.pdf"), a hyphen joins no surname.
_PARTED = re.compile(r"[a-z0-9][^a-z0-9-]+[a-z0-9]")
_EXTENSION = re.compile(r"\.[a-z0-9]{1,5}$")
_LETTERS = re.compile(r"[A-Za-z]+")


def _double_surnames(raw: str, given: Callable[[str], bool]) -> list[tuple[str, str]]:
    """The pairs of words a raw text joins into a double surname, lower case;
    ``given`` tells a first name, which one with spaces needs beside it."""
    pairs: list[tuple[str, str]] = []
    for segment in _plain(raw).split("/"):
        lower = _EXTENSION.sub("", segment.lower())
        if _PARTED.search(lower):
            pairs += _JOINED.findall(lower)
        for match in _SPACED.finditer(segment):
            beside = _LETTERS.findall(segment[: match.start()])[-1:]
            beside += _LETTERS.findall(segment[match.end() :])[:1]
            if any(given(word.lower()) for word in beside):
                pairs.append((match.group(1).lower(), match.group(2).lower()))
    return pairs


def _joined_to_another(
    seeker: Seeker, raws: Iterable[str], first_names: frozenset[str] = frozenset()
) -> bool:
    """Whether ``raws`` join the surname of a seeker whose own is double to a
    part that is not their other one: another person's double surname. Łódź's
    app lists Góralczyk - Niewiadomska Małgorzata (MOPS) beside the councillor
    Niewiadomska-Cudak Małgorzata, and two of the councillor's three files
    were the other's (11-13). A seeker of one surname may have taken a second:
    Łódź's councillor Bartosiak files as Bartosiak-Sikorzyńska."""
    parts = [stem(p) for p in re.split(r"[-\s]+", seeker.surname) if p]
    if len(parts) < 2:
        return False

    def given(word: str) -> bool:
        return _first_name(word, first_names) or any(
            _word(form).search(word) for form in _first_forms(seeker.first) if form
        )

    for raw in raws:
        for a, b in _double_surnames(str(raw or ""), given):
            for mine, other in ((a, b), (b, a)):
                if not _word(seeker.last).search(mine):
                    continue
                if not (
                    any(_word(p).search(other) for p in parts)
                    or given(other)
                    or other in _NOT_NAMES
                    or OFFICE.search(other)
                    or DECLARATION.search(other)
                    or ASSETS.search(other)
                ):
                    return True
    return False


#: `_whose`'s answers that a surname is somebody else's.
_NOT_THEIRS = ("another", "namesake")


def _named(
    text: str,
    url: str,
    seekers: list[Seeker],
    raws: Iterable[str] = (),
    first_names: frozenset[str] = frozenset(),
) -> tuple[list[tuple[Seeker, bool]], bool]:
    """The seekers ``text`` names (with whether by first name too), and whether
    it named one only as somebody else of their surname (`_whose`)."""
    raws = list(raws)
    found = [(s, *s.named_in(text, url, first_names)) for s in seekers]
    named = [(s, first) for s, last, first in found if last]
    kept = [
        (s, first)
        for s, first in named
        if (first or _whose(s, raws, first_names) not in _NOT_THEIRS)
        and not _of_the_other_sex(s, text)
        and not _joined_to_another(s, raws, first_names)
    ]
    return kept, len(kept) < len(named)


def named_by(
    raw: str, seekers: list[Seeker], first_names: frozenset[str] = frozenset()
) -> tuple[list[tuple[Seeker, bool]], bool]:
    """`_named` for a raw text that stands alone, a register record's subject
    ("Oświadczenie majątkowe za 2025 rok radnej Anny Piotrowskiej")."""
    return _named(fold(raw), "", seekers, [raw], first_names)


#: A council's register or list, when the seekers' offices name none.
_COUNCIL = re.compile(r"(?:^| )(?:radn\w*|rad[ay])(?= |$)")


def is_council(name: str, prefer: re.Pattern[str] | None = None) -> bool:
    """Whether a register or list of this name is the seekers' own council's:
    ``prefer`` (`office_terms`) names it, or, without one, its councillors."""
    return bool((prefer or _COUNCIL).search(fold(name)))


#: Entries of a council's register or list that name nobody, opened newest
#: first: one may hold the whole council's files, each named by its
#: councillor alone.
UNNAMED_ENTRIES = 3


@dataclass(frozen=True)
class Entry:
    """A register's or a document list's entry, before its files are read: a
    call or a page each (FINN e-Urząd, Wrota Lubelszczyzny)."""

    #: What the entry says it is: "Oświadczenie majątkowe za 2025 rok radnej
    #: Anny Piotrowskiej", or "Dokument za 2025 rok - Adamczuk Agnieszka".
    subject: str
    #: When it was filed, ISO: newest first.
    date: str
    #: Whether it stands in the seekers' own council's register or list.
    council: bool
    #: The register or list it stands in.
    group: str


def entries_to_open(
    entries: list[Entry],
    seekers: list[Seeker],
    first_names: frozenset[str] = frozenset(),
    per_person: int = 3,
    opened: Counter[tuple[str, str]] | None = None,
) -> list[int]:
    """Which ``entries`` may hold the seekers' files, by index, newest first
    and the council's before the rest: those whose subject names a seeker by
    first name too, ``per_person`` a person; in the council's also, for a
    person nothing else names so, those that name their surname alone, and the
    newest `UNNAMED_ENTRIES` of a group that name nobody. Elsewhere (staff,
    the mayor among them) a surname alone is as likely a namesake's.
    ``opened`` counts by person what a walk has opened already, and is kept.
    """
    opened = Counter() if opened is None else opened
    order = sorted(range(len(entries)), key=lambda i: entries[i].date, reverse=True)
    order.sort(key=lambda i: not entries[i].council)
    chosen: list[int] = []
    unnamed: Counter[str] = Counter()
    surname_only: list[tuple[int, list[Seeker]]] = []
    for i in order:
        entry = entries[i]
        named, namesake = named_by(entry.subject, seekers, first_names)
        # A person once an entry, however many of their candidacies seek them:
        # Strzelin's mayor, a seeker five times, had her first record count
        # five and got that one alone; Mierzęcice's wójt, sought for 2014, 2018
        # and 2024, had one article opened, counted three times (11-13).
        firsts = list(dict.fromkeys(s.name for s, first in named if first))
        if firsts:
            if any(opened[name] < per_person for name in firsts):
                opened.update(firsts)
                chosen.append(i)
        elif not entry.council:
            continue
        elif named:
            surname_only.append((i, [s for s, _ in named]))
        elif (
            not namesake
            and not names_somebody(entry.subject)
            and unnamed[entry.group] < UNNAMED_ENTRIES
        ):
            unnamed[entry.group] += 1
            chosen.append(i)
    by_surname: Counter[tuple[str, str]] = Counter()
    for i, who in surname_only:
        wanting = list(
            dict.fromkeys(
                s.name
                for s in who
                if not opened[s.name] and by_surname[s.name] < per_person
            )
        )
        if wanting:
            by_surname.update(wanting)
            chosen.append(i)
    return chosen


#: A system's timestamp in a file's row, seconds or not: the publication
#: record starts there.
_RECORDED = re.compile(r"\d{4}-\d{2}-\d{2},? \d{1,2}:\d{2}(?::\d{2})?")


def _before_record(row: str) -> str:
    """A file's row up to its publication record, whose names say who entered
    the file, not whose it is: Kraków's declaration cards list each version as
    "zobacz 1.11 MB 2024-05-22 13:23:37 AGATA MICHALISZYN 1 (Najnowsza)", and
    that name took every councillor's PDF from them (11-01: none of Kraków's
    86 candidacies found); Czeladź's file tables end each row "2026-08-25
    14:35 Wolak Beata - Wydział Organizacyjno - Administracyjny" (11-13: none
    of 21). Warka's "Wytworzył: Grzegorz Szydło Udostępnił: Fronczek Mariusz
    (2024-03-13 12:57:47)" keeps its declarant."""
    found = _RECORDED.search(row)
    return row[: found.start()] if found else row


#: A link's tiers, nearest first: (folded text, raw texts, its address's words).
_Tiers = tuple[tuple[str, tuple[str, ...], str], ...]


def _may_be_theirs(
    seeker: Seeker,
    raws: Iterable[str],
    wider: Iterable[str],
    people: list[list[str]],
    first_names: frozenset[str],
) -> bool:
    """Whether a link whose tier (``raws``) names the seeker by surname alone
    may be theirs: nobody else is named in full there (``people``), and a wider
    tier, or the page's title, gives the surname to nobody else ("/nowak.pdf"
    beside "Jan Nowak | radny"). Their own initial stands against another
    initial there, not against another first name ("m_nowak.pdf" under "Maria
    Nowak")."""
    if any(_another(seeker, person) for person in people):
        return False
    there = _whose(seeker, wider, first_names)
    return there not in _NOT_THEIRS or (
        there == "namesake" and _whose(seeker, raws, first_names) == "initial"
    )


def _tiers_name(
    tiers: _Tiers,
    people: list[list[str]],
    seekers: list[Seeker],
    page_title: str,
    first_names: frozenset[str],
    *,
    initials: bool,
    page_people: list[Seeker],
    unparted: tuple[str, str],
) -> tuple[list[tuple[Seeker, bool]], bool]:
    """The seekers the nearest tier naming anybody names (with whether by first
    name too), and whether the link is somebody else's (`candidates`): also
    when its label or its file's own name names a person in full (``people``,
    `people_in`) no seeker could be, and when a tier gives an initial and a
    surname none of ``page_people`` could be (`_initialled_elsewhere`).
    ``unparted`` is the label and the address before their words were parted: a
    surname found only then ("NowakJ - 2025.pdf") takes the first name from the
    row, the heading or the title that has it."""
    sought = page_people or seekers
    for i, (text, raws, url) in enumerate(tiers):
        here = people if i == 0 else []
        named, namesake = _named(text, url, seekers, raws, first_names)
        theirs = [
            (s, first)
            for s, first in named
            if not any(_second_name_differs(s, person, first_names) for person in here)
        ]
        namesake = namesake or len(theirs) < len(named)
        named = theirs
        if named and EXPLANATION.search(text):
            return [], True  # their letter, no declaration
        if named:
            wider = [r for _, rs, _ in tiers[i + 1 :] for r in rs] + [page_title]
            named = [
                (
                    s,
                    first
                    or (i == 0 and not s.named_in(*unparted)[0])
                    and _whose(s, wider, first_names) == "own",
                )
                for s, first in named
                if first or _may_be_theirs(s, raws, wider, here, first_names)
            ]
            return named, not named
        if (
            namesake
            or names_somebody(raws[0], initials=initials)
            or _initialled_elsewhere(raws[0], page_people)
            or any(
                not any(_may_be(s, person, bool(page_people)) for s in sought)
                for person in here
            )
        ):
            return [], True
    return [], False


def _captioned(
    link: LinkContext, seekers: list[Seeker], first_names: frozenset[str]
) -> list[tuple[Seeker, bool]]:
    """The seekers the title of the link's table names by first name too, when
    nothing nearer named anybody (`candidates`). A title can only give a file to
    its person: one naming nobody sought, or naming them as anything but
    themselves, takes nothing from the page's title below (round 1's breadcrumb
    joined into the heading did, 11-13)."""
    text = fold(link.caption)
    if not text or EXPLANATION.search(text):
        return []
    named, _ = _named(text, "", seekers, [link.caption], first_names)
    return [(s, True) for s, first in named if first]


def candidates(
    page_url: str,
    page_title: str,
    links: list[LinkContext],
    seekers: list[Seeker],
    *,
    first_names: frozenset[str] = frozenset(),
    lender: tuple[str, str] | None = None,
    declared: bool = False,
    owner: str = "",
    trail: str = "",
) -> list[Candidate]:
    """Document links on one page that name one of the seekers, or that name nobody.

    A link names whoever its label (or address) names; failing that, its row or
    list item; failing that, the heading over it; failing that, a seeker its
    table's title names by first name too (`_captioned`); failing that, the page's title
    (a page about one person, "Jan Kowalski - oświadczenia majątkowe", lends that
    person its documents). A tier that names somebody who is not a seeker ends
    the search: the link is theirs, not anybody's from a wider tier. So does one
    that names a seeker's surname only as somebody else's (``first_names``, the
    first names' stems, tell "Jan Nowak" from Adam; `_whose`), and a file
    whose own name is somebody else's ("NowakJan_2025.pdf", `people_in`).
    Documents on a declarations page that name nobody at all (one file for the
    whole council, or labels like "za 2023") come back with an empty ``key``.
    A file in the site's menus, header, footer or sidebars (``frame``) is
    nobody's by where it stands: only its own words make it somebody's.
    ``owner`` is the one filer the page's fields name (`person_page`): when
    nobody sought, their files are nobody else's either. ``trail`` is the
    page's breadcrumb ("Organa > Oświadczenia majątkowe > Rok 2025"): when it
    says declarations, the files in the page's own content are declarations
    whatever they are labelled, and it names nobody.
    """
    title = fold(page_title)
    in_title, namesake_titled = _named(title, "", seekers, [page_title], first_names)
    title_names = {s.name for s, _ in in_title}
    page_people = (
        [s for s in seekers if s.name in title_names] if len(title_names) == 1 else []
    )
    # ``declared``: the walk came here through a declarations section
    # (`_Frontier.declared`), whatever the title says.
    titled = bool(DECLARATION.search(title) or ASSETS.search(title))
    # An address can say what a title does not: Podkarpackie's councillors
    # stand on /oswiadczenia-majatkowe/2025/radni-wojewodztwa, titled "Radni
    # Województwa", each file labelled with a name alone (11-01: 39 named, none
    # taken). Enough for the files a page names people in; it lends nobody a
    # file that names nobody.
    address = url_words(page_url)
    filed_under = bool(DECLARATION.search(address) and ASSETS.search(address))
    # So can a breadcrumb: Alfa TV, 2ClickPortal, SkyCMS and BIPv2 title a
    # page with its person or the office alone and say only there that it
    # stands under "Oświadczenia majątkowe" (11-13: none of powiat żniński's
    # 18 candidacies found). It says where the page's files stand, not whose
    # they are: in their heading, Alfa TV's "Pobrań" over a file and the crumbs
    # "Organa > Oświadczenia majątkowe" read as a name, "Pobrań Organa", and
    # Myślibórz's councillors lost their own files to it.
    stands = fold(trail) if DECLARATION.search(fold(trail)) else ""
    # A page of blank forms names nobody, and its files are nobody's either
    # (11-01: Wielkopolska's "Formularze oświadczeń majątkowych", Grudziądz's
    # /artykul/wzor-oswiadczenia-majatkowego-dla-radnego, ~250 candidacies
    # left unconfirmed with nothing but forms).
    page_path = _DIGITS.sub(" ", fold(decode_url(path_of(page_url))))
    # So is a list of the people who must file (Łódź's, `OBLIGED`).
    forms_page = any(
        rule.search(text) for rule in (FORMS, OBLIGED) for text in (title, page_path)
    )
    # And a request for public information, whatever it asks about: Brzostek
    # keeps each request about its mayor's declarations, and the answer, on the
    # request's page ("Wniosek SO.1431.58.2026.pdf"), and six seekers got them
    # as their unnamed files once a case code's capitals named nobody (11-13).
    asks_information = any(
        PUBLIC_INFORMATION.search(text) for text in (title, page_path)
    )
    # A page about one person nobody seeks ("... - B. Kułacz - Stan majątkowy na
    # 31.12.2025 r."): its files are theirs, whatever the labels say. Unless a
    # seeker could be that person in a form named_in misses ("J. Kaczmarka").
    # Braniewo's "Dariusz Lis - Oświadczenia majątkowe" gave his files to three
    # 2014 councillors nothing named, Żywiec's "Marek Czul - ..." its to Maciej
    # Gibas (11-13).
    # Or a page whose "Imię"/"Nazwisko" fields name its one filer
    # (``owner``, `person_page`), nobody the walk seeks, and no link saying a
    # seeker's declaration led to: bip.warszawa.pl's declaration pages are
    # each one person's, and a district's councillors the walk found nothing
    # for were given another filer's files, labelled "Pobierz"
    # (skurska_jadwiga_coroczne_2025.pdf), as nobody's (11-13).
    title_somebody = not title_names and (
        namesake_titled
        or (bool(owner) and lender is None)
        or any(
            not _could_be(seekers, initial, word)
            for initial, word in initialled_names(page_title)
        )
        or person_named(page_title, first_names)
    )
    # A letter explaining one's declaration lends nobody its file.
    if any(fold(part).startswith("wyjasnien") for part in page_title.split("|")):
        page_people, title_somebody = [], True
    # A page the walk reached through a link saying one seeker's declaration
    # (``lender``, `declarants`) is theirs when its title names nobody:
    # Rybnik's "Pokaż" opens a page titled "Radni" with the person in a form
    # field and the file labelled "Oświadczenie majątkowe".
    lent = lender is not None and not title_names and not title_somebody
    if lent:
        page_people = [s for s in seekers if s.name == lender]
    out: list[Candidate] = []
    for link in links:
        if not is_document_url(link.url) or _AKCESSNET_PAGE.search(link.url):
            continue
        # A term's switch, no document: powiat ostrowski's person pages head
        # "Wybierz kadencję: VII VI V" (?act=kadencja&id=5), and the switches
        # took each person's three slots (11-13).
        if _ROMAN.fullmatch(link.anchor.strip()):
            continue
        # The path's words, not the host's: "piotr" in powiat-piotrkowski-api's
        # name is nobody's first name.
        anchor, path = _parted(link.anchor), _file_path(link.url)
        address = _DIGITS.sub(" ", fold(path))
        label = _DIGITS.sub(" ", fold(anchor)) + " " + address
        # The label and the file's own name, not the folders above it: Olsztyn
        # keeps every file under /attachment/informacja/ (11-05), and
        # "informacj" there made each councillor's declaration a blank form.
        named_as = (
            fold(link.anchor) + " " + _DIGITS.sub(" ", fold(path.rsplit("/", 1)[-1]))
        )
        if BLANK_FORM.search(named_as) or OBLIGED.search(named_as):
            continue
        # A file in the site's frame (a menu, the header or footer, a sidebar:
        # `LinkContext.frame`) stands on every page: no page lends it, and it
        # is a declaration that names nobody only when its own label or name
        # says so. Karczew's left menu lent its "Statut" to each councillor
        # whose page it framed; Lwówek Śląski's lent the banner rodo.pdf to the
        # one seeker a link to its declarations page named (11-13).
        site_file = link.frame and not ASSETS.search(named_as)
        around = " ".join(fold(x) for x in (link.anchor, link.row, link.heading))
        around += " " + address
        # What the link and the page's breadcrumb say of it; the breadcrumb
        # for the files of the page's own content, not the frame's.
        said = (
            f"{around} {stands}"
            if stands and is_file_link(link.url) and not link.frame
            else around
        )
        row = _before_record(link.row)
        tiers = (
            (label, (anchor, path), address),
            (fold(row), (row,), ""),
            (fold(link.heading), (link.heading,), ""),
        )
        named, somebody_else = _tiers_name(
            tiers,
            people_in(anchor, first_names) + people_in(_file_name(path), first_names),
            seekers,
            page_title,
            first_names,
            initials=not page_people,
            page_people=page_people,
            unparted=(
                f"{fold(link.anchor)} {url_words(path_of(link.url))}",
                url_words(path_of(link.url)),
            ),
        )
        if FORMS.search(fold(link.row) + " " + fold(link.heading)):
            # In a row or under a heading of blank forms a file is nobody's,
            # whoever the heading names besides: powiat ostrowski's header
            # "Wzory druków: Radni, Członkowie Zarządu" swallows its page, the
            # person's name too, and took the slots of 10 (11-13).
            named, somebody_else = [], True
        elif (
            not named
            and not somebody_else
            and not site_file
            and (captioned := _captioned(link, seekers, first_names))
        ):
            named = captioned
        elif not named and not somebody_else and page_people and not site_file:
            named = [(s, s.named_in(title)[1] or lent) for s in page_people]
        declaration_like = bool(
            DECLARATION.search(said)
            or ASSETS.search(said)
            or titled
            # Reached through the section, not titled so: its files alone,
            # not each "?id=" menu link (Strzegom's "Wybory 2025 Prezydent").
            or (declared and is_file_link(link.url))
            or filed_under
            or STATED_AS_OF.search(fold(link.anchor))
        )
        base = _base_score(declaration_like, link.url, said)
        context = " | ".join(x for x in (link.row, link.heading) if x)[:400]
        for seeker, first in named:
            out.append(
                Candidate(
                    seeker.key,
                    link.url,
                    link.anchor,
                    context,
                    page_url,
                    declaration_like,
                    first,
                    base + (2 if first else 0),
                    any(_word(name).search(around) for name in seeker.own if name),
                )
            )
        # A page's files that name nobody are the seekers' to look inside when
        # the page says declarations, not "majątek" alone: Brzeziny's tender
        # "... sprzedaż składników majątku ruchomego powiatu" went to 18 people,
        # Grudziądz's list of property appraisers to 14 (11-13).
        unnamed = (
            not named
            and not somebody_else
            and not title_somebody
            and not forms_page
            and not asks_information
            and not site_file
            and not WORD_FILE.search(f"{link.anchor} {path.rsplit('/', 1)[-1]}")
            and (declared or bool(DECLARATION.search(title)))
            and bool(ASSETS.search(said) or ASSETS.search(title))
            and is_file_link(link.url)
        )
        if unnamed:
            out.append(
                Candidate(
                    "", link.url, link.anchor, context, page_url, True, False, base
                )
            )
    return out


def choose(
    found: list[Candidate], seekers: list[Seeker], per_person: int, unnamed_cap: int
) -> dict[str, list[Candidate]]:
    """What to download for each seeker.

    Declaration-like links only. When some of a seeker's links carry their first
    name too, only those: a namesake's or a relative's form shares the surname;
    and when some of those carry their middle name too, only those: Grudziądz
    files two Krzysztof Kosińskis, the seeker's as "krzysztof roman kosinski"
    (11-13). Seekers nothing names get the unit's unnamed declaration files, at
    most ``unnamed_cap`` of them, for the OCR step to look inside.
    """
    picked: dict[str, list[Candidate]] = {}
    for seeker in seekers:
        own = [c for c in found if c.key == seeker.key and c.declaration_like]
        firsts = [c for c in own if c.first_name]
        middles = [c for c in firsts if c.middle]
        ranked = sorted(middles or firsts or own, key=lambda c: -c.score)
        urls: list[Candidate] = []
        for c in ranked:
            if same_file(c.url) not in {same_file(u.url) for u in urls}:
                urls.append(c)
            if len(urls) >= per_person:
                break
        if urls:
            picked[seeker.key] = urls
    unnamed = sorted(
        {
            same_file(c.url): c for c in found if c.key == "" and c.declaration_like
        }.values(),
        key=lambda c: -c.score,
    )
    if unnamed and unnamed_cap > 0:
        for seeker in seekers:
            if seeker.key not in picked:
                picked[seeker.key] = [
                    Candidate(
                        seeker.key,
                        c.url,
                        c.anchor,
                        c.context,
                        c.page_url,
                        True,
                        False,
                        c.score,
                    )
                    for c in unnamed[:unnamed_cap]
                ]
    return picked


def satisfied(
    found: list[Candidate],
    seekers: list[Seeker],
    per_person: int,
    files: Container[str] = frozenset(),
) -> bool:
    """Every seeker has ``per_person`` declaration-like files with their first name.

    A file is a link whose address says so, or one the walk asked for and got a
    file back (``files``, normalised). Another ``?id=`` link may be a page with
    the file on it: Grójec's "Oświadczenie majątkowe za rok 2024", three to a
    councillor, ended the walk before it read one (11-01, 179 candidacies left
    with nothing but pages).
    """
    counts: dict[str, set[str]] = {}
    for c in found:
        if (
            c.declaration_like
            and c.first_name
            and (is_file_link(c.url) or normalize_url(c.url) in files)
        ):
            counts.setdefault(c.key, set()).add(same_file(c.url))
    return all(len(counts.get(s.key, ())) >= per_person for s in seekers)
