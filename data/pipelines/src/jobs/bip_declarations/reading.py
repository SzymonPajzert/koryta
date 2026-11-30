"""Reading what a declaration says: its dates, its name, and PKW's windows.

Ported from the 2026-10-23 prototype (`~/.cache/koryta/bip-birthdates-2026-10-23`,
`extract.py` and `cut.py`), where it read 3,360 declarations' text and 1,070
scans' crops. Text goes through `fold` first, so every pattern here is lower
case and without diacritics, and an index into the folded text is an index into
the original.
"""

from __future__ import annotations

import re
import unicodedata
from collections.abc import Iterator
from datetime import date, timedelta
from functools import cache
from urllib.parse import unquote, urlparse

FOLD = str.maketrans("ąćęłńóśźżĄĆĘŁŃÓŚŹŻ", "acelnoszzACELNOSZZ")


@cache
def _fold_char(char: str) -> str:
    folded = char.translate(FOLD).lower()
    if len(folded) == 1 and folded.isascii():
        return folded
    base = unicodedata.normalize("NFKD", char)[:1].translate(FOLD).lower()
    return base if len(base) == 1 else "?"


def fold(text: str) -> str:
    """Lowercase, diacritics off, one character per character (indices line up)."""
    if text.isascii():
        return text.lower()
    return "".join(_fold_char(char) for char in text)


# -- birth dates --------------------------------------------------------------

#: The printed label in front of the date, as OCR reads it: "r0dzon", "rodz on".
LABEL = re.compile(r"r\s?[o0]\s?d\s?z\s?[o0]\s?n")
#: The same label in a text layer, with its "(a)", "/a" or "a" ending.
BORN = re.compile(
    r"u\s?r\s?o\s?d\s?z\s?o\s?n\s?[yae]\s?(?:\(\s?[a-z]\s?\)|/\s?[a-z]\b|[a-z]{0,2})?\s*[:.]?"
)
#: Where the date's field ends in a text layer: the next printed label.
AFTER_BORN = re.compile(r"\(\s*(?:imi|miejsc|nazw)|zatrudnion|po\s*zapoznaniu")
# Dates of the acts the form quotes, which a window running past its label
# reads: "ustawy z dnia 8 marca 1990 r. o samorządzie gminnym". Somebody born
# on one of these days is still read where no act is quoted around it.
LAW_DATES = {date(1990, 3, 8), date(1998, 6, 5), date(1997, 8, 21)}
ACT_AFTER = re.compile(r"\s*r\s?\.?\s*o\s|\s*r\s?\.?\s*,?\s*ustaw")
ACT_BEFORE = re.compile(r"ustaw\w*\s*(?:z\s*)?(?:dnia\s*)?$")


def _month_forms() -> dict[str, int]:
    """Every way a form spells a month, folded: the genitive the date takes,
    the nominative, and the short forms with or without their dot."""
    forms = {
        1: "stycznia styczen sty stycz",
        2: "lutego luty lut",
        3: "marca marzec mar",
        4: "kwietnia kwiecien kwi kwiec kwiet",
        5: "maja maj",
        6: "czerwca czerwiec cze czer czerw",
        7: "lipca lipiec lip",
        8: "sierpnia sierpien sie sierp",
        9: "wrzesnia wrzesien wrz wrzes",
        10: "pazdziernika pazdziernik paz pazdz",
        11: "listopada listopad lis list listop",
        12: "grudnia grudzien gru grud grudz",
    }
    return {word: month for month, words in forms.items() for word in words.split()}


