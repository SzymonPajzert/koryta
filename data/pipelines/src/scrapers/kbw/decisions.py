"""What a decision on a council seat says, apart from who it names.

A komisarz wyborczy's postanowienie states that a mandate has ended
(„stwierdzenia wygaśnięcia mandatu”), or puts the next candidate of the list
into the seat („obsadzenia mandatu”, „wstąpienia”, „objęcia mandatu”); many
of the second kind name the councillor who left too. A council's own uchwała,
and the komisarz's obwieszczenia listing several changes, read the same way.
Each komisarz has worded them differently over the years, so this reads
anchors rather than a template: the kind, the dates, the reason.

Who the decision names is `scrapers.kbw.match`'s: it looks the council's
candidates up in the text, and asks `role_at` which side of the change each
name stands on.
"""

import re
from dataclasses import dataclass
from datetime import date

from scrapers.kbw.text import dates_in, fold

#: Words that put the name after them on the leaving side.
_ENDED = re.compile(r"\b(wygasniec\w*|wygasl\w*|wygasz\w*|ustepuj\w*)")
#: The clause that ends a mandate and says why, after a heading that can run
#: for longer than a reason is looked for in.
_STATED = re.compile(r"\bstwierdz(?:a|ic|am) (?:sie )?wygasniecie\b")
#: „w miejsce Jana Kowalskiego”: the predecessor. Not „na jego miejsce”,
#: which points back at a name already given.
_IN_PLACE_OF = re.compile(r"\b(?:w|na) miejsce (?!jego\b|jej\b|wygasl|radnych\b)")
#: Words that put the name after them on the arriving side; not „objęcia
#: mandatu” where it follows „pierwszeństwa do”, see `_WAIVED`.
_TOOK_OVER = re.compile(
    r"\b(wstepuj\w*|wstapi\w*|wstapil\w*|obejmuj\w*|(?<!pierwszenstwa do )objeci\w*|"
    r"(?<!pierwszenstwa do )obsadz\w*|wstepujac\w*|nowego radnego|nowy radny"
    r"|kandydat\w*|obj[ae]l\w*|kolejno najwieksz\w* liczb\w*)"
)
#: „obsadzenie mandatu radnego Rady Miejskiej w Radomiu - Jan Kowalski”: who came
#: in, in a list with a name for each decision.
_FILLED_BY = re.compile(
    r"\bobsadzeni\w* mandat\w* radn\w+ (?:rady \w+|rm) w \w+ (?:pan\w* )?$"
)
#: „w związku ze zrzeczeniem się pierwszeństwa do obsadzenia mandatu przez
#: Pana Jana Kowalskiego”: the next on the list, who let the seat pass.
_WAIVED = re.compile(r"\bpierwszenstwa do (obsadzeni|objeci)\w* mandat\w* przez")

#: An election to another office, where nothing says which.
OTHER_OFFICE = "wybór na inny urząd"
#: „wyboru na burmistrza”, „na stanowisko burmistrza”; a scan's „wyborunaburmistrza”.
_ELECTED = r"wyb(?:or\w*|ran\w*) ?na ?(?:(?:stanowisko|urzad) ?)?"

#: What speaks against the councillor. The site says one of these only where the
#: paper states it, in the clause that ends the mandate: „z powodu utraty prawa
#: wybieralności”. Not by the point of the Kodeks alone, by the judgement a notice
#: cites, by an office the councillor took, nor by the law its reasoning recites.
NOT_ELIGIBLE = "utrata prawa wybieralności"
BROKE_A_BAN = "naruszenie zakazu łączenia mandatu z funkcją lub działalnością"
NO_DECLARATION = "niezłożenie oświadczenia majątkowego"
NO_OATH = "odmowa złożenia ślubowania"
RECALLED = "odwołanie w referendum"
GRAVE = frozenset({NOT_ELIGIBLE, BROKE_A_BAN, NO_DECLARATION, NO_OATH, RECALLED})

