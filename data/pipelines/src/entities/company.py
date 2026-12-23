"""Data classes for representing companies and KRS entities."""

import re
from dataclasses import dataclass, field, replace
from functools import cache
from pathlib import Path
from typing import Literal, Optional


@dataclass(frozen=True)
class Source:
    """Represents a source of information for a company."""

    # TODO make sure you're supporting all the sources.
    source: Literal["wiki", "rejestr-io", "hardcoded", "api-krs"]
    source_krs: str | None = None
    reason: str | None = None

    def sort_key(self) -> tuple[str, str, str]:
        """The order a company's sources are listed in. They are collected in
        a set, which iterates in a different order every run."""
        return (self.source, self.source_krs or "", self.reason or "")


@dataclass(frozen=True)
class Owner:
    krs: Optional[str]
    teryt: Optional[str]
    #: Where the owner was read from. None is the register itself; "wiki" is
    #: the `udziałowcy` of the company's Wikipedia article, which `Companies`
    #: falls back to only where the register names no owner at all.
    source: Literal["wiki"] | None = None
    #: The stake in per cent, None where nobody states it
    #: (`scrapers.krs.stakes`). Like `until` it takes no part in whether two
    #: owners are one: the site keeps one relation per pair.
    share: float | None = field(default=None, compare=False)
    #: The day the register struck the owner out, for one of
    #: `Company.former_parents`.
    until: str | None = field(default=None, compare=False)


def add_owner(owners: list[Owner], owner: Owner) -> bool:
    """Lists `owner`, unless it is there already, in which case it lends the
    one there a stake it lacks. Returns whether it was new."""
    for i, known in enumerate(owners):
        if known == owner:
            if known.share is None and owner.share is not None:
                owners[i] = replace(known, share=owner.share)
            return False
    owners.append(owner)
    return True


#: The commercial company forms, spelled out, as a name in the register ends
#: with them. Spelled loosely because the register is: "SPÓLKA AKCYJNA",
#: "OGRANICZONA ODPOWIEDZIALNOŚCIĄ" and "KOMANDYTOWA- AKCYJNA" all occur in it.
_COMMERCIAL_FORMS = (
    r"(?:PROSTA\s+)?SP[ÓO][ŁL]KA\s+AKCYJNA",
    r"SP[ÓO][ŁL]KA\s+KOMANDYTOW[OA]\s*-?\s*AKCYJNA",
    r"SP[ÓO][ŁL]KA\s+Z\s+OGRANICZON[ĄA]\s+ODPOWIEDZIALNO[ŚS]CI[ĄA]",
    r"SP[ÓO][ŁL]KA\s+Z\s+O\.\s*O\.?",
    r"SP[ÓO][ŁL]KA\s+KOMANDYTOWA",
    r"SP[ÓO][ŁL]KA\s+JAWNA",
    r"SP[ÓO][ŁL]KA\s+PARTNERSKA",
)

#: The same, abbreviated, the way an article or a person writes them - and
#: now and then the register, "KIELECKA GIEŁDA ROLNA S.A.".
_ABBREVIATED_FORMS = (
    r"SP\.\s*Z\s*O\.\s*O\.?",
    r"SP\.\s*K\.?",
    r"SP\.\s*J\.?",
    r"S\.\s*K\.\s*A\.?",
    r"S\.\s*A\.?",
    r"SA",
)

#: One of them at the very end of a name. A form spelled out may follow a
#: space, a dash, a comma or a closing quote - '"OKNOTAR"SPÓŁKA Z OGRANICZONĄ
#: ODPOWIEDZIALNOŚCIĄ' is how the register spells that one. An abbreviation
#: only a space or a comma: "AGENCJA INWESTYCYJNA CORP-SA" is a name, and
#: "ZAKSA" a volleyball club rather than "ZAK" plus "SA".
_TRAILING_FORM = re.compile(
    r"(?:(?:\s*[-–—,]\s*|\s+|(?<=[\"”]))(?:"
    + "|".join(_COMMERCIAL_FORMS)
    + r")|(?:\s*,\s*|\s+)(?:"
    + "|".join(_ABBREVIATED_FORMS)
    + r"))\.?\s*$",
    re.IGNORECASE,
)

