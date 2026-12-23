import unicodedata
from datetime import date, datetime
from enum import Enum
from typing import Optional

import dateparser
import regex as re

UPPER = "A-ZĘẞÃŻŃŚŠĆČÜÖÓŁŹŽĆĄÁŇŚÑŠÁÉÇŐŰÝŸÄṔÍŢİŞÇİŅ'"

LOWER = UPPER.lower()

MONTH_NUMBER = {
    "styczeń": 1,
    "luty": 2,
    "marzec": 3,
    "kwiecień": 4,
    "maj": 5,
    "czerwiec": 6,
    "lipiec": 7,
    "sierpień": 8,
    "wrzesień": 9,
    "październik": 10,
    "listopad": 11,
    "grudzień": 12,
}

MONTH_NUMBER_GENITIVE = {
    "stycznia": 1,
    "lutego": 2,
    "marca": 3,
    "kwietnia": 4,
    "maja": 5,
    "czerwca": 6,
    "lipca": 7,
    "sierpnia": 8,
    "września": 9,
    "października": 10,
    "listopada": 11,
    "grudnia": 12,
}


class PkwFormat(Enum):
    UNKNOWN = 0
    First_Last = 1
    Last_First = 2
    First_LAST = 3
    LAST_First = 4


def parse_name(pkw_name: str, format: PkwFormat):
    words = pkw_name.split(" ")
    first_name, middle_name, last_name = "", "", ""
    match format:
        case PkwFormat.First_Last:
            last_name = words[-1]
            first_name = words[0]
            if len(words) > 2:
                middle_name = " ".join(words[1:-1])
        case PkwFormat.First_LAST:
            m = re.search(f"((?: [-{UPPER}]+)+)$", pkw_name)
            if not m:
                raise ValueError(f"Invalid name: '{pkw_name}'")
            last_name = m.group(1).strip()
            rest = pkw_name[: -len(m.group(0))].strip()
            if rest:
                names = rest.split(" ")
                first_name = names[0]
                if len(names) > 1:
                    middle_name = " ".join(names[1:])
        case PkwFormat.LAST_First:
            m = re.match(f"((?:[-{UPPER}]+ )+)", pkw_name)
            if not m:
                raise ValueError(f"Invalid name: '{pkw_name}'")
            last_name = m.group(1).strip()
            rest = pkw_name[len(m.group(0)) :].strip()
            if rest:
                names = rest.split(" ")
                first_name = names[0]
                if len(names) > 1:
                    middle_name = " ".join(names[1:])
        case _:
            raise ValueError(f"Unsupported format: {pkw_name}")

    return first_name, middle_name, last_name


#: Words that stay lowercase when a shouted name is put back into case. A
#: nobiliary particle is part of the surname rather than a word of its own
#: ("Piotr van der Nibylok"), and `vel` is how the registers write an alias
#: ("Jan Kowalski vel Szablon"); capitalising either of them spells the name
#: wrong. In first position there is nothing for the particle to hang off - a
#: name that begins with one is being shown on its own - so it is capitalised
#: like any other word.
#:
#: Only a shouted word is looked up here, which is what keeps "Jolanta Den" and
#: "Maria Du Modell" - people whose surname *is* one of these words - out of it:
#: their capital is a choice somebody made, and nothing below touches a word
#: that carries a choice.
NAME_PARTICLES = frozenset(
    {
        "van",
        "von",
        "der",
        "den",
        "de",
        "del",
        "della",
        "di",
        "da",
        "do",
        "dos",
        "du",
        "la",
        "le",
        "el",
        "ten",
        "ter",
        "vel",
        "zu",
    }
)

#: What separates two parts of one word, each of which is capitalised on its
#: own: a double-barrelled surname (Wzornik-Testak) and the elided article of
#: D'Atraly or O'Brien. Both spellings of the apostrophe occur in the registers.
NAME_PART_SEPARATORS = "-'\u2019"


def _capitalize_shouted(part: str) -> str:
    """One part of a shouted word - `MAKIETUK`, or the `NOWAK` of `KOWALSKA-NOWAK`.

    The part holds no lowercase letter, so lowering everything after the first
    one loses nothing: there was no case in it to lose.
    """
    letters = [index for index, char in enumerate(part) if char.isalpha()]
    if not letters:
        return part
    first = letters[0]
    return part[:first] + part[first].upper() + part[first + 1 :].lower()