#: A month's word must be one of these whole: "marihuana" is no March.
MONTHS = _month_forms()
ROMAN = {
    "i": 1,
    "ii": 2,
    "iii": 3,
    "iv": 4,
    "v": 5,
    "vi": 6,
    "vii": 7,
    "viii": 8,
    "ix": 9,
    "x": 10,
    "xi": 11,
    "xii": 12,
}
NUMERIC = re.compile(
    r"(?<!\d)(\d{1,2})\s?[.\-/,]\s?(\d{1,2})\s?[.\-/,]\s?((?:19|20)\d{2})(?!\d)"
)
ISO = re.compile(
    r"(?<!\d)((?:19|20)\d{2})\s?[.\-/]\s?(\d{1,2})\s?[.\-/]\s?(\d{1,2})(?!\d)"
)
NAMED = re.compile(
    r"(?<!\d)(\d{1,2})\s?\.?\s?([a-z]{3,12})\s?\.?\s?((?:19|20)\d{2})(?!\d)"
)
#: "styczeń 23 1970", "stycznia 23, 1970": the month first.
MONTH_FIRST = re.compile(
    r"(?<![a-z])([a-z]{3,12})\s?\.?\s?(\d{1,2})\s?,?\s?((?:19|20)\d{2})(?!\d)"
)
#: "01. V. 1979", "01, V, 1979", "01.Vl.1979": OCR reads a Roman I as l.
ROMAN_DATE = re.compile(
    r"(?<!\d)(\d{1,2})\s?[.,\-/ ]?\s?(?<![a-z])([ivxl]{1,4})(?![a-z])"
    r"\s?[.,\-/ ]\s?((?:19|20)\d{2})(?!\d)"
)
#: "23 10 1962": spaces for both dots.
SPACES_ONLY = re.compile(r"(?<![\d.])(\d{1,2})\s+(\d{1,2})\s+((?:19|20)\d{2})(?!\d)")
#: "23101962": eight digits with no separator, day first.
PACKED = re.compile(r"(?<!\d)(\d{2})(\d{2})((?:19|20)\d{2})(?!\d)")
#: "0.3.1.0.1.9.5.0": a date written on the dotted line, its dots and the
#: guide's run together between every digit.
DOTTED = re.compile(r"(?<![\d.])\d(?:\s?[.…·]\s?\d){5,7}(?![\d])")
#: "02 .11 1962 r": a space where the second dot should be.
SPACED = re.compile(r"(?<!\d)(\d{1,2})\s?[.\-/]\s?(\d{1,2})\s+((?:19|20)\d{2})(?!\d)")
#: Letters OCR reads in place of digits, next to digits.
DIGITS_FOR = str.maketrans(
    {
        "o": "0",
        "l": "1",
        "i": "1",
        "|": "1",
        "g": "9",
        "s": "5",
        "b": "8",
        "z": "2",
        "q": "9",
    }
)
#: "01-86-1979", "01-B6-1979": a month whose first digit is a blot. With a
#: second digit of 3-9 the month can only be 03-09: no month is 13-19
#: (Kalisz's "01.06.1979", the zero scribbled over; 2026-11-29).
BLOTTED_MONTH = re.compile(
    r"(?<![\da-z])(\d{1,2})\s?[.\-/,]\s?[^\s.\-/,]([3-9])\s?[.\-/,]\s?((?:19|20)\d{2})(?!\d)"
)
#: Between two digits: a colon, or two or more separators with spaces around.
SEPARATOR_RUN = re.compile(r"(?<=\d)\s*(?::|[.\-/,](?:\s*[.\-/,:])+)\s*(?=\d)")
MISREAD_DIGIT = re.compile(r"(?<=[\d.\-/ ])[olizgsbq|]|[olizgsbq|](?=[\d.\-/])")
#: A councillor, a mayor and a board member are adults; nobody on PKW's
#: 2014-2024 lists was over 100. A birth date is held against the day the
#: declaration was filed, else the candidacy's election day, else today.
YOUNGEST_AGE, OLDEST_AGE = 18, 100
#: A birth date this close to the reference day is the filing date written
#: into the wrong field (23.02.2024 on a form filed 29.02.2024, 2026-11-28).
LIKE_FILING_DAYS = 366
#: "10.09.50": a two-digit year, read only where one century makes a birth
#: date, and only with two digits for the day and the month too: ".1.9.49" is OCR's
#: noise of "01. V. 1979", not 1 September 1949.
SHORT_YEAR = re.compile(
    r"(?<!\d)(\d{2})\s?[.\-/,]\s?(\d{2})\s?[.\-/,]\s?(\d{2})(?![\d.])"
)
#: "231062": six digits, a two-digit year at the end.
SHORT_PACKED = re.compile(r"(?<!\d)(\d{2})(\d{2})(\d{2})(?!\d)")
#: "31.12.1(76": a year with one glyph OCR could not make a digit of.
GLYPH_YEAR = re.compile(
    r"(?<!\d)(\d{1,2})\s?[.\-/,]\s?(\d{1,2})\s?[.\-/,]\s?([^\s.,]{4})(?![^\s.,])"
)
#: Any year a declaration can hold a date in, for what is not a birth date.
ANY_YEARS = (1900, 2100)


