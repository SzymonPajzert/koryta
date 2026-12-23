"""Whether an owner the register struck out had sold, off the odpis pełny.

The register lists an owner of a spółka z o.o. from 10% of the capital up. So
it strikes one out for selling, and just as well for falling under 10% when
others pay in new capital: DALKIA JAROCIN's entry of 2008-10-17 struck out
GMINA JAROCIN, which kept its 1,636 shares until 2013. A page names as a former
owner only one that sold (decision on 2026-12-23).

The odpis pełny gives each owner's shares and the capital entry by entry.
`read_holdings` reads them off the odpisy on file, and `Holdings.sold` compares
the part of the capital that no listed owner holds before an entry and after it.

A module of its own, because an edit to `odpis_pdf` or `odpis_history` has the
night parse every odpis on file again.
"""

import hashlib
import inspect
import math
import re
import typing
from collections.abc import Callable, Collection, Sequence
from dataclasses import dataclass

from scrapers.krs import odpis_files, odpis_pdf
from scrapers.krs.odpis_history import Document, Parsed, ParsedCache, parse_stored
from scrapers.krs.stakes import LEAST_SHARE_VALUE, amount
from scrapers.stores import Context

#: The roles an odpis pełny names a company's owners under
#: (`odpis_pdf.ROLE_BY_RUBRYKA`): the wspólnicy of a spółka z o.o. and the sole
#: shareholder of a spółka akcyjna.
SOLE_SHAREHOLDER = "jedyny_akcjonariusz"
OWNER_ROLES = ("wspolnik", SOLE_SHAREHOLDER)

#: A value, the entry that wrote it and the one that struck it out, None while
#: it stands. A list once it comes back from a memo.
Span = Sequence[typing.Any]

_KRS_NUMBER = re.compile(r"\d{4,10}")
_FIGURE = re.compile(r"\d[\d .]*(?:,\d+)?")
#: "1.636 UDZIAŁÓW" at the head of a line, which `odpis_pdf.iter_sections` would
#: take for a field numbered 1.
_DOTTED_THOUSANDS = re.compile(r"(?m)^\s*\d{1,3}(?:\.\d{3})+(?!\d)")
#: A KRS number alone on its line, which `odpis_pdf` takes for an entry's number
#: where the owner has a second one after it.
_LONE_NUMBER = re.compile(r"(?m)^\s*(\d{10})\s*$")


def krs_number(text: str) -> str | None:
    """The number an odpis gives of an owner that is a company. The older
    entries leave it blank."""
    found = _KRS_NUMBER.search(text)
    return found[0].zfill(10) if found else None


def _figures(text: str) -> list[float]:
    found = (figure.replace(" ", "").rstrip(".") for figure in _FIGURE.findall(text))
    return [value for value in map(amount, found) if value]


def capital_of(text: str) -> float | None:
    return max(_figures(text), default=None)


def worth(shares: str) -> float | None:
    """What an owner's shares are worth together, in PLN.

    The register words it freely - "2215 UDZIAŁÓW PO 50,00 ZŁ = 110.750,00 ZŁ",
    "46-27600 ZŁ", "JEDEN UDZIAŁ O WARTOŚCI 5.000,00 ZŁ" - but counts the shares
    first, and the total is the largest figure it prints. None where that makes
    a share worth less than the law allows: the total is missing then, or
    misprinted.
    """
    figures = _figures(re.sub(r"^\s*JEDEN\b", "1", shares))
    if not figures or max(figures) < (LEAST_SHARE_VALUE - 0.01) * figures[0]:
        return None
    return max(figures)


def _at(spans: Sequence[Span], entry: float) -> typing.Any:
    """The value that stood right after `entry`, or None."""
    for added, removed, value in spans:
        if added <= entry and (removed is None or entry < removed):
            return value
    return None


@dataclass
class Holdings:
    """A company's capital and each owner's shares over the entries, in PLN."""

    krs: str
    capital: Sequence[Span]
    #: Per owner: when it was `listed`, its `krs` number if it is a company, what
    #: its `shares` were worth, and when it held the `whole`.
    owners: Sequence[dict[str, Sequence[Span]]]

    def _listed(self, entry: int) -> dict[int, float | None]:
        """What each owner listed right after `entry` held, by its place among
        the owners; None where the figure does not read."""
        listed = {
            place: owner
            for place, owner in enumerate(self.owners)
            if _at(owner["listed"], entry)
        }
        # The register's word for the whole counts for a lone owner only, as in
        # `stakes.register_stakes`.
        if len(listed) == 1:
            [(place, owner)] = listed.items()
            if _at(owner["whole"], entry):
                return {place: _at(self.capital, entry)}
        return {place: _at(owner["shares"], entry) for place, owner in listed.items()}

    def unlisted(self, entry: int) -> float | None:
        """The part of the capital nobody listed held right after `entry`; None
        where a figure does not read."""
        capital = _at(self.capital, entry)
        shares = [*self._listed(entry).values()]
        read = [value for value in shares if value is not None]
        if capital is None or len(read) < len(shares):
            return None
        held = sum(read)
        if held >= capital + 1:
            # Shares two people hold jointly are printed beside each.
            held = sum(set(read))
        return None if held >= capital + 1 else capital - held

    def sold(self, entry: int) -> bool | None:
        """Whether whoever `entry` struck out had parted with its shares.

        It had where nobody unlisted held anything after the entry, or no more
        than before it: listed owners took its shares over. Where the unlisted
        part grew, it may have kept that much, if under the 10% the register
        lists an owner from. It sold all the same where it had held more, and
        has none left once the listed owners hold the whole, at any later entry.

        None where the figures do not say.
        """
        left, before = self.unlisted(entry), self.unlisted(entry - 1)
        if left is None:
            return None
        if left < 1:
            return True
        if before is None:
            return None
        if left < before + 1:
            return True
        stayed = self._listed(entry)
        gone = [had for i, had in self._listed(entry - 1).items() if i not in stayed]
        kept = min(left - before, _at(self.capital, entry) / 10)
        return min((had or 0 for had in gone), default=0) >= kept + 1 and any(
            later > entry and self._whole_is_listed(later) for later in self._entries()
        )

    def gone(self, entry: int) -> list[tuple[str | None, float | None]]:
        """Whom `entry` struck out: the KRS number of each, None where the odpis
        prints none, and the part of the capital it had had, in per cent."""
        capital, stayed = _at(self.capital, entry - 1), self._listed(entry)
        return [
            (
                _at(self.owners[place]["krs"], entry - 1),
                100 * had / capital if had and capital else None,
            )
            for place, had in self._listed(entry - 1).items()
            if place not in stayed
        ]

    def numbers(self, added: float, removed: float) -> dict[str, int]:
        """The KRS numbers printed over the years of the owner that these
        entries listed last and struck out, `removed` infinity for one still
        listed, each with the entry that wrote it."""
        return {
            number: entry
            for owner in self.owners
            for *entries, _ in owner["listed"][-1:]
            if (entries[0], entries[1] or math.inf) == (added, removed)
            for entry, _, number in owner["krs"]
            if number
        }

    def _whole_is_listed(self, entry: int) -> bool:
        left = self.unlisted(entry)
        return left is not None and left < 1

    def _entries(self) -> set[int]:
        spans = [self.capital, *(s for owner in self.owners for s in owner.values())]
        return {
            entry
            for span in spans
            for added, removed, _ in span
            for entry in (added, removed)
            if entry is not None
        }


