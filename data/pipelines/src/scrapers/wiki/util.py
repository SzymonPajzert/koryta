import regex
from regex import match

from util.polish import MONTH_NUMBER, MONTH_NUMBER_GENITIVE

_REF = regex.compile(r"<ref[^>]*/>|<ref[^>]*>.*?</ref>", regex.DOTALL)
_TEMPLATE = regex.compile(r"\{\{[^{}]*\}\}")
_LINK = regex.compile(r"\[\[(?:[^\]|]*\|)?([^\]]*)\]\]")
#: "(ur. 28 marca 1956 w Warszawie)", "(ur. 1945)", "(właśc. ..., ur. w 1950)".
#: Anything between "ur." and the date - "ok.", "przed" - makes it no match.
_BORN = regex.compile(r"[(,;]\s*ur\.\s+(?:w\s+)?((?:\d{1,2}\s+\w+\s+)?\d{4})(?![\d/])")
_UNSURE = regex.compile(r"\s*(?:lub|albo|\?)")


def lead_birth_date(wikitext: str) -> str | None:
    """The birth date an article's opening paragraph gives, as `parse_date`
    gives it: "1956-03-28", or "1945-00-00" for a year alone.

    For a biography with no infobox to read it from, one that opens
    "'''Jan Przykładowy''' (ur. [[28 marca]] [[1956]] w
    [[Warszawa|Warszawie]]<ref ...>...</ref>)" and says it nowhere else.
    """
    lead = wikitext.split("\n==", 1)[0].replace("&nbsp;", " ")
    lead = _REF.sub("", lead)
    while (bare := _TEMPLATE.sub("", lead)) != lead:
        lead = bare
    lead = _LINK.sub(r"\1", lead)
    found = _BORN.search(lead)
    # "ur. 1 stycznia 1958 lub 1959": two dates are no date.
    if found is None or _UNSURE.match(lead, found.end()):
        return None
    return parse_date(" ".join(found.group(1).split()))


def parse_date(human_readable: str):
    human_readable = human_readable.replace("[", "")
    human_readable = human_readable.replace("]", "")
    human_readable = human_readable.replace("{{data|", "")
    human_readable = human_readable.replace("}}", "")
    human_readable = human_readable.split("<ref")[0]
    human_readable = human_readable.split(" r.")[0]
    if human_readable == "":
        return None

    for ignorable in [
        "n.e",
        "(",
        "ok.",
        "lub",
        "/",
        "przed",
        "ochrz.",
        "między",
    ]:
        if ignorable in human_readable:
            return None

    m = match("^\\d{4}-\\d{2}-\\d{2}$", human_readable)
    if m is not None:
        return human_readable

    try:
        m = match("^(\\d+) (\\w+) (\\d{4})$", human_readable)
        if m is not None:
            days = int(m.group(1))
            month = MONTH_NUMBER_GENITIVE[m.group(2)]
            return f"{m.group(3)}-{month:02d}-{days:02d}"

        m = match("^(\\w+) (\\d{4})$", human_readable)
        if m is not None:
            month = MONTH_NUMBER[m.group(1)]
            return f"{m.group(2)}-{month:02d}-00"
    except KeyError:
        return None

    # Four digits, as every other form above: a saint's [[456]] is no date
    # anybody here can be matched on, and strip_code runs Jan Glücksberg's
    # "[[1793]]<br />1784" together into 17931784.
    m = match("^(\\d{4})$", human_readable)
    if m is not None:
        return f"{m.group(1)}-00-00"