def _valid(
    year: int, month: int | None, day: int, years: tuple[int, int]
) -> date | None:
    if month is None or not years[0] <= year <= years[1]:
        return None
    try:
        return date(year, month, day)
    except ValueError:
        return None


def _quotes_an_act(window: str, match: re.Match[str]) -> bool:
    return bool(
        ACT_AFTER.match(window, match.end())
        or ACT_BEFORE.search(window[max(0, match.start() - 24) : match.start()])
    )


def _dated(window: str, years: tuple[int, int]) -> Iterator[tuple[date, re.Match[str]]]:
    """Every date in the folded window with its year in `years`, written any way
    people write one: digits, ISO, a month's name, a Roman month; with where."""
    for match in NUMERIC.finditer(window):
        a, b, c = match.groups()
        # "01-23-1970" is month first, as only it can be; "03-04-1970" is
        # day first, as Polish forms are.
        if int(b) > 12 >= int(a):
            a, b = b, a
        if found := _valid(int(c), int(b), int(a), years):
            yield found, match
    for match in ISO.finditer(window):
        a, b, c = match.groups()
        if found := _valid(int(a), int(b), int(c), years):
            yield found, match
    for match in NAMED.finditer(window):
        a, b, c = match.groups()
        if found := _valid(int(c), MONTHS.get(b), int(a), years):
            yield found, match
    for match in MONTH_FIRST.finditer(window):
        b, a, c = match.groups()
        if found := _valid(int(c), MONTHS.get(b), int(a), years):
            yield found, match
    for match in ROMAN_DATE.finditer(window):
        a, b, c = match.groups()
        month = ROMAN.get(b.replace("l", "i"))
        if found := _valid(int(c), month, int(a), years):
            yield found, match


def _dates(window: str, years: tuple[int, int]) -> Iterator[date]:
    """Every date in the window, but the acts' the form quotes."""
    for found, match in _dated(window, years):
        if found not in LAW_DATES or not _quotes_an_act(window, match):
            yield found


def birth_doubt(born: date, reference: date) -> str | None:
    """Why `born` cannot be the declarant's birth date as of `reference`:
    "filing_date" (it is about the reference day itself), "too_young" (under
    18 then) or "too_old" (over 100); None when it can be."""
    if abs((reference - born).days) <= LIKE_FILING_DAYS:
        return "filing_date"
    age = (
        reference.year
        - born.year
        - ((reference.month, reference.day) < (born.month, born.day))
    )
    if age < YOUNGEST_AGE:
        return "too_young"
    if age > OLDEST_AGE:
        return "too_old"
    return None


def _birth_years(reference: date) -> tuple[int, int]:
    return reference.year - OLDEST_AGE - 1, reference.year - YOUNGEST_AGE


def parse_date(window: str, reference: date | None = None) -> date | None:
    """The first date in the folded window that can be the declarant's birth
    date as of `reference` (today when not given), written any way people
    write one."""
    on = reference or date.today()
    return next(
        (
            found
            for found in _dates(window, _birth_years(on))
            if birth_doubt(found, on) is None
        ),
        None,
    )


def _misread(folded: str) -> str:
    return MISREAD_DIGIT.sub(lambda m: m.group().translate(DIGITS_FOR), folded)


def short_year_date(folded: str, reference: date) -> date | None:
    """A birth date with a two-digit year, "10.09.50" or "100950": of 19yy and
    20yy the one that can be a birth date on the reference day, else nothing
    (decision on 2026-11-29). Both cannot: they are 100 years apart."""
    for match in [*SHORT_YEAR.finditer(folded), *SHORT_PACKED.finditer(folded)]:
        day, month, yy = (int(g) for g in match.groups())
        fits = [
            found
            for century in (1900, 2000)
            if (found := _valid(century + yy, month, day, ANY_YEARS))
            and birth_doubt(found, reference) is None
        ]
        if len(fits) == 1:
            return fits[0]
    return None