def nobody_unlisted(aktualny: dict) -> bool:
    """Whether the owners an odpis aktualny lists hold the whole capital, so
    that nobody the register struck out before has a share left."""
    dzial1 = (aktualny.get("odpis") or {}).get("dane", {}).get("dzial1", {})
    capital = (dzial1.get("kapital") or {}).get("wysokoscKapitaluZakladowego") or {}
    owners = dzial1.get("wspolnicySpzoo", []) + dzial1.get("jedynyAkcjonariusz", [])
    today = Holdings(
        krs="",
        capital=[(0, None, capital_of(capital.get("wartosc") or ""))],
        owners=[
            {
                "listed": [(0, None, True)],
                "krs": [],
                "shares": [(0, None, worth(owner.get("posiadaneUdzialy") or ""))],
                "whole": [
                    (0, None, owner.get(whole))
                    for whole in ("czyPosiadaCaloscUdzialow", "czyPosiadaCaloscAkcji")
                    if owner.get(whole)
                ],
            }
            for owner in owners
        ],
    )
    return bool(owners) and today._whole_is_listed(0)


# ------------------------------------------------------- reading the documents
COLUMNS = ("krs", "capital", "owners")


def _spans(
    group: odpis_pdf.FieldGroup, read: Callable[[str], typing.Any]
) -> list[Span]:
    return [
        (int(v.added), int(v.removed) if v.removed else None, read(v.value))
        for v in group.versions
        if v.added and v.value
    ]


def holdings_of(doc: Document) -> Parsed:
    """What one odpis gives `Holdings`: names nobody, so any machine may keep it."""
    try:
        text = odpis_pdf.extract_text(doc.content)
    except Exception as problem:  # noqa: BLE001 - one unreadable PDF is not the run
        return [], f"{doc.krs}: {type(problem).__name__}: {problem}"[:200]
    text = _DOTTED_THOUSANDS.sub(lambda figure: figure[0].replace(".", ""), text)
    text = _LONE_NUMBER.sub(r"KRS \1", text)
    capital: list[Span] = []
    owners: list[dict[str, list[Span]]] = []
    for section in odpis_pdf.iter_sections(text):
        role = odpis_pdf.role_of(section.rubryka)
        for group in section.groups:
            label = odpis_pdf.fold(group.label)
            if label.startswith("wysokosc kapitalu zakladowego"):
                capital = _spans(group, capital_of)
            elif role not in OWNER_ROLES:
                continue
            elif label.startswith("nazwisko"):
                listed = _spans(group, bool)
                whole = listed if role == SOLE_SHAREHOLDER else []
                owner = {"listed": listed, "krs": [], "shares": [], "whole": whole}
                owners.append(owner)
            elif owners and label.startswith("numer krs"):
                owners[-1]["krs"] = _spans(group, krs_number)
            elif owners and label.startswith("posiadane przez wspolnika udzialy"):
                owners[-1]["shares"] = _spans(group, worth)
            elif owners and label.startswith("czy wspolnik posiada calosc udzialow"):
                owners[-1]["whole"] = _spans(group, lambda v: v.startswith("TAK"))
    return [{"krs": doc.krs, "capital": capital, "owners": owners}], None


def _version() -> str:
    """A digest of this module: an edit to it parses its odpisy again, the few
    hundred `CompaniesKRS` asks about."""
    this = inspect.getmodule(_version)
    assert this is not None, "a function defined in a module has one"
    return hashlib.sha1(inspect.getsource(this).encode()).hexdigest()[:16]


def read_holdings(ctx: Context, krss: Collection[str]) -> dict[str, Holdings]:
    """The holdings of each of `krss` with a readable odpis on file."""
    stored = odpis_files.stored_odpisy(ctx)
    cache = ParsedCache(ctx, "holdings", COLUMNS, _version())
    rows, failed = parse_stored(
        ctx, {krs: stored[krs] for krs in krss if krs in stored}, holdings_of, cache
    )
    for problem in failed:
        print(f"    {problem}")
    return {row["krs"]: Holdings(**row) for row in rows}