#: What the register appends to a company being wound up: part of its name for
#: as long as that lasts (KSH art. 274), and worth a reader's knowing.
_STATUS = (
    r"W\s+(?:LIKWIDACJI|RESTRUKTURYZACJI"
    r"|UPAD[ŁL]O[ŚS]CI(?:\s+(?:LIKWIDACYJNEJ|UK[ŁL]ADOWEJ))?)"
)
_TRAILING_STATUS = re.compile(
    r"(?:\s*[-–—,]\s*|\s+|(?<=[\"”]))(?P<quoted>[\"„”]\s*)?"
    rf"(?P<status>{_STATUS})(?(quoted)[\"”])\.?\s*$",
    re.IGNORECASE,
)


def _nested(text: str, opening: str, closing: str) -> bool:
    """Whether the quotes in `text` open and close in pairs.

    One character can open and close, as '"' does, so a quote after a space
    (or at the start) is read as opening one and any other as closing one."""
    depth = 0
    for i, char in enumerate(text):
        if opening == closing == char:
            if i == 0 or text[i - 1].isspace() or text[i - 1] in "(-":
                depth += 1
            else:
                depth -= 1
        elif char == opening:
            depth += 1
        elif char == closing:
            depth -= 1
        if depth < 0:
            return False
    return depth == 0


#: Quotes that wrap a whole name, opening and closing.
_QUOTES = (('"', '"'), ("„", "”"), ("„", '"'), (",,", "''"))


def _unquoted(name: str) -> str:
    """The name inside one pair of quotes that wraps all of it, else the name.

    '"PKP INTERCITY"' is PKP INTERCITY, and '"PRZEDSIĘBIORSTWO KOMUNALNE
    "SANIKOM""' is PRZEDSIĘBIORSTWO KOMUNALNE "SANIKOM", but '"KZN" -
    "LUBUSKIE"' is two quoted words and stays as it is."""
    for opening, closing in _QUOTES:
        if not (name.startswith(opening) and name.endswith(closing)):
            continue
        inner = name[len(opening) : len(name) - len(closing)].strip()
        if inner and _nested(inner, '"', '"') and _nested(inner, "„", "”"):
            return inner
    return name


def short_name(name: str | None, legal_form: str | None = None) -> str | None:
    """A company's registered name, without the commercial form it ends with.

    "ORLEN SPÓŁKA AKCYJNA" is ORLEN, and "PKP INTERCITY" SPÓŁKA AKCYJNA is PKP
    INTERCITY: the form is a suffix the register requires and a reader does not
    need, and the quotes are the register's way of setting a name off from it.

    Only the commercial forms go. rejestr.io's own short name drops whatever
    the register files as the legal form, wherever it is the end of the name,
    and that is the noun of a good many names: OPOLSKA IZBA GOSPODARCZA came
    out as "OPOLSKA", KRAJOWA IZBA GOSPODARCZA as "KRAJOWA", POWIATOWY
    SAMODZIELNY PUBLICZNY ZAKŁAD OPIEKI ZDROWOTNEJ as "POWIATOWY". A chamber,
    a foundation, an association or an SPZOZ keeps its whole name here.

    It also dropped the status, and that is kept. "W LIKWIDACJI" is part of a
    name for as long as the company is being wound up, and the one thing on a
    page that says so: POLSKIE RADIO - REGIONALNA ROZGŁOŚNIA W SZCZECINIE "PR
    SZCZECIN" SPÓŁKA AKCYJNA W LIKWIDACJI is "... "PR SZCZECIN" W LIKWIDACJI".

    `legal_form` is the register's `formaPrawna`, where the caller has it. A
    body that is no spółka keeps the form its name ends with, which is somebody
    else's: ZWIĄZEK ZAWODOWY PRACOWNIKÓW ZAKŁADÓW AZOTOWYCH "PUŁAWY" S.A. is
    the union of an S.A., not one.

    Whitespace is collapsed, since the register breaks long names over lines.
    A name that would be left empty is returned whole.
    """
    if not name:
        return name
    base, statuses = _split_statuses(name, legal_form)
    return " ".join([base, *statuses])