#: The reasons, as the site words them, after what the decisions write.
#: The verb forms the takeover decisions use - „nie zrzekł się
#: pierwszeństwa”, „nie utracił prawa wybieralności” - are left out on
#: purpose: only the nouns name a reason. The grave ones are read in a scan
#: that joined its words too: „Zpowoduutratyprawawybieralnosci”.
REASONS: tuple[tuple[re.Pattern[str], str], ...] = (
    # Not „zrzeczenia się pierwszeństwa”, of the next on the list.
    (re.compile(r"\bzrzeczeni(?!\w* sie pierwsz)"), "zrzeczenie się mandatu"),
    (re.compile(r"\b(smierc|smierci|smiercia|zgon|zmarl)"), "śmierć"),
    # The act says „wybór na wójta” of all three, so the wójt comes last.
    (re.compile(_ELECTED + "prezydenta"), "wybór na prezydenta miasta"),
    (re.compile(_ELECTED + "burmistrza"), "wybór na burmistrza"),
    # Warsaw's table has one cell for the three: „wójta /burmistrza / prezydenta”.
    (re.compile(_ELECTED + "wojta burmistrza"), OTHER_OFFICE),
    (re.compile(_ELECTED + "wojta"), "wybór na wójta"),
    (
        re.compile(r"\bparlamentu europejskiego"),
        "wybór na posła do Parlamentu Europejskiego",
    ),
    (re.compile(r"\bobjeci\w* mandatu posla"), "objęcie mandatu posła"),
    (
        re.compile(r"\b(na pos[lt]a\b|na sejm\b|poslem|posla do sejmu)"),
        "wybór na posła",
    ),
    (re.compile(r"\b(senatora|senatorem)\b"), "wybór na senatora"),
    (
        # Not the act's own words for both of its cases, „utrata prawa wybieralności
        # lub nieposiadanie go w dniu wyborów”.
        re.compile(r"utra(?:t[a-z]*?|cie) ?(?:prawa ?)?wybieralnosci(?! ?lub)"),
        NOT_ELIGIBLE,
    ),
    (
        re.compile(r"niezlozeni[a-z ]{0,60}?oswiadczeni[a-z ]{0,25}?majatkow"),
        NO_DECLARATION,
    ),
    (re.compile(r"odmow[a-z]*? ?zlozenia ?slubowani"), NO_OATH),
    # Not „w związku z ustawowym zakazem łączenia”, which says no breach.
    (re.compile(r"naruszeni[a-z ]{0,40}?zakazu"), BROKE_A_BAN),
    (
        re.compile(r"\b(niewaznosc\w*|uniewaznieni\w*)"),
        "unieważnienie wyboru przez sąd",
    ),
    (re.compile(r"odwolan[a-z ]{0,60}?referend"), RECALLED),
)
#: „art. 383 § 1 pkt 4”, „art. 383 § 2a w związku z § 1 pkt 4”; „art. 3831 pkt 4”
#: and „art.383 s 1 pkt 4” where the text lost its „§”.
_LEGAL_BASIS = re.compile(r"art ?383(?:(?!art).){0,30}?1 ?pkt ?(\d)(?!\d)")
#: Art. 383 § 1 of the Kodeks wyborczy, point by point, as 1,700 decisions
#: that cite a point and word the reason too use them (2014-2026): 407 deaths
#: under point 1, 1,205 resignations under point 4. Point 6 is any election
#: to another office: 490 a mayor's, 66 a poseł's, 7 a senator's. The rest are
#: `GRAVE`, and point 2 is two reasons besides.
_POINTS = {
    "1": "śmierć",
    "4": "zrzeczenie się mandatu",
    "6": OTHER_OFFICE,
}

# From here to `_ONE_SEAT` the text is read with its spaces out: a scan joins
# words and breaks them, „mandaturadnego”, „Rady Mi asta”.
#: What an act or a delegatura's list calls itself.
_PAPER = re.compile(
    r"postanow|uchwa[lt]|obwieszcz|zarzadz|zmian|zestawien|wykaz|rejestr|terminarz"
)
#: What it calls itself where it ends no mandate: „o wynikach wyborów
#: uzupełniających”, whose winner stood for a seat of their own; „o
#: nieprzeprowadzaniu wyborów” for one that ended before; a judgement.
_NO_ACT = re.compile(
    r"wynikachwyborow(uzup|ponown|przedterm)|nieprzeprowadz"
    r"|wyrokwimieniurzeczypospolitej"
)
#: The Ordynacja wyborcza, which the Kodeks replaced in 2011: a paper under it is
#: of a council elected before the terms read.
_OLD_LAW = "ordynacj"