def glyph_year_date(folded: str, reference: date) -> date | None:
    """A birth date whose year has one character that is no digit ("1(76"):
    read only when one digit in its place makes a plausible birth date."""
    for match in GLYPH_YEAR.finditer(folded):
        day, month, year = match.groups()
        unknown = [i for i, ch in enumerate(year) if not ch.isdigit()]
        if len(unknown) != 1:
            continue
        at = unknown[0]
        fits = {
            found
            for digit in "0123456789"
            if (
                found := _valid(
                    int(year[:at] + digit + year[at + 1 :]),
                    int(month),
                    int(day),
                    ANY_YEARS,
                )
            )
            and birth_doubt(found, reference) is None
        }
        if len(fits) == 1:
            return fits.pop()
    return None


def date_in(text: str, reference: date | None = None) -> date | None:
    """A birth date in a piece of OCR, the label's own letters left out, with
    spaces for dots or no separator at all, letters misread for digits and a
    two-digit year forgiven."""
    on = reference or date.today()
    folded = LABEL.sub(" ", fold(text))
    found = _date_in_folded(folded, on)
    if found:
        return found
    # A handwritten 0 OCR reads as q ("Q31Q1950", corpus 16): tried only where
    # q read as 9 makes no birth date.
    zeroed = MISREAD_DIGIT.sub(lambda m: "0" if m.group() == "q" else m.group(), folded)
    if zeroed != folded:
        found = _date_in_folded(zeroed, on)
        if found:
            return found
    # Separators people and models write between the parts: a colon
    # ("27:05- 1982") or a run of them ("10. 09. - 50 r"), as one dot. Tried
    # last, so it never changes a date the plain reading finds (2026-11-29).
    joined = SEPARATOR_RUN.sub(".", folded)
    return _date_in_folded(joined, on) if joined != folded else None


def _date_in_folded(folded: str, on: date) -> date | None:
    found = parse_date(folded, on)
    if found:
        return found
    for match in [
        *SPACED.finditer(folded),
        *SPACES_ONLY.finditer(folded),
        *PACKED.finditer(folded),
    ]:
        day, month, year = (int(g) for g in match.groups())
        found = _valid(year, month, day, _birth_years(on))
        if found and birth_doubt(found, on) is None:
            return found
    misread = _misread(folded)
    # Digits one by one between dots: the date with the dots taken out.
    undotted = DOTTED.sub(lambda m: re.sub(r"\D", "", m.group()), misread)
    if undotted != misread:
        for match in PACKED.finditer(undotted):
            day, month, year = (int(g) for g in match.groups())
            found = _valid(year, month, day, _birth_years(on))
            if found and birth_doubt(found, on) is None:
                return found
    return (
        parse_date(misread, on)
        or short_year_date(folded, on)
        or short_year_date(misread, on)
        or short_year_date(undotted, on)
        or glyph_year_date(folded, on)
        or blotted_month_date(misread, on)
    )


def blotted_month_date(text: str, on: date) -> date | None:
    """A date whose month's first digit is a blot, where only 0 fits."""
    for match in BLOTTED_MONTH.finditer(text):
        day, month, year = (int(g) for g in match.groups())
        found = _valid(year, month, day, _birth_years(on))
        if found and birth_doubt(found, on) is None:
            return found
    return None


#: "19777": a year with a digit typed twice (powiat nyski's "23 lipca 19777 r.").
LONG_YEAR = re.compile(r"(?<!\d)(?:19|20)\d{3}(?!\d)")


def year_typo_date(text: str, reference: date | None = None) -> date | None:
    """The birth date a five-digit year gives with one of two equal digits
    side by side taken out, when exactly one such year makes a date that can
    be a birth date as of `reference`. A suggestion for an admin, never a
    reading: the field still goes to readers (decision on 2026-11-30)."""
    on = reference or date.today()
    fits = set()
    for match in LONG_YEAR.finditer(text):
        year = match.group()
        for at in range(len(year) - 1):
            if year[at] != year[at + 1]:
                continue
            fixed = (
                text[: match.start()] + year[:at] + year[at + 1 :] + text[match.end() :]
            )
            if found := date_in(fixed, on):
                fits.add(found)
    return fits.pop() if len(fits) == 1 else None


