"""The PKW candidacies of the pages no register person stands for.

`PeopleMerged` starts from the register, so the page of somebody no company's
books name - many an MP and senator - gets none of its candidacies. Here the
page is the person: its name and full birth date, with the Wikipedia article it
links, against PKW's candidacies.

As there, a candidacy goes to whoever it does not contradict, however many
people have the name (decision on 2026-10-07), and arrives as a draft for the
reviewers to judge. Each is held to its own row rather than to the record it
was merged into, which pools the runs PKW gives no age for with whichever
namesake has one.
"""

import re
import typing
from collections import defaultdict
from dataclasses import dataclass
from datetime import date
from urllib.parse import unquote

import pandas as pd

from analysis.payloads.election import get_election_type
from analysis.payloads.site import _records, election_kind
from analysis.people import middle_names_agree, middle_names_confirm
from analysis.people_krs_merged import PeopleKRSMerged
from analysis.people_pkw_merged import (
    CANDIDACY_FIELDS,
    candidacy_rows,
    mandate_changes,
)
from analysis.people_wiki_merged import PeopleWikiMerged
from analysis.utils import as_sequence
from scrapers.kbw.changes import KbwMandateChanges
from scrapers.koryta.download import (
    KorytaEdges,
    KorytaNodes,
    KorytaRemovedCandidacies,
)
from scrapers.pkw.ages import age_fits
from scrapers.pkw.process import PeoplePKW
from scrapers.stores import Context, Pipeline
from util.polish import names_agree

#: Before it a local run stood in a województwo that is gone, and a Sejm one in
#: no place PKW gives.
FIRST_YEAR = 1998
#: The other województwo of the four European districts that take in two, by the
#: one their runs are filed under (`european_districts` in scrapers.pkw.okregi).
EUROPEAN_PAIRS = {"28": "20", "12": "26", "02": "16", "08": "32"}


class PagesPKW(Pipeline):
    """A row for each such page PKW has a candidacy for: its id, its name and
    its `elections`, each with the `CANDIDACY_FIELDS` a merged record's have."""

    filename = "pages_pkw"
    dtype = {"koryta_id": str}

    nodes: KorytaNodes
    edges: KorytaEdges
    removed: KorytaRemovedCandidacies
    people_krs: PeopleKRSMerged
    people_wiki: PeopleWikiMerged
    people_pkw: PeoplePKW
    mandates: KbwMandateChanges

    def process(self, ctx: Context):
        pages = unregistered_pages(
            self.nodes.read_or_process(ctx),
            self.edges.read_or_process(ctx),
            self.removed.read_or_process(ctx),
            self.people_krs.read_or_process(ctx),
            self.people_wiki.read_or_process(ctx),
        )
        pkw = self.people_pkw.read_or_process(ctx)
        changes = mandate_changes(pkw, self.mandates.read_or_process(ctx))
        return pages_pkw(ctx, pages, pkw, changes)


@dataclass(frozen=True)
class Page:
    """What a page tells its person's candidacies by."""

    id: str
    name: str
    born: date
    #: Its own middle names, or the article's where it has none.
    middle: str
    #: Whether the article is a politician's.
    politician: bool
    #: Where the candidacies it holds were stood.
    places: frozenset[str]
    #: The year, the kind of election and the place of each candidacy taken
    #: off it as somebody else's.
    removed: frozenset[tuple[str, str | None, str]]


@dataclass(frozen=True, eq=False)
class Run:
    """A PKW candidacy under a page's name."""

    row: dict[str, typing.Any]
    year: int
    kind: str | None
    place: str
    middle: str
    #: None on the lists that give no age.
    birth_year: int | None


def _day(value: typing.Any) -> date | None:
    try:
        return date.fromisoformat(str(value)[:10])
    except ValueError:
        return None


def _key(first: typing.Any, surname: typing.Any) -> str:
    """A name as `people_merged` compares one: a double surname's hyphen or
    space alike (`surname_key` there)."""
    return re.sub(r"[ –-]+", " ", f"{first or ''} {surname or ''}".lower()).strip()


def _keys(name: str) -> list[str]:
    """The keys PKW's rows of the person may have: the surname is the last word
    of a page's name or, as in „Anna Lipa van Dąb”, the last few."""
    first, *rest = name.split()
    return [_key(first, " ".join(rest[n:])) for n in range(len(rest))]