#: The seats of a council, by the word that tells its kind: a town's „Rada
#: Miejska” and a gmina's are named alike.
_GMINA = frozenset({"Rada gminy", "Rada miasta"})
_SEATS = {
    "powiat": frozenset({"Rada powiatu"}),
    "dzielnic": frozenset({"Rada dzielnicy"}),
    "gmin": _GMINA,
    "miejsk": _GMINA,
    "miast": _GMINA,
    "mst": _GMINA,
    "sejmik": frozenset({"Sejmik"}),
}
#: One council. The heading of 2018 lists them all, „wybranego w wyborach do rad
#: gmin, rad powiatów, sejmików województw”, in the plural.
_COUNCIL = re.compile(
    r"rad(?:y|a|e|zie)(powiat|dzielnic|gmin|miejsk|miast|mst)|(sejmik)(?!ow)"
)

#: A decision on one seat is shorter than this. A longer paper is a list, which
#: names some councils by their town alone.
_ONE_SEAT = 6000

#: A term by its years or its last day, and the year of its vote.
_TERMS = (
    (re.compile(r"\bkadencj\w* (?:\w+ )?2014 2018\b"), 2014),
    (
        re.compile(
            r"\bkadencj\w* (?:\w+ )?2018 202[34]\b"
            r"|\buplywajac\w* (?:w dniu|z dniem) 30 kwietnia 2024\b"
        ),
        2018,
    ),
    (re.compile(r"\bkadencj\w* (?:\w+ )?2024 2029\b"), 2024),
)

_DISTRICT = re.compile(r"\bokreg\w* wyborcz\w*(?: (?:nr|numer))? (\d{1,2})\b")
_LIST = re.compile(r"\blist\w*(?: (?:nr|numer))? (\d{1,2})\b")


@dataclass(frozen=True)
class Decision:
    #: The text states that a mandate ended, or names the councillor whose
    #: seat is being filled.
    ended: bool
    #: The text puts somebody into a seat.
    took_over: bool
    #: The decision's own day, the first date its heading gives.
    decided: date | None
    #: The day a mandate ended on, where the text gives one apart from the
    #: decision's: „stwierdza się wygaśnięcie z dniem 31 października 2024”,
    #: „z upływem dnia 21 października 2018”.
    effective: date | None
    #: In a decision filling a seat, the day of the decision that stated the
    #: seat empty, where it cites one.
    expiry_decided: date | None
    #: The year of the vote the seat was won at, where the text says which: by
    #: the day of the vote, or by the years or the last day of the term.
    term: int | None
    reason: str | None
    districts: tuple[int, ...]
    lists: tuple[int, ...]
    #: Whose mandate: "council" for a councillor's („mandatu radnego”),
    #: "mayor" for a wójt's, burmistrz's or prezydent's, None where the text
    #: says neither.
    about: str | None = None
    #: The seats the council it names has, where it names one kind of council;
    #: empty where it names none, or several.
    council: frozenset[str] = frozenset()


#: Somebody comes into a seat, a scan's „najegomiejscewstepujePan” too.
_CAME_IN = re.compile(
    r"obsadzeni|wstapieni|objeci|wstepuje|wstapil|obejmuje|zmian\w{0,3}wskladzie"
)
_ABOUT_COUNCIL = re.compile(
    r"mandat(?:y|u|ow|em)?(?:radn|wskladzie|dorady)"
    r"|(?:radn(?:ego|ej|ym|a)|sklad(?:u|zie)?)(?:rady|sejmik)"
)
_ABOUT_MAYOR = re.compile(r"mandat(?:y|u|ow|em)?(?:wojt|burmistrz|prezydent)")