def format_person_name(name: str) -> str:
    """A person's name with any word that shouts put back into case.

    The sources do not agree on case. PKW shouts every surname by convention -
    its listings spell a candidate "WZORCZYŃSKI Andrzej Jacek" - and some of what
    the company register returns arrives in full capitals too: five people have
    a koryta.pl page named "MAŁGORZATA MAKIETUK" or the like, sitting in the
    same listings as the properly capitalised majority.

    A word holding even one lowercase letter is left exactly as it is, whatever
    it looks like. Its case is a spelling somebody chose - `McDonald`, `Du Modell`
    and the lowercased `wzornik-testak` alike - and this is not a proofreader:
    it undoes shouting, and nothing else. Which is also what makes it different
    from `str.title()`, whose flattening of `van der Nibylok` to `Van Der Nibylok`
    is exactly the kind of guess that is not wanted.

    Whitespace is left alone for the same reason, so the transformation is only
    ever the case of a word: the name comes back the shape it went in.

    Idempotent: a name with nothing left shouting is returned unchanged, which
    is what lets the invariant be stated as ``format_person_name(name) == name``.
    """
    position = -1

    def word(match) -> str:
        nonlocal position
        position += 1
        item = match.group(0)
        if any(char.islower() for char in item):
            return item
        if position > 0 and item.lower() in NAME_PARTICLES:
            return item.lower()
        return "".join(
            piece if piece in NAME_PART_SEPARATORS else _capitalize_shouted(piece)
            for piece in re.split(f"([{NAME_PART_SEPARATORS}])", item)
        )

    # Substituting word by word rather than splitting and rejoining is what
    # leaves the whitespace between them as it was.
    return re.sub(r"\S+", word, name)


def adds_middle_names(full: str, short: str) -> bool:
    """Whether `full` is `short` with given names written in after the first.

    rejestr.io spells one register entry the way each company's filing has it,
    with the middle name and without: "Antoni Atrapoń" at one company, "Antoni
    Ignacy Atrapoń" at the next. The longer one is the same name, more of it. So
    `full` has to begin and end with the words `short` does and keep every word
    of it, in order and as written, adding words only in between. A spelling
    that changes anything - another surname, a typo, the case of a word - is a
    different spelling, which this does not vouch for.

    A word the register typed twice is not a middle name either: "Mirosław
    Próbniak Próbniak" is a filing's slip, not a man whose middle name is his surname.

    Compared exactly as written; a caller to whom case does not matter folds
    both sides first. `addsMiddleNames` in `frontend/shared/names.ts` is the
    same rule, and the two have to agree: the ingest renames a page by that one,
    and `--only-changed` predicts the rename by this one.
    """
    longer, shorter = full.split(), short.split()
    if len(shorter) < 2 or len(longer) <= len(shorter):
        return False
    if longer[0] != shorter[0] or longer[-1] != shorter[-1]:
        return False
    added: list[str] = []
    kept = 0
    for word in longer:
        if kept < len(shorter) and word == shorter[kept]:
            kept += 1
        else:
            added.append(word)
    if kept < len(shorter):
        return False
    return not any(word in (shorter[0], shorter[-1]) for word in added)


def spaced_surname(name: str) -> str:
    """The name with the hyphens of its surname written as spaces: "Anna Maria
    Nowak-Rudnik" is "Anna Maria Nowak Rudnik". Any other name comes back
    exactly as it was.

    The register keeps a double surname as two fields, and rejestr.io and the
    odpis print them with a space between, so the pages made from them are
    titled "Nowak Rudnik"; PKW and Wikipedia write the hyphen, and the payload
    takes it from them. This is how a page titled the register's way is still
    found under the hyphenated name. The surname is the last word, after a
    first name: a hyphen anywhere else - "Jan-Paweł" - is not one.

    `spacedSurname` in `frontend/shared/names.ts`, which the ingest looks a
    person up by, and has to stay it.
    """
    words = name.split()
    if len(words) < 2 or not re.fullmatch(r"[^-]+(?:-[^-]+)+", words[-1]):
        return name
    return " ".join(words[:-1] + words[-1].split("-"))


def _in_one_case(name: str) -> bool:
    """Whether a name is all in capitals, or all in lower case."""
    return name in (name.upper(), name.lower())


