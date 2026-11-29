"""Reading the decisions' Polish: folded words, dates, a name in any case.

A decision names a councillor in whatever case its sentence needs: „radnego
Jana Pawła Kowalskiego” (Jan Paweł Kowalski), „Pani Anny Marii Kozery” (Anna
Maria Kozera), „Jana Roga” (Jan Róg). Scans read by OCR lose the diacritics.
So words are compared folded, and two words are one when they differ only in
an ending.
"""

import re
import unicodedata
from datetime import date

from util.polish import MONTH_NUMBER_GENITIVE

#: The dashes, the quotes and the rest of Unicode's punctuation, which stand between
#: words as an ASCII hyphen does, with no space beside them in a scan.
_MARKS = re.compile("[\u2010-\u203b§]")


def fold(text: object) -> str:
    """Lower case, no diacritics, single spaces between letters and digits."""
    spaced = _MARKS.sub(" ", str(text or ""))
    raw = unicodedata.normalize("NFKD", spaced.lower().replace("ł", "l"))
    ascii_only = raw.encode("ascii", "ignore").decode()
    return re.sub(r"[^a-z0-9]+", " ", ascii_only).strip()


def words(text: object) -> list[str]:
    return fold(text).split()


#: What a case adds to a name that is whole in the other form: „Róg”,
#: „Roga”; „Kogut”, „Koguta”; „Kowalski”, „Kowalskiego”; a place's
#: „Łaziska Górne”, „w Łaziskach Górnych”; folded.
_ENDINGS = frozenset(
    {
        "a", "e", "i", "o", "u", "y",
        "em", "ie", "om", "ow", "ej",
        "ego", "emu", "iem", "iej", "owi", "ach", "ami",
        "iego", "iemu", "owie",
        "ym", "im", "ych", "ich", "ymi", "imi",
    }
)  # fmt: skip
#: The vowels a name loses before its last consonant when it takes an
#: ending: „Marek”, „Marka”; „Paweł”, „Pawła”; „Kozioł”, „Kozła”.
_FLEETING = ("ie", "io", "e")


def _fleeting(one: str, other: str) -> bool:
    """Whether two word ends differ by a fleeting vowel: „ek” and „ka”."""
    for whole, inflected in ((one, other), (other, one)):
        for vowel in _FLEETING:
            if whole.startswith(vowel):
                consonants = whole[len(vowel) :]
                if consonants and inflected.startswith(consonants):
                    rest = inflected[len(consonants) :]
                    if rest in _ENDINGS:
                        return True
    return False


def _stems(word: str) -> list[str]:
    """The word, and the word with each ending it could have taken off."""
    return [word] + [
        word[: -len(e)] for e in _ENDINGS if word.endswith(e) and len(word) > len(e)
    ]


def same_word(one: str, other: str) -> bool:
    """Whether two folded words are one word in two grammatical cases.

    Either both are one stem with an ending each („rog” and „roga”,
    „mazowieckie” and „mazowieckiego”, „lisiecka” and „lisieckiej”, a stem of
    two letters only for a three-letter name: „ewa” and „ewy”), or one loses
    a vowel the other keeps, past a common start of three letters or more
    („pawel” and „pawla”, „marek” and „marka”, „koziol” and „kozla”). Not
    „rog” and „rogalski”, „przy” and „przybyl”, „do” and „dorota”, „rady”
    and „rafal”, „marek” and „marcin”."""
    if one == other:
        return True
    short, long_ = sorted((one, other), key=len)
    if len(short) < 3:
        return False
    least = 2 if len(short) == 3 else 3
    for stem in _stems(short):
        if len(stem) >= least and long_.startswith(stem):
            rest = long_[len(stem) :]
            if rest == "" or rest in _ENDINGS:
                return True
    common = 0
    for a, b in zip(short, long_):
        if a != b:
            break
        common += 1
    return 3 <= common < len(short) and _fleeting(short[common:], long_[common:])


_MONTHS = {fold(name): number for name, number in MONTH_NUMBER_GENITIVE.items()}
# „8 listopada 2024”; a scan's „z dnia8listopada2024r.”, „z dniem I sierpnia 2022”.
_WORD_DATE = re.compile(r"((?<!\w)[Il]\d?|\d{1,2})\s*\.?\s*([^\W\d_]+)\s*(\d{4})")
_ONES = str.maketrans("Il", "11")
# „2024-06-04”, and the table's slips „2024-0916” and „2024-0412”.
_ISO_DATE = re.compile(r"(?<!\d)((?:19|20)\d\d)-(\d\d)-?(\d\d)(?!\d)")
_DOTTED_DATE = re.compile(r"(?<!\d)(\d{1,2})[./-](\d{1,2})[./-]((?:19|20)\d\d)(?!\d)")


def _day(year: int, month: int, day: int) -> date | None:
    try:
        return date(year, month, day)
    except ValueError:
        return None


def dates_in(text: str) -> list[tuple[int, date]]:
    """Every date the text writes, with where it starts: „8 listopada 2024”,
    „2024-11-08”, „08.11.2024”; in the order they come."""
    found: list[tuple[int, date]] = []
    for match in _WORD_DATE.finditer(text):
        month = _MONTHS.get(fold(match.group(2)))
        if month:
            number = int(match.group(1).translate(_ONES))
            day = _day(int(match.group(3)), month, number)
            if day:
                found.append((match.start(), day))
    for match in _ISO_DATE.finditer(text):
        day = _day(int(match.group(1)), int(match.group(2)), int(match.group(3)))
        if day:
            found.append((match.start(), day))
    for match in _DOTTED_DATE.finditer(text):
        day = _day(int(match.group(3)), int(match.group(2)), int(match.group(1)))
        if day:
            found.append((match.start(), day))
    return sorted(found, key=lambda item: item[0])


def first_date(text: str) -> date | None:
    found = dates_in(text)
    return found[0][1] if found else None