def reason_of(text: str) -> str | None:
    """The reason a mandate ended, worded as the site words it, from a
    decision's or a table cell's text, or by the point of the Kodeks it cites
    („art. 383 § 1 pkt 4”); None where it says neither. A `GRAVE` one only
    where the act itself says it, before its „Uzasadnienie”."""
    folded = fold(text)
    act = folded.partition("uzasadnieni")[0]
    for pattern, reason in REASONS:
        if pattern.search(act if reason in GRAVE else folded):
            return reason
    basis = _LEGAL_BASIS.search(folded)
    return _POINTS.get(basis.group(1)) if basis else None


def _cut(folded: str, start: int, end: int) -> str:
    """The folded text from `start` to `end`. One that starts within the reasoning
    begins with its word, so that `reason_of` still knows it for what it is."""
    lead = "uzasadnieni " if "uzasadnieni" in folded[:start] else ""
    return lead + folded[start:end]


def reason_beside(folded: str, position: int, names: list[int]) -> str | None:
    """The reason that follows the name at `position` of the folded text, up to the
    next of `names` or clause: a paper that ends several mandates words each one's."""
    end = min([position + 400, *(name for name in names if name > position)])
    beside = _cut(folded, position, end)
    return reason_of(re.split(r"\b(?:stwierdz|radn[ya]\b)", beside)[0])


#: The title of a column of names, in a delegatura's table kept as a PDF: its rows are
#: several acts, and its first date is one of them.
_TABLE = re.compile(r"\b(?:imie i nazwisko|nazwisko i imie) (?:radn|w b p)")


def is_table(folded: str) -> bool:
    return bool(_TABLE.search(folded))


#: A word a line's end broke, „wstę- puje”, „Ja- cek”; not „Jan Klonek- kandydat”.
_BROKEN = re.compile(
    r"(?<=[a-ząćęłńóśźż])-\s+(?=[a-ząćęłńóśźż])(?!kandydat|(?:z|w|we|na|do|nr)\b)"
)
#: The words a decision names somebody after, and where a scan joined two words:
#: „wygasł jestJanKLONEK”; not OCR's „KLONEwICZ”.
_NAMES_AFTER = re.compile(
    r"(wygas\w?\s*(?:jest|by[lłt]a?)|obejmuje|wst[eę]puje"
    r"|mandatu\s*(?:radne(?:go|j)|[Ww][oó]jta|[Bb]urmistrza|[Pp]rezydenta)"
    r"(?:\s*Pan[ai](?![a-ząćęłńóśźż]))?)\s*(.{0,60})",
    re.S,
)
_JOINT = re.compile(
    r"(?<![A-ZĄĆĘŁŃÓŚŹŻ][a-ząćęłńóśźż])(?<=[a-ząćęłńóśźż])(?=[A-ZĄĆĘŁŃÓŚŹŻ])"
)


def names_apart(text: str) -> str:
    """The text with its broken words whole, and with the words apart where a decision
    says who left or came in, and a scan joined them. Not the rest of it: a chairman's
    signature and a letter's address would be names then too."""
    return _NAMES_AFTER.sub(
        lambda m: f"{m.group(1)} {_JOINT.sub(' ', m.group(2))}", _BROKEN.sub("", text)
    )


def states_changes(text: str) -> bool:
    """Whether a paper says who left a council or came in, in the terms read: an
    act, or a list of such acts. Not a by-election's result nor a judgement, nor
    a councillor's own letter, which names the chairman it is written to too."""
    joined = fold(text).replace(" ", "")
    if _OLD_LAW in joined or _NO_ACT.search(joined[:300]):
        return False
    return bool(_PAPER.search(joined))


def _council(joined: str) -> frozenset[str]:
    if len(joined) > _ONE_SEAT:
        return frozenset()
    kinds = {_SEATS[rada or sejmik] for rada, sejmik in _COUNCIL.findall(joined)}
    return next(iter(kinds)) if len(kinds) == 1 else frozenset()


#: „(w dniu) 16 czerwca 2020 r. wygasł mandat radnej”.
_EXPIRED = re.compile(r"\d{1,4} ?\w+ ?\d{2,4} (?:r )?wygas[a-z] ?mandat")


def _ends_mandate(before: str, after: str) -> bool:
    """Whether a date is the day a mandate ended, by the words `before` it and
    those from it on: „z dniem …”, „z upływem dnia …”; in a notice of a mandate a
    judgement ended, „w dniu … wygasł mandat”, or the day the judgement was final."""
    return before.replace(" ", "").endswith(
        ("zdniem", "zuplywemdnia", "uprawomocnieniemsiewdniu")
    ) or bool(_EXPIRED.match(after))