def register_statuses(name: str | None) -> list[str]:
    """The statuses the register appends to a company's name, in its order.

    ["W LIKWIDACJI"] for TELEWIZJA POLSKA SPÓŁKA AKCYJNA W LIKWIDACJI, and
    none for a limited partnership whose partner is being wound up - see
    `short_name`. Read off the register's name, not the site's: `display_name`
    puts the town after the status.
    """
    if not isinstance(name, str) or not name:
        return []
    return _split_statuses(name)[1]


def _split_statuses(name: str, legal_form: str | None = None) -> tuple[str, list[str]]:
    """`short_name` without the statuses, and the statuses."""
    # "NIE OKREŚLONA - RDN" is a debtor listed with no form of its own on record.
    is_spolka = legal_form is None or bool(
        re.search("SPÓŁKA|NIE OKREŚLONA", legal_form.upper())
    )
    base = " ".join(name.split())
    statuses: list[str] = []
    while True:
        before = base
        while (status := _TRAILING_STATUS.search(base)) and base[
            : status.start()
        ].strip():
            statuses.insert(0, " ".join(status["status"].split()))
            base = base[: status.start()].strip()
        # Not when what is left ends in a status of its own: in "TARASY
        # OSIEDLE SPÓŁKA Z OGRANICZONĄ ODPOWIEDZIALNOŚCIĄ W LIKWIDACJI SPÓŁKA
        # KOMANDYTOWA" it is the partner being wound up, not the company.
        if (
            is_spolka
            and (form := _TRAILING_FORM.search(base))
            and (rest := base[: form.start()].strip())
        ):
            if not _TRAILING_STATUS.search(rest):
                base = rest
        base = _unquoted(base)
        if base == before:
            return base, statuses


#: What a name has in quotes, whichever pair the register typed.
_QUOTED = r"\"[^\"]*\"|„[^”\"]*[”\"]|,,[^'\"”]*(?:''|[\"”])"

#: A word only its neighbours tell from the ordinary one: I LICEUM is the first,
#: and the O of O PIO is Ojciec.
_NO_WORD = r"(?<!GIMNAZJUM )\bI(?= (?:LICEUM|GIMNAZJUM)\b)|(?<=ŚW\. )O(?= PIO\b)"

#: A status and the end of a legal form, with the errors the register types in
#: them: "W LIKIWIDACJI", "Z OOGRANICZONĄ ODPOWIEDZALNOŚCIĄ".
_TYPED_FORM = (
    r"\b(?:W )?U\w+[ŁL]O[ŚS]CI (?:LIKWIDACYJNEJ|UK[ŁL]ADOWEJ"
    r"|OBEJMUJĄCEJ LIKWIDACJĘ MAJĄTKU)\b"
    r"|\bW (?:LI[KW]\w+CJ?I|RESTRUKTURYZACJI|PRYWATYZACJI|U\w+[ŁL]O[ŚS]CI)\b"
    r"|\bZ ?O+G\w+CZ\w+ O\w+"
)