def unregistered_pages(
    nodes: pd.DataFrame,
    edges: pd.DataFrame,
    removed: pd.DataFrame,
    krs_people: pd.DataFrame,
    wiki_people: pd.DataFrame,
) -> list[Page]:
    """The pages with a full birth date, their own or their article's, that no
    register person stands for: none has the entry the page links, and none its
    name and birth date."""
    entries = {str(id) for ids in krs_people["rejestrio_id"] for id in as_sequence(ids)}
    people = {}
    for node in _records(nodes[nodes["type"] == "person"]):
        entry = re.search(r"osoby/(\d+)", node.get("rejestrIo", ""))
        if (
            not node.keys() & {"deleted", "merged_into"}
            and len(node.get("name", "").split()) > 1
            and not (entry and entry[1] in entries)
        ):
            people[node["id"]] = node

    links = {id: unquote(node.get("wikipedia", "")) for id, node in people.items()}
    linked = wiki_people[wiki_people["source"].isin(set(links.values()))]
    articles = {article["source"]: article for article in _records(linked)}
    born, told = {}, {}
    for id, node in people.items():
        article = articles.get(links[id], {})
        own, its = _day(node.get("birthDate")), _day(article.get("birth_date"))
        if day := own or its:
            born[id] = day
            # An article of somebody born on another day says nothing.
            told[id] = article if its in (None, day) else {}

    days = {day.isoformat() for day in born.values()}
    registered: dict[str, list[str]] = defaultdict(list)
    for person in _records(krs_people[krs_people["birth_date"].isin(days)]):
        registered[person["birth_date"]] += as_sequence(person["full_name"])
    places, off = defaultdict(set), defaultdict(set)
    ran = edges[edges["type"].eq("election") & edges["source"].isin(set(born))]
    for edge in _records(ran):
        target = edge.get("target", "")
        if "deleted" not in edge and target.startswith("teryt"):
            places[edge["source"]].add(target.removeprefix("teryt"))
    for run in _records(removed):
        off[run["koryta_id"]].add((run["year"], run.get("kind"), run["teryt"]))

    return [
        Page(
            id=id,
            name=people[id]["name"],
            born=day,
            middle=" ".join(people[id]["name"].split()[1:-1])
            or told[id].get("second_name", ""),
            politician=told[id].get("is_polityk") == "Polityk",
            places=frozenset(places[id]),
            removed=frozenset(off[id]),
        )
        for id, day in born.items()
        if not any(
            names_agree(people[id]["name"], name)
            for name in registered[day.isoformat()]
        )
    ]


def pages_pkw(
    ctx: Context, pages: list[Page], pkw: pd.DataFrame, changes: pd.DataFrame | None
) -> pd.DataFrame:
    """`PagesPKW`'s rows for `pages`, out of `pkw` (`PeoplePKW`)."""
    named = {key for page in pages for key in _keys(page.name)}
    keys = [_key(*name) for name in zip(pkw["first_name"], pkw["last_name"])]
    candidacy_rows(ctx.con, pkw[pd.Index(keys).isin(list(named))], changes)
    found = ctx.con.execute("SELECT * FROM people_pkw_merged_raw")
    columns = [column[0] for column in found.description]
    runs = defaultdict(list)
    for values in found.fetchall():
        row = dict(zip(columns, values))
        run = Run(
            row={name: row[name] for name in CANDIDACY_FIELDS},
            year=int(row["election_year"]),
            kind=election_kind(get_election_type(row["election_type"])),
            place=re.sub("^(..)00$", r"\1", row["teryt_candidacy_powiat"] or ""),
            middle=row["second_name"] or "",
            birth_year=row["birth_year"] and int(row["birth_year"]),
        )
        if run.place and run.year >= FIRST_YEAR:
            runs[_key(row["first_name"], row["last_name"])].append(run)

    rows = []
    for page in pages:
        namesakes = [run for key in _keys(page.name) for run in runs[key]]
        elections = sorted(
            (run.row for run in own_runs(page, namesakes)),
            key=lambda row: (row["election_year"], str(row)),
        )
        if elections:
            rows.append(
                {
                    "koryta_id": page.id,
                    "name": page.name,
                    # Two namesakes on one list, both of the age.
                    "elections": [
                        row
                        for n, row in enumerate(elections)
                        if row not in elections[:n]
                    ],
                }
            )
    print(
        f"{len(pages)} dated pages no register person stands for, {len(rows)} with "
        f"a PKW candidacy: {sum(len(row['elections']) for row in rows)} candidacies"
    )
    return pd.DataFrame(rows, columns=["koryta_id", "name", "elections"])


