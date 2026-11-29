"""The changes a delegatura lists as an HTML table, one row each.

About twenty delegatury keep a table per term, each with its own columns:
Warsaw's „Nazwa organu | Sygnatura / data | Przyczyna | Nr okr. | Nr listy |
Nazwa komitetu | Nazwisko i imiona radnego | Sygnatura / data | Nazwisko i
imiona”, Jelenia Góra's „Radny ustępujący” and „Radny wstępujący” groups,
Olsztyn's „Data stwierdzenia wygaśnięcia” and „Data obsadzenia mandatu”. The
columns are told apart by the words of their headers, a group header's
included, so a new layout needs no code as long as it is worded like these.
"""

import re
from dataclasses import dataclass
from html.parser import HTMLParser

from scrapers.kbw.text import fold


@dataclass
class Cell:
    text: str
    links: list[str]
    rowspan: int = 1
    colspan: int = 1


class _Tables(HTMLParser):
    """Every top-level table of a page, as rows of cells."""

    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.tables: list[tuple[str | None, list[list[Cell]]]] = []
        self._depth = 0
        self._skip = 0
        self._rows: list[list[Cell]] | None = None
        self._class: str | None = None
        self._row: list[Cell] | None = None
        self._cell: Cell | None = None

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        values = dict(attrs)
        if tag in ("script", "style"):
            self._skip += 1
        elif tag == "table":
            self._depth += 1
            if self._depth == 1:
                self._rows, self._class = [], values.get("class")
        elif self._depth != 1:
            return
        elif tag == "tr":
            self._row = []
        elif tag in ("td", "th") and self._row is not None:
            self._cell = Cell(
                "", [], _span(values.get("rowspan")), _span(values.get("colspan"))
            )
        elif tag == "a" and self._cell is not None and values.get("href"):
            self._cell.links.append(values["href"] or "")
        elif tag in ("br", "p", "div") and self._cell is not None:
            self._cell.text += " "

    def handle_endtag(self, tag: str) -> None:
        if tag in ("script", "style"):
            self._skip -= 1
        elif tag == "table":
            if self._depth == 1 and self._rows is not None:
                self.tables.append((self._class, self._rows))
                self._rows = None
            self._depth -= 1
        elif self._depth != 1:
            return
        elif tag in ("td", "th") and self._cell is not None and self._row is not None:
            self._cell.text = re.sub(
                r"\s+", " ", self._cell.text.replace("\xa0", " ")
            ).strip()
            self._row.append(self._cell)
            self._cell = None
        elif tag == "tr" and self._row is not None and self._rows is not None:
            self._rows.append(self._row)
            self._row = None

    def handle_data(self, data: str) -> None:
        if not self._skip and self._cell is not None:
            self._cell.text += data


def _span(value: str | None) -> int:
    try:
        return max(1, min(50, int(value or 1)))
    except ValueError:
        return 1


def grid(rows: list[list[Cell]]) -> list[list[Cell]]:
    """The rows with every rowspan and colspan spelled out, so that each row
    has its cell for every column."""
    out: list[list[Cell]] = []
    pending: dict[int, tuple[Cell, int]] = {}
    for row in rows:
        line: list[Cell] = []
        cells = iter(row)
        column = 0
        while True:
            if column in pending:
                spanned, left = pending.pop(column)
                if left > 1:
                    pending[column] = (spanned, left - 1)
                line.append(spanned)
                column += 1
                continue
            cell = next(cells, None)
            if cell is None:
                break
            for _ in range(cell.colspan):
                if cell.rowspan > 1:
                    pending[column] = (cell, cell.rowspan - 1)
                line.append(cell)
                column += 1
        out.append(line)
    return out


@dataclass(frozen=True)
class Row:
    """One change as a table lists it; any field the table lacks is empty."""

    council: str
    district: str
    committee: str
    reason: str
    #: Who left, and what the table says of the decision that stated it.
    ended_name: str
    ended_when: str
    #: Who came in, and what the table says of the decision that put them in
    #: („3057/2024 2024-09-16”, or „uzupełniające 2026-01-18” for a by-election).
    took_over_name: str
    took_over_when: str
    #: The seat went to a by-election, not to the next candidate on the list.
    by_election: bool
    #: Every cell of the row, for a table whose names this cannot place in
    #: columns: the matcher reads it as it reads a decision listing several.
    text: str


_ENDED = re.compile(r"\b(wygas\w*|ustepuj\w*|stwierdzeni\w*|wygasz\w*)")
_TOOK_OVER = re.compile(
    r"\b(obsadz\w*|wstepuj\w*|wstapi\w*|nowego|nowy|obejmuj\w*|objeci\w*|kandydata)"
)
_NAME = re.compile(r"\b(nazwisk\w*|imi\w*|radn\w*)\b")
_WHEN = re.compile(
    r"\b(data|daty|sygnatura|postanowieni\w*|uchwal\w*|akt|nr data|dokumentu|link)\b"
)