#: What is written small whole, whatever its words are elsewhere.
_SMALL = "|".join(
    (
        _TYPED_FORM,
        r"\b(?:(?:SP\. ?)?Z ?O\. ?O|N\. ?MED|M\. ?ST)\.",
        # "pod wezwaniem" and "świętego". A P.W. that opens a name is a firm.
        r"(?<= )(?:P\.? ?W|Ś)\.(?= \w)",
        r"\b(?:DR|HAB\.) NAUK \w+|\bWOJ\. (?:\w+-)?\w+KI\w+|\bA(?= PAULO\b)",
        # "1920r.", "A.i Z.Filipek", "Kaufdas.online".
        r"(?<=\d{4}) ?R\.|(?<=\w\.)(?:I(?= \w\.)|ONLINE\b)",
    )
)

#: The parts `title_case` reads a name in: what stays as it is, what is small, the
#: river of "W NAKLE N/NOTECIĄ", and otherwise the words.
_NAME_PARTS = re.compile(
    rf"(?P<kept>{_QUOTED}|{_NO_WORD})|(?P<small>{_SMALL})"
    r"|(?P<near>(?<= )[KN]/\w{2,})|(?P<word>[^\W\d_]+)"
)

#: What outside its quotes keeps a name in capitals: a quote without its pair, an
#: apostrophe in a word, a letter by a slash, a web address.
_ODD_PARTS = re.compile(
    r"[\"„”“]|,,|''|\w['’`´_]\w|\b\w/(?<! [KN]/)|/\w\b"
    r"|\w\.(?:PL|COM|EU|AI|TO)\b"
)

_NUMERAL = re.compile(r"(?=\w\w)X{0,3}(?:IX|IV|V?I{0,3})")


@cache
def _casing() -> dict[str, str]:
    """`company_words.txt`, by the word in capitals. One that only some companies
    write so is there by each one's KRS number and the word."""
    text = Path(__file__).with_name("company_words.txt").read_text(encoding="utf-8")
    casing = {}
    for line in text.splitlines():
        words = line.split()
        if words[-1].isdigit():
            word, *companies = words
            casing.update({f"{krs} {word.upper()}": word for krs in companies})
        elif words[0] != "#":
            casing.update({word.upper(): word for word in words})
    return casing


def _cased(part: re.Match[str], krs: str | None) -> str | None:
    """A part of a name in capitals as running text writes it; None if unsure."""
    word = part[0]
    before, after = part.string[: part.start()], part.string[part.end() :]
    if part["kept"]:
        return word
    if part["small"]:
        return word.lower()
    if part["near"]:
        return word[:2].lower() + word[2:].capitalize()
    casing = _casing()
    if own := casing.get(f"{krs} {word}"):
        return own
    if word == "K" and after[:2] == ". " and re.search(r"\bWE? \w+ $", before):
        return "k"  # W ZŁOTEJ K. SANDOMIERZA is near it.
    last = not re.sub(_TYPED_FORM, "", after).strip()
    if len(word) == 1 and (
        # An initial or a letter of "S.A.", and a number: "NR I", "MITHRA I".
        before[-1:].strip() or after[:1].strip() or before.endswith("NR ") or last
    ):
        return word
    if _NUMERAL.fullmatch(word):
        return word
    # Not after a hyphen: the MED. of TECH.-INNO.-MED. is a word of its own.
    dotted = after[:1] == "." and before[-1:] != "-"
    abbreviation = casing.get(word + ".", "") if dotted else ""
    if known := abbreviation[:-1] or casing.get(word):
        if last and known.islower() and len(word) < 4 and before[-1:] != "-":
            # A small word leads to another: FUNDUSZ ZALĄŻKOWY KPT is no captain's.
            return word
        starts = not re.search(r"\w", before) or after[:1] == "-"
        cased = known.capitalize() if starts and known.islower() else known
        return word if cased.istitle() and _spelled_out(word, before, after) else cased
    vowels = len(re.findall(r"[AEIOUYĄĘÓ]", word))
    if len(word) == 1 or not vowels:
        return None if after[:1] == "." else word
    if _spelled_out(word, before, after):
        return word
    return word.capitalize() if len(word) > 5 and vowels > 1 else None