def own_runs(page: Page, runs: list[Run]) -> list[Run]:
    """The runs, of those under the page's name, that nothing says are somebody
    else's. Off stay those of another middle name; of another age than PKW
    gives, to the day (decision on 2026-12-23); and those in a place shown to
    be a namesake's, every year of them (decision on 2026-12-09): the page lost
    a run of that election there (`_lost`), or the person stood in it elsewhere
    (`_parted`).

    The national lists since 2001 give no age. Theirs are taken where something
    else says the person stands for election, and as `_likely` tells them from
    a namesake's."""
    lost = _lost(page, runs)
    dated, undated, others = [], [], []
    for run in runs:
        if run in lost or not middle_names_agree(run.middle, page.middle):
            others.append(run)
        elif run.birth_year is None:
            undated.append(run)
        elif age_fits(run.year, run.row["office"], run.birth_year, page.born):
            dated.append(run)
        else:
            others.append(run)

    own, elsewhere = _parted(page, dated)
    others += elsewhere
    if not (own or page.places or page.politician):
        return []
    # Twice, as what the first pass takes says where the person stands.
    for _ in range(2):
        around = {place[:2] for place in page.places | {run.place for run in own}}
        own += [
            run
            for run in undated
            if run not in own and _likely(page, run, others, around)
        ]
    return _parted(page, own)[0]


def _lost(page: Page, runs: list[Run]) -> list[Run]:
    """The runs in the places the page lost one in. One with the person's own
    middle name stays, as the person may stand where a namesake does, unless
    the run that went had that name too."""
    lost = []
    for year, kind, place in page.removed:
        there = [run for run in runs if run.place == place]
        went = [
            run for run in there if str(run.year) == year and kind in (None, run.kind)
        ]
        others = [
            run for run in there if not middle_names_confirm(run.middle, page.middle)
        ]
        if went:
            lost += others if any(run in others for run in went) else there
    return lost


def _likely(page: Page, run: Run, others: list[Run], around: set[str]) -> bool:
    """Whether a run with no age is the page's person's rather than one of the
    namesakes' the `others` are: by the middle name where only one side bears
    it, failing that by a województwo the person stands in."""
    if not others:
        return True
    ours = middle_names_confirm(run.middle, page.middle)
    theirs = any(middle_names_confirm(run.middle, other.middle) for other in others)
    if ours != theirs:
        return ours
    district = {run.place[:2]}
    if run.kind == "european":
        district.add(EUROPEAN_PAIRS.get(run.place, ""))
    return bool(district & around)


def _same_place(one: str, other: str) -> bool:
    """A województwo is no other place than a powiat in it."""
    return one.startswith(other) or other.startswith(one)


def _parted(page: Page, runs: list[Run]) -> tuple[list[Run], list[Run]]:
    """The runs, and those of them in a place that is a namesake's. Nobody
    stands in two places in one election, so where one of the two is known to
    be the person's - the page holds a run there, or failing that the middle
    name is theirs - the other is somebody else's, with every run there. Where
    neither is known both stay, for the reviewers to tell."""

    signs: list[typing.Callable[[Run], bool]] = [
        lambda run: any(_same_place(run.place, place) for place in page.places),
        lambda run: middle_names_confirm(run.middle, page.middle),
    ]
    elections = defaultdict(list)
    for run in runs:
        elections[run.year, run.kind].append(run)
    taken: set[str] = set()
    for stood in elections.values():
        for sign in signs:
            here = {run.place for run in stood if sign(run)}
            if here and all(_same_place(one, two) for one in here for two in here):
                taken |= {
                    run.place
                    for run in stood
                    if not any(_same_place(run.place, place) for place in here)
                }
                break
    elsewhere = [
        run
        for run in runs
        if any(run.place.startswith(place) for place in taken)
        and not any(sign(run) for sign in signs)
    ]
    return [run for run in runs if run not in elsewhere], elsewhere