def any_date_in(text: str) -> date | None:
    """The first date of any year in a piece of OCR, for what a birth field
    holds that cannot be a birth date."""
    folded = LABEL.sub(" ", fold(text))
    for window in (folded, _misread(folded)):
        found = next(_dates(window, ANY_YEARS), None)
        if found:
            return found
    return None


def born_in_text(text: str, reference: date | None = None) -> tuple[date | None, str]:
    """The birth date a text layer gives after its "urodzony(a)", and the field's text.

    Only the text between the label and the next printed label counts: a date
    further on is the declaration's own or an act's. A hiring notice's
    "urodzonych 1 sierpnia 1972 r. lub później" is not a declarant's label.
    """
    folded = fold(text)
    for match in BORN.finditer(folded):
        if (
            folded[match.start() : match.start() + 11]
            .replace(" ", "")
            .startswith("urodzonych")
        ):
            continue
        window = folded[match.end() : match.end() + 110]
        end = AFTER_BORN.search(window)
        if end:
            window = window[: end.start()]
        field = text[match.end() : match.end() + len(window)]
        # date_in, not parse_date: a typed "24 06 1974" has spaces for dots.
        return date_in(window, reference), " ".join(field.split())
    return None, ""


def looks_typed(field: str) -> bool:
    """A field a text layer gives as a date nobody's OCR made up: no stray marks."""
    return sum(ch in "'\"`^~*•»«|\\" for ch in field) <= 1


# -- PKW's age -----------------------------------------------------------------

#: What PKW's "wiek" counts to, fitted on ~40k known birth dates
#: (~/.cache/koryta/pkw-age-days-2026-10-23): the exact age on election day in
#: 2014 and 2018, and in 2024 the exact age on 2025-03-17, the day PKW generated
#: its files. Before 2014 it is a mix per candidate, so no exact window.
AGE_DAYS = {
    2014: date(2014, 11, 16),
    2018: date(2018, 10, 21),
    2024: date(2025, 3, 17),
}


def _years_before(day: date, years: int) -> date:
    try:
        return day.replace(year=day.year - years)
    except ValueError:  # 29 February
        return day.replace(year=day.year - years, day=28)


def birth_window(election_year: int, age: int | None) -> tuple[date, date] | None:
    """Every birth date PKW's age for a candidacy allows, first and last day."""
    day = AGE_DAYS.get(election_year)
    if day is None or age is None or age < 0:
        return None
    latest = _years_before(day, age)
    earliest = _years_before(day, age + 1) + timedelta(days=1)
    return earliest, latest


def in_windows(born: date | None, windows: list[tuple[date, date]]) -> str:
    """ "yes" when the date fits every window, "no" when it misses one, "none"
    when there is no date or no window to hold it against."""
    if born is None or not windows:
        return "none"
    if all(low <= born <= high for low, high in windows):
        return "yes"
    return "no"


# -- the declarant's name -------------------------------------------------------

#: The name in a text layer: between "podpisany(a)" and "(imiona i nazwisko".
NAME_IN_TEXT = re.compile(
    r"podpisan\w*\s*(?:\(\s?[a-z]\s?\)|/\s?[a-z]\b|[a-z]{0,2})?\s*[,.:]?\s*(.{2,120}?)\s*\(\s*imi",
    re.S,
)


def name_in_text(text: str) -> str:
    """The declarant's name a text layer gives on the form's first lines, if any."""
    folded = fold(text)
    match = NAME_IN_TEXT.search(folded)
    if not match:
        return ""
    raw = text[match.start(1) : match.end(1)]
    raw = re.sub(r"[_.…·•]+", " ", raw)
    return re.sub(r"\s+", " ", raw).strip(" ,;:-–—")


def _distance(a: str, b: str) -> int:
    row = list(range(len(b) + 1))
    for i, ca in enumerate(a, 1):
        prev, row[0] = row[0], i
        for j, cb in enumerate(b, 1):
            prev, row[j] = row[j], min(row[j] + 1, row[j - 1] + 1, prev + (ca != cb))
    return row[-1]