def _spelled_out(word: str, *sides: str) -> bool:
    """Whether the words before or after it spell it out by their initials: PORT
    POLSKI OŚRODEK ROZWOJU TECHNOLOGII, AGENCJA REWITALIZACJI STARÓWKI ARS."""
    return len(word) > 2 and any(
        word in "".join(re.findall(r"\b[^\W\d_]", side)) for side in sides
    )


def title_case(name: str, krs: str | None = None) -> str:
    """The register's name in capitals, written the way running text writes it.

    MIEJSKI ZAKŁAD KOMUNIKACJI W OLSZTYNIE is Miejski Zakład Komunikacji w
    Olsztynie, and PGE ENERGIA CIEPŁA is PGE Energia Ciepła. What stands in
    quotes stays as it is, and so do Roman numerals and initials.

    Capitals do not say that PEC is an abbreviation and LAS a wood. A word
    without a vowel is taken for an abbreviation, and so is one the name spells
    out. One of six letters or more is not, unless `company_words.txt` has it
    (FBSerwis); a shorter one has to be there. A name with any other word comes
    back in capitals, which read better than "Pec", and so does one with a
    lower-case letter in it, which somebody typed.

    `krs` is the company's number, for a word the list writes one way in the names
    of a few companies alone: ECO is Energetyka Cieplna Opolszczyzny only there.
    """
    if name != name.upper() or _ODD_PARTS.search(re.sub(_QUOTED, " ", name)):
        return name
    written, end = "", 0
    for part in _NAME_PARTS.finditer(name):
        cased = _cased(part, krs)
        if cased is None:
            return name
        written += name[end : part.start()] + cased
        end = part.end()
    return written + name[end:]


def town_case(town: str) -> str:
    """A town as running text writes it: "Kostrzyn nad Odrą", "Świecie n/Wisłą",
    "Polichna II", and "m. Szczecin", as the register has some cities."""
    small = r"^M\.( ?St\b)?|(?<= )(?:[KN][/.]|(?:Koło|Na|Nad)\b)"
    cased = re.sub(small, lambda part: part[0].lower(), town.title())
    return re.sub(r"\b[IVX][ivx]+\b", lambda part: part[0].upper(), cased)


def display_name(
    name: str | None, city: str | None, krs: str | None = None
) -> str | None:
    """What to call a company, given that its name may not be its own.

    Municipal companies are named after what they do, and every town has one:
    24 companies are called "Przedsiębiorstwo Energetyki Cieplnej", 19 "Zakład
    Gospodarki Komunalnej", and three separate registrations - 0000095420,
    0000825316 and 0000030563 - are all called exactly "Zakład Utylizacji
    Odpadów". 96 names are shared by more than one company. Nothing about them
    is duplicated in the register; they simply cannot be told apart on a page,
    which is what the note reading "Zakład utylizacji odpadów jest wypisany dwa
    razy" is about.

    The town settles it, so the town goes in the name where the name does not
    already carry it. The check is a plain substring one, which catches the
    common "... w Olsztynie" wording but not "... w Łodzi", where Polish
    declension changes the stem. Getting that wrong repeats the town, which is
    untidy rather than wrong.

    A name the register gives in capitals is put into title case (`title_case`),
    but not one whose own bracket ends it: the site takes a last bracket with
    small letters in it for the town.
    """
    if not name:
        return name
    if city and city.upper() not in name.upper():
        return f"{title_case(name, krs)} ({city})"
    return name if name.endswith(")") else title_case(name, krs)