def _after(folded: str, pattern: re.Pattern[str], window: int) -> str:
    match = pattern.search(folded)
    return _cut(folded, match.start(), match.start() + window) if match else ""


def read_decision(text: str) -> Decision:
    """The kind, dates and reason of one decision's text (a PDF's text layer,
    its OCR, or a Dziennik Urzędowy act)."""
    folded = fold(text)
    joined = folded.replace(" ", "")
    heading = folded[:600]
    ended = bool(_ENDED.search(folded))
    took_over = bool(_CAME_IN.search(joined))
    dated = dates_in(text)
    decided = None
    for position, day in dated:
        before = fold(text[max(0, position - 12) : position])
        if before.endswith("z dnia") or before.endswith("dnia"):
            decided = day
            break
    if decided is None and dated:
        decided = dated[0][1]

    effective = None
    expiry_decided = None
    election_day = None
    for position, day in dated:
        # „stwierdzonym Postanowieniem Nr 9/2021 Komisarza Wyborczego
        # w Warszawie I z dnia 9 lutego 2021”: the decision cited can be far.
        before = fold(text[max(0, position - 120) : position])
        if _ends_mandate(before, fold(text[position : position + 60])):
            effective = effective or day
        elif re.search(
            r"(przeprowadzon\w*|zarzadzon\w*|wyborach|wyborow)\b.{0,40}"
            r"(w dniu|na dzien)$",
            before,
        ):
            election_day = election_day or day
        elif (
            took_over
            and day != decided
            and re.search(
                r"(postanowieni\w*|uchwal\w*|stwierdzon\w*)\b.{0,80}z dnia$", before
            )
        ):
            expiry_decided = expiry_decided or day

    reason = reason_of(_after(folded, _STATED, 600)) or reason_of(
        _after(folded, _ENDED, 600)
    )
    if reason is None and not took_over:
        reason = reason_of(heading)

    return Decision(
        ended=ended,
        took_over=took_over,
        decided=decided,
        effective=effective,
        expiry_decided=expiry_decided,
        term=election_day.year
        if election_day
        else next((year for named, year in _TERMS if named.search(folded)), None),
        reason=reason,
        districts=tuple(sorted({int(m) for m in _DISTRICT.findall(folded)})),
        lists=tuple(sorted({int(m) for m in _LIST.findall(folded)})),
        about="council"
        if _ABOUT_COUNCIL.search(joined)
        else "mayor"
        if _ABOUT_MAYOR.search(joined)
        else None,
        council=_council(joined),
    )


def filled_by(folded: str, position: int) -> bool:
    """Whether the name at `position` of a list's folded text is of who came in."""
    return bool(_FILLED_BY.search(folded[:position]))


#: „w miejsce Pana Jana Kowalskiego Pani Anny Nowak, kandydatki …”: she came in, and
#: he did not, nor where „kandydatki z tej samej listy Anny Nowak” follows his name.
_CANDIDATE = re.compile(r"(?:(?!pan|ktor)[a-z]+ ){2,4}kandydat")
_PREDECESSOR = re.compile(r"\bmiejsce (?:radn\w* |pan\w* )*$")


def role_at(folded: str, position: int) -> str | None:
    """Which side of the change the name at `position` of the folded text
    stands on, by the nearest anchor word before it: "ended" for the
    councillor who left, "took_over" for the one who came in, "waived" for a
    candidate who let the seat pass, None where no anchor comes before it."""
    if _CANDIDATE.match(folded, position) and not _PREDECESSOR.search(
        folded, 0, position
    ):
        return "took_over"
    best: tuple[int, str] | None = None
    for pattern, role in (
        (_ENDED, "ended"),
        (_IN_PLACE_OF, "ended"),
        (_TOOK_OVER, "took_over"),
        (_WAIVED, "waived"),
    ):
        for match in pattern.finditer(folded, 0, position):
            if best is None or match.start() > best[0]:
                best = (match.start(), role)
    return best[1] if best else None