def _close(word: str, tokens: list[str]) -> bool:
    """Whether OCR read `word` among the tokens: exactly when short, with a
    letter or two wrong when longer."""
    allowed = 0 if len(word) <= 4 else 1 if len(word) <= 7 else 2
    return any(
        abs(len(t) - len(word)) <= allowed and _distance(t, word) <= allowed
        for t in tokens
    )


def name_tokens(text: str) -> list[str]:
    return [t for t in re.split(r"[^a-z]+", fold(text)) if len(t) >= 2]


def name_matches(read: str, first_name: str, last_name: str) -> bool:
    """Whether a name read off a declaration is this candidate's: the first name
    and every part of the surname ("Nowak-Kowalska" is two) among its words.

    Order does not matter (forms are signed "Kowalski Jan" as often as not),
    and a middle name or a maiden name around them does not either.
    """
    tokens = name_tokens(read)
    wanted = name_tokens(last_name) + name_tokens(first_name)[:1]
    return bool(tokens) and bool(wanted) and all(_close(w, tokens) for w in wanted)


# -- the day a declaration was filed ----------------------------------------------

#: "Testowo, dnia 29.02.2024 r.", "dnia 14.IV.2023": the place and day the form
#: asks for over its title or under its signature. Not "ustawy z dnia ...".
FILED = re.compile(r"(?:^|[,.;]|\n)\s*(?:w\s+)?dni[ao]\s*[:.]?\s*", re.M)
#: Declarations under the act of 1990 go back to 1998 at most on BIP.
FILED_YEARS = (1998, 2100)


def filed_on(text: str, today: date | None = None) -> date | None:
    """The day a declaration was filed, from its "..., dnia DD.MM.RRRR" line:
    the first such day on the page that is no act's and not after `today`."""
    folded = fold(text)
    last = today or date.today()
    for match in FILED.finditer(folded):
        window = folded[match.end() : match.end() + 30]
        for attempt in (window, _misread(window)):
            found = next(
                (day for day in _dates(attempt, FILED_YEARS) if day <= last),
                None,
            )
            if found:
                return found
    return None


#: A date in a file's name: "20250430", "2025-04-30", "2024_05_09", a
#: "202405091004" upload stamp, or "30.04.2025".
NAME_YEAR_FIRST = re.compile(
    r"(?<!\d)((?:19|20)\d{2})[-_.]?(\d{2})[-_.]?(\d{2})(?:\d{4}(?:\d{2})?)?(?!\d)"
)
NAME_DAY_FIRST = re.compile(r"(?<!\d)(\d{2})[-_.](\d{2})[-_.]((?:19|20)\d{2})(?!\d)")


def filed_on_in_name(url: str, today: date | None = None) -> date | None:
    """The day a file's name gives, which is usually when it was filed or
    posted: a hint to check the form's own "dnia ..." against, and the filing
    day when the form gives none (decision on 2026-11-29)."""
    name = unquote(urlparse(url).path.rsplit("/", 1)[-1])
    last = today or date.today()
    found = [(int(y), int(m), int(d)) for y, m, d in NAME_YEAR_FIRST.findall(name)] + [
        (int(y), int(m), int(d)) for d, m, y in NAME_DAY_FIRST.findall(name)
    ]
    for year, month, day in found:
        day_found = _valid(year, month, day, FILED_YEARS)
        if day_found and day_found <= last:
            return day_found
    return None


# -- the year a declaration is for ------------------------------------------------

#: "według stanu na dzień 31.12.2023 r.", "stan na dzień 31 grudnia 2019".
AS_OF = re.compile(r"stan\w*\s*na\s*dzie\w*\s*:?")
DECLARATION_YEAR = re.compile(r"(?<!\d)(199\d|20[0-4]\d)(?!\d)")


def declaration_year(text: str) -> int | None:
    """The year a declaration is for, from its "według stanu na dzień ..." line."""
    folded = fold(text)
    for match in AS_OF.finditer(folded):
        year = DECLARATION_YEAR.search(folded[match.end() : match.end() + 40])
        if year:
            return int(year.group(1))
    return None