@dataclass
class Company:
    """Represents a company entry from a KRS (National Court Register) search.

    It is the standard model of the company in our pipeline."""

    krs: str
    name: str | None = None
    city: str | None = None
    teryt_code: str | None = None
    nip: str | None = None
    regon: str | None = None
    activity: list[str] = field(default_factory=list)
    #: The register's `formaPrawna`, verbatim. Carried because it is the only
    #: thing that identifies the 243 `samodzielny publiczny zaklad opieki
    #: zdrowotnej` hospitals: they sit in the associations register, which has
    #: no `przedmiotDzialalnosci`, so they reach the site with an empty
    #: `activity` and no PKD rule can ever place them. See
    #: `entities.company_categories`.
    form: str | None = None
    sources: list[Source] = field(default_factory=list)
    children: list[str] = field(default_factory=list)
    parents: list[Owner] = field(default_factory=list)
    #: Who set the foundation or association up, where a public body did - see
    #: `scrapers.krs.researched_owners.PUBLIC_FOUNDERS`. Kept apart from
    #: `parents` because a founder holds no shares: nothing that reads the
    #: ownership graph (the flag's propagation, the children lists, the
    #: Wikipedia fallback for a company with no owner) should take it for one.
    #: The site still lists it under „Właściciele”, labelled as the founder.
    #: Not `founders`: a company sent straight from `Companies` carries its own
    #: fields to the ingest, where `founders` is the payload's list of KRS
    #: numbers.
    founded_by: list[Owner] = field(default_factory=list)
    #: The public owners a company that is private now had, each with the day
    #: it left (`Owner.until`) - see `CompaniesKRS.add_former_owners`. Kept
    #: apart from `parents` so that nothing counts one as an owner: the company
    #: stays private (decision on 2026-12-23). Not `former_owners`, for the
    #: reason `founded_by` is not `founders`.
    former_parents: list[Owner] = field(default_factory=list)
    is_public: bool = False
    #: Which kind of organ supervises the company, normalised - see
    #: `scrapers.krs.organs.SUPERVISION_KINDS`. None is "no odpis was read
    #: for this company", which is not the same as its "brak", meaning the
    #: odpis listed no supervisory organ at all.
    #:
    #: Distinct from `entities.company_bodies.supervisory_body`, which reads
    #: the *legal form* and answers whether a seat is paid. This reads the
    #: register's own `dzial2.organNadzoru`, which is finer but incomplete -
    #: 719 of 1,192 SPZOZ file no organ at all - so it reports rather than
    #: decides. See `scrapers.krs.organs`.
    supervisory_organ: str | None = None
    #: The company's own article on pl.wikipedia.org, when one gives its KRS
    #: number and agrees about its name - see `wiki_articles_for` in
    #: `analysis.interesting`.
    #: Only `Companies` sets it; the register knows nothing of Wikipedia.
    wikipedia: str | None = None
    #: That article's categories, without the "Kategoria:" prefix: the
    #: sector a reader filed the company under, which
    #: `entities.company_categories` reads beside the PKD codes.
    wiki_categories: list[str] = field(default_factory=list)
    #: The Treasury's share in the company as Prokuratoria's list prints it
    #: ("100", "9.09"), for a company the list names; None for one it does
    #: not - see `scrapers.krs.data.treasury_stakes`. What files a company
    #: under `skarb-panstwa` (`entities.company_categories`).
    treasury_share: str | None = None
    #: Who the list says holds it, each with its part - the Treasury, KOWR or
    #: KZN (`scrapers.krs.data.treasury_owners`) - whom
    #: `analysis.interesting.draw_the_treasury` makes the company's owners.
    treasury_owners: list[Owner] = field(default_factory=list)

    def __post_init__(self):
        """Ensures the KRS ID is zero-padded to 10 digits."""
        self.krs = str(self.krs).zfill(10)


def on_the_treasury_list(share: object) -> bool:
    """Whether a `Company.treasury_share` read back from an output says the
    list names the company: a frame gives NaN, not None, for one it does not."""
    return isinstance(share, str) and bool(share)


@dataclass
class KorytaCompany:
    """A company (place node) already submitted to koryta.pl.

    Read back from a Firestore export so that migrations can target only the
    companies that already exist on the site, mirroring `entities.person.Koryta`.
    """

    id: str
    krs: str | None = None
    # Whether the node is currently published on koryta (has a current revision).
    is_approved: bool = False

    def __post_init__(self):
        if self.krs is not None:
            self.krs = str(self.krs).zfill(10)