def _kind(label: str) -> str | None:
    """What a column holds, by the words of its header."""
    if re.search(r"\bprzyczyn|\bpodstawa prawna", label):
        return "reason"
    if re.search(r"\bokr", label) and not _NAME.search(label):
        return "district"
    if re.search(r"\bkomitet|\blist", label) and not _NAME.search(label):
        return "committee"
    if re.search(
        r"\b(nazwa organu|nazwa rady|organ|rada|rady|jst nazwa|jednostk\w*"
        r"|nazwa gminy)",
        label,
    ) and not (_NAME.search(label) or _WHEN.search(label)):
        return "council"
    ended = bool(_ENDED.search(label))
    took = bool(_TOOK_OVER.search(label))
    if _WHEN.search(label) and not re.search(r"\b(nazwisk|imi)", label):
        if took and not ended:
            return "took_over_when"
        if ended and not took:
            return "ended_when"
        return "when"
    if re.search(r"\b(nazwisk|imi)", label) or re.search(r"\bradny\b", label):
        if took and not ended:
            return "took_over_name"
        if ended and not took:
            return "ended_name"
        return "name"
    return None


def _labels(lines: list[list[Cell]], header_rows: int) -> list[str]:
    width = max(len(line) for line in lines[:header_rows])
    labels = []
    for column in range(width):
        words = []
        for line in lines[:header_rows]:
            if column < len(line):
                text = fold(line[column].text)
                if text and text not in words:
                    words.append(text)
        labels.append(" ".join(words))
    return labels


def _header_rows(lines: list[list[Cell]]) -> int:
    """How many rows the header takes: the rows before the first one with a
    digit in it, or before a row naming a group once the columns are named
    („Powiat bolesławiecki”), at most five."""
    labelled = False
    for index, line in enumerate(lines[:6]):
        texts = {cell.text for cell in line if cell.text}
        if index and any(re.search(r"\d", cell.text) for cell in line):
            return index
        if index and labelled and len(texts) == 1 and len(line) > 2:
            return index
        labelled = labelled or len(texts) > 1
    return 1


def _columns(labels: list[str]) -> dict[str, int]:
    """Each kind of column to the column holding it: the first, but for the
    names and their decisions, where an unmarked pair is read as the leaving
    one then the arriving one, as every table lists them."""
    kinds: dict[str, int] = {}
    loose_names: list[int] = []
    loose_when: list[int] = []
    for column, label in enumerate(labels):
        kind = _kind(label)
        if kind == "name":
            loose_names.append(column)
        elif kind == "when":
            loose_when.append(column)
        elif kind and kind not in kinds:
            kinds[kind] = column
    for kind, loose in (("name", loose_names), ("when", loose_when)):
        for side in ("ended_", "took_over_"):
            if f"{side}{kind}" not in kinds and loose:
                kinds[f"{side}{kind}"] = loose.pop(0)
    # „Wygaśnięcie mandatu” holding the name and the decision in one cell.
    for side in ("ended_", "took_over_"):
        if f"{side}name" not in kinds and f"{side}when" in kinds:
            kinds[f"{side}name"] = kinds[f"{side}when"]
    return kinds


#: A seat filled by a vote rather than from the list, as a cell writes it
#: („uzupełniające 2026-01-18”, „07.07.2024 (26,98%)”) or as a column's
#: header does („Data wyborów (frekw.)”; Warsaw's „Sygnatura (wybory) /
#: data” covers both, so a header's „wybory” alone says nothing).
_BY_ELECTION = re.compile(r"\b(uzupelniajac\w*|ponown\w*|przedterminow\w*|wybory)\b")
_BY_ELECTION_HEADER = re.compile(r"\b(data wyborow|frekw\w*|wyborow uzupelniajac\w*)")


def table_rows(page: str, context: str = "") -> list[Row]:
    """The changes of every table on the page.

    A row spanning the whole table names a group („Powiat bolesławiecki”) and
    goes before the council of the rows under it, as `context` (the page's
    title, for a delegatura keeping a table per council) goes before every
    one. A table whose names no header places gives its rows' text alone."""
    parser = _Tables()
    parser.feed(page)
    out: list[Row] = []
    for css_class, rows in parser.tables:
        if css_class == "change_table" or not rows:
            continue
        lines = grid(rows)
        header = _header_rows(lines)
        labels = _labels(lines, header)
        columns = _columns(labels)
        placed = "ended_name" in columns or "took_over_name" in columns
        took_over_label = (
            labels[columns["took_over_when"]] if "took_over_when" in columns else ""
        )
        group = ""

        def cell(line: list[Cell], kind: str) -> str:
            column = columns.get(kind)
            return (
                line[column].text if column is not None and column < len(line) else ""
            )

        for line in lines[header:]:
            texts = list(dict.fromkeys(c.text for c in line if c.text))
            if len(texts) == 1 and len(line) > 2:
                group = texts[0]
                continue
            if not texts:
                continue
            ended_name = cell(line, "ended_name") if placed else ""
            took_over_name = cell(line, "took_over_name") if placed else ""
            if placed and not ended_name and not took_over_name:
                continue
            took_over_when = cell(line, "took_over_when")
            out.append(
                Row(
                    council=" ".join(
                        part for part in (context, group, cell(line, "council")) if part
                    ),
                    district=cell(line, "district"),
                    committee=cell(line, "committee"),
                    reason=cell(line, "reason"),
                    ended_name=ended_name,
                    ended_when=cell(line, "ended_when"),
                    took_over_name=took_over_name,
                    took_over_when=took_over_when,
                    by_election=bool(
                        _BY_ELECTION.search(fold(took_over_when))
                        or "%" in took_over_when
                        or _BY_ELECTION_HEADER.search(took_over_label)
                    ),
                    text=" | ".join(texts),
                )
            )
    return out