def learns_name(name: str, stored: str) -> bool:
    """Whether an upload naming `name` renames a page titled `stored`.

    Only to write something into the stored name, never to rewrite it, since
    the stored spelling may be a reviewer's: given names after the first
    (`adds_middle_names`), and the hyphen of a double surname the page writes
    with a space (`spaced_surname`) - "Anna Nowak Rudnik" becomes "Anna
    Nowak-Rudnik". Szymon, 2026-10-11: a title carries the hyphen PKW or
    Wikipedia gives, and the register cannot write one.

    The two at once as well, "Anna Maria Nowak-Rudnik" over "Anna Nowak
    Rudnik": each is a change taken on its own, and refused together the page
    would no longer learn the middle name it takes from a payload without the
    hyphen - 8 pages of 2026-10-11. Every word as written otherwise, case
    included, and nothing a page hyphenates is ever spaced again.

    A title in one case, "ANNA NOWAK" or "anna nowak", is no spelling anybody
    settled, so there the case of a word does not count: "Anna Nowak" and
    "Anna Maria Nowak" both rename it.

    `learnsName` in `frontend/shared/names.ts` is the same rule: the ingest
    renames a page by that one, and `--only-changed` predicts the rename by
    this one.
    """
    if _in_one_case(stored) and not _in_one_case(name):
        name, stored = name.lower(), stored.lower()
        if name.split() == stored.split():
            return True
    if adds_middle_names(name, stored):
        return True
    spaced = spaced_surname(name)
    if spaced == name:
        return False
    return spaced == " ".join(stored.split()) or adds_middle_names(spaced, stored)


def normalize_person_name(name: str | None) -> str:
    """A person's name without what two spellings of it may differ by: case,
    diacritics (``ł`` too), and anything between the words - a hyphen, a dot.

    `normalizePersonName` in `frontend/shared/names.ts`, which the ingest
    compares names by, and has to stay it.
    """
    text = unicodedata.normalize("NFD", name or "")
    text = "".join(c for c in text if not unicodedata.combining(c))
    text = text.replace("ł", "l").replace("Ł", "l").lower()
    return " ".join(re.sub(r"[^a-z0-9]+", " ", text).split())


def without_diacritics(text: str) -> str:
    """The text with its Polish letters written plain: "Żelewski" is
    "Zelewski". Case and everything else as it was, unlike
    `normalize_person_name`.

    `withoutDiacritics` in `frontend/shared/names.ts`, which the ingest asks
    the name index with, and has to stay it.
    """
    decomposed = unicodedata.normalize("NFD", text)
    plain = "".join(char for char in decomposed if unicodedata.category(char) != "Mn")
    return plain.replace("ł", "l").replace("Ł", "L")


def names_agree(one: str | None, other: str | None) -> bool:
    """Whether two spellings name one person, as far as names can: the same
    once folded (`normalize_person_name`), or one with given names written into
    the other (`adds_middle_names`). "Łukasz Żelewski", "Lukasz Zelewski" and
    "Łukasz Jan Żelewski" agree; "Jan Adam Nowak" and "Jan Piotr Nowak" do not.

    `namesAgree` in `frontend/shared/names.ts`: the ingest matches a person by
    name and birth date with it, and `SiteSnapshot` predicts that match with
    this.
    """
    a, b = normalize_person_name(one), normalize_person_name(other)
    if not a or not b:
        return False
    return a == b or adds_middle_names(a, b) or adds_middle_names(b, a)


def parse_polish_date(date_string: str) -> Optional[date]:
    if not date_string:
        return None

    date_string = date_string.strip()

    for fmt in (
        "%Y-%m-%dT%H:%M:%S%z",
        "%Y-%m-%dT%H:%M:%S.%f%z",
        "%Y-%m-%dT%H:%M:%S",
        "%Y-%m-%d %H:%M:%S%z",
        "%Y-%m-%d %H:%M:%S",
        "%Y-%m-%d %H:%M",
        "%Y-%m-%d",
    ):
        try:
            return datetime.strptime(date_string, fmt).date()
        except ValueError:
            pass

    try:
        parsed = dateparser.parse(
            date_string,
            languages=["pl"],
            settings={
                "DATE_ORDER": "DMY",
                "RETURN_AS_TIMEZONE_AWARE": False,
                "PREFER_DAY_OF_MONTH": "first",
            },
        )
    except Exception:
        return None
    return parsed.date() if parsed else None


def remove_polish_diacritics(text: str) -> str:
    mapping = {
        "ą": "a",
        "ć": "c",
        "ę": "e",
        "ł": "l",
        "ń": "n",
        "ó": "o",
        "ś": "s",
        "ź": "z",
        "ż": "z",
        "Ą": "A",
        "Ć": "C",
        "Ę": "E",
        "Ł": "L",
        "Ń": "N",
        "Ó": "O",
        "Ś": "S",
        "Ź": "Z",
        "Ż": "Z",
    }
    return "".join(mapping.get(char, char) for char in text)