@dataclass
class WikiShareholder:
    """One owner a Wikipedia infobox lists under `udziałowcy`.

    `name` is the entry as the article writes it, with its links reduced to
    their text and its references and stake taken out. `article` is the article
    it links to, when it links to exactly one, and `share` the stake in per
    cent, when the article gives one.

    The last three say who the entry is, and at most one of them is set:
    `skarb_panstwa` for the Polish Treasury, `krs` for a company whose own
    article gives its KRS number, `teryt` for a gmina, powiat or wojewodztwo.
    `scrapers.wiki.shareholders` fills them from the dump - through the link,
    or through an article titled the way the entry is written - and `Companies`
    tries what is left against the TERYT register by name. An entry none of
    them reaches is a person, a fund or a foreign company, and stays a name.
    """

    name: str
    article: str | None = None
    share: float | None = None
    krs: str | None = None
    teryt: str | None = None
    skarb_panstwa: bool = False


@dataclass
class Wikipedia:
    name: str
    content_score: int
    #: The KRS number the infobox gives, ten digits, as `clean_krs` reads it.
    #: Older files hold the field as written instead - "KRS 00000 12355",
    #: "Regon 363637905"; every one in the shared cache in 2026-10 does - so
    #: every reader still passes it through `clean_krs`, and the next change
    #: to that can be measured on them.
    krs: str | None
    city: str | None = None
    #: The article's title, as the dump has it. Two articles can give the same
    #: KRS number - a power station names its operator's - and the title is
    #: half of what tells them apart.
    title: str | None = None
    #: The article's address, built the way `entities.person.Wikipedia.source`
    #: is.
    source: str | None = None
    #: The infobox's `udziałowcy`, entry by entry, in the article's order.
    shareholders: list[WikiShareholder] = field(default_factory=list)
    #: The article's categories, without the "Kategoria:" prefix.
    categories: list[str] = field(default_factory=list)


@dataclass
class KRS:
    """
    Represents a manually curated KRS entry, often from multiple sources.
    Provides methods for merging and handling different representations.
    """

    # TODO migrate id to krs for consistency
    id: str

    sources: set[str] = field(default_factory=set)
    teryts: set[str] = field(default_factory=set)
    ministry: str | None = None

    def __post_init__(self):
        """Ensures the KRS ID is zero-padded to 10 digits."""
        self.id = str(self.id).zfill(10)

    def parse(self, id: int | str) -> "KRS":
        """Creates a KRS instance from an ID."""
        return KRS(str(id).zfill(10))

    @staticmethod
    def from_blob_name(blob_name: str) -> "KRS":
        """Creates a KRS instance from a GCS blob name."""
        return KRS(blob_name.split("org/", maxsplit=1)[1].split("/", maxsplit=1)[0])

    def merge(self, other: "KRS") -> "KRS":
        """
        Merges another KRS instance into this one.

        Raises:
            ValueError: If the IDs or ministries are conflicting.
        """
        try:
            assert self.id == other.id
            assert (
                self.ministry == other.ministry
                or self.ministry is None
                or other.ministry is None
            )
        except AssertionError as e:
            raise ValueError(f"Failed to merge KRS: {self} {other}") from e
        return KRS(
            self.id,
            self.sources | other.sources,
            self.teryts | other.teryts,
            self.ministry or other.ministry,
        )

    def __str__(self) -> str:
        return f"{self.id}"

    def full_str(self) -> str:
        return f"KRS(id={self.id}, sources={self.sources}, teryts={self.teryts}"

    def __repr__(self) -> str:
        return self.__str__()

    def __hash__(self) -> int:
        return hash(self.id)

    def __eq__(self, other: object) -> bool:
        return isinstance(other, KRS) and self.id == other.id
