"""What every model that rates a person has in common.

A scoring model answers one question: of the people the pipeline knows about
and the site has not looked at yet, which should somebody open next? Each model
answers it from a different angle, and each writes its answer as a vote under
its own `userUid` - `pipeline-pagerank`, `pipeline-together` and so on. The
frontend treats any uid containing "pipeline" as non-human and takes the best
of them, so a model that is wrong about somebody costs a wasted click rather
than a corrupted aggregate.

Two things are shared here rather than left to each model. `Population` unpacks
the payloads once into the shapes the models actually want (who works where,
who stood for what, who sits on which board), because four models re-deriving
that from raw payload rows would be four chances to disagree about what a
missing KRS means. And `banded_scores` puts every model on the same 1-5 scale
by rank, not by value: raw model outputs are on wildly different scales - a
PageRank mass is ~1e-5, a co-appointment count is an integer - and with the
frontend taking the maximum across models, whichever model scaled itself most
generously would otherwise win every tie.

Ranking within a model is not the same as being right, though, and `ScoreRange`
is what the first measurement of that cost. `scripts/score_model_accuracy.py`
matches every human vote cast since the models went live on 2026-08-08 to the
scores standing on that person just before somebody looked at them, and asks
what the reader then said. Over 132 people:

    model      n    said interesting    wasted a click    band orders?
    turnover   43   88 %               12 %              no  (87 % -> 90 %)
    pagerank  120   66 %               34 %              no  (64 % -> 68 %)
    company   124   65 %               35 %              yes (54 % -> 88 %)
    capture   130   65 %               35 %              yes (56 % -> 80 %)
    together   51   51 %               49 %              no  (56 % -> 41 %)

against a base rate of 65 % interesting and 35 % wasted over everybody a reader
judged. "Band orders" compares the model saying 1-2 against it saying 3-5, and
the arrow is what the reader concluded; the split is significant for `company`
(p = 0.0002) and `capture` (p = 0.008) and not for the other three. Being named
at all is significant only for `turnover` (88 % against 65 %, p = 0.0001) and
for `together`, which is significantly *worse* than the pool it draws from
(51 %, p = 0.009).

So a 5 does not mean the same thing from every model: `turnover` is right about
almost everybody it names and its own ordering adds nothing, `company` and
`capture` earn their scale, and `pagerank` and `together` emit a 5 that carries
no more information than their 1 - and with the site taking the maximum, that 5
is what decides the queue.

`ScoreRange` therefore gives each model the part of the 1-5 axis its measured
accuracy supports, and `banded_scores` folds the rank bands onto it. A model
whose ceiling is 2 can never on its own put somebody in the queue, which starts
at 3; a model floored at 3 puts everybody it names there. Nothing about the
site changes - it still takes the highest score any model gave - but the
highest score now comes from whichever model has earned the right to say it.
"""

import collections
import dataclasses
import itertools
import typing

import pandas as pd

from analysis.extract import SUPERVISORY_ROLE
from analysis.payloads.person import PeoplePayloads
from analysis.payloads.site import born_another_day, day_of
from entities.company_bodies import RADA_SPOLECZNA, supervisory_body
from entities.composite import PersonScore
from scrapers.koryta.created import KorytaPeopleCreated
from scrapers.koryta.download import KorytaPeople, KorytaVotes, _missing
from scrapers.krs.list import CompaniesKRS
from scrapers.krs.researched_owners import seat_pay
from scrapers.stores import Context, Pipeline
from util.polish import names_agree

#: How strongly a published page counts as "we already decided this one is
#: interesting". A page gets published after a human wrote it up, so it is
#: firmer evidence than a single passing vote but weaker than a maximal one.
IS_PUBLIC_SCORE = 3

#: The percentile a raw score has to reach to earn each point of the 1-5 scale,
#: highest band first. Deliberately not even fifths: the point of a score is to
#: order a queue, and a queue where a fifth of everybody is a 5 orders nothing.
SCORE_BANDS: tuple[tuple[float, int], ...] = (
    (0.99, 5),
    (0.95, 4),
    (0.85, 3),
    (0.60, 2),
    (0.0, 1),
)

#: The score a person needs before the site's default queue shows them at all.
#: Mirrors `DEFAULT_MIN_VOTES` in `frontend/app/pages/eksploruj/nowe.vue`, and
#: it is the number the ranges below are drawn around: a ceiling under it keeps
#: a model out of the queue, a floor on it puts everybody it names in.
QUEUE_THRESHOLD = 3

#: The most any model gives a person whose only public posts are seats nobody
#: is paid for (`Population.holds_only_unpaid_seats`): under `QUEUE_THRESHOLD`,
#: so the queue does not put them in front of a reviewer. Decision on
#: 2026-11-11 for a rada społeczna: such people are not published for now; on
#: 2026-11-19 the same for a body whose statute pays nobody. They keep a
#: score, so None turns the rule off and the next run restores them.
UNPAID_SEATS_ONLY_CEILING: int | None = QUEUE_THRESHOLD - 1


@dataclasses.dataclass(frozen=True)
class ScoreRange:
    """How much of the 1-5 axis a model has earned.

    The band a model hands out is a rank within its own output, and a rank says
    nothing about whether the model is right. Measuring that against what
    readers concluded (see the module docstring) put the models a long way
    apart, so each gets the span its accuracy supports rather than all of them
    getting all five points.
    """

    floor: int = 1
    ceiling: int = 5

    def __post_init__(self) -> None:
        if not 1 <= self.floor <= self.ceiling <= 5:
            raise ValueError(f"{self} is not a range inside 1-5")

    def rescale(self, band: int) -> int:
        """Where a 1-5 rank band lands once folded onto this range.

        Rounded up at the halves, so a model with a narrow range still reaches
        its own ceiling - a range of 1-2 whose top band came out as 1 would be
        a model that cannot say anything at all.
        """
        width = self.ceiling - self.floor
        return self.floor + int((band - 1) * width / 4 + 0.5)


#: What a model that has not been measured gets: the whole axis, as before.
FULL_RANGE = ScoreRange()


def iter_dicts(value: typing.Any) -> typing.Iterator[dict]:
    """The dict entries of a payload list column, whatever pandas made of it.

    The same column arrives as a list of dataclass-dicts when the payloads were
    built in this process and as a list of plain dicts when they were read back
    from jsonl, and as a float NaN when the person had none.
    """
    if value is None or isinstance(value, float):
        return
    if not hasattr(value, "__iter__") or isinstance(value, (str, bytes)):
        return
    for item in value:
        if isinstance(item, dict):
            yield item


@dataclasses.dataclass
class Employment:
    krs: str
    role: str | None
    start: str | None
    end: str | None


@dataclasses.dataclass
class Candidacy:
    year: str | None
    teryt: str | None
    party: str | None
    committee: str | None


@dataclasses.dataclass
class CompanyFacts:
    name: str | None
    teryt: str | None
    is_public: bool
    #: What supervises the company: `RADA_SPOLECZNA` for an SPZOZ, empty for the
    #: rest (`entities.company_bodies.supervisory_body`).
    supervisory_body: str = ""
    #: Whether a seat here is paid, by the body's own statute, where the
    #: pipelines know (`researched_owners.seat_pay`); None elsewhere.
    paid_seats: bool | None = None


def rejestr_io_id(value: typing.Any) -> str | None:
    """The person id in a rejestr.io profile link, if there is one.

    Both sides store the whole URL (`https://rejestr.io/osoby/312837`), some of
    them with a trailing slash, so compare the id rather than the string. Takes
    `Any` because the value arrives from a DataFrame, where a missing entry is
    NaN rather than None.
    """
    if not isinstance(value, str):
        return None
    ident = value.strip().rstrip("/").rsplit("/", 1)[-1]
    return ident if ident.isdigit() else None


def person_key(
    rejestr_io: typing.Any, name: typing.Any, born: str | None = None
) -> str:
    """What identifies one person of the payloads.

    rejestr.io's id where there is one, else the name with the birth date: the
    people only an odpis names have no id, and thousands of them share a name
    with another. The bare name is left for a row with neither.

    The id form carries the `rejestr.io/` prefix, and nobody is called
    `rejestr.io/312837`, so the forms cannot collide.
    """
    ident = rejestr_io_id(rejestr_io)
    if ident:
        return f"rejestr.io/{ident}"
    return f"{name} {born}" if born else str(name)


def is_gone(page: typing.Any) -> bool:
    """Whether a site row is a page merged into another or removed.

    Its document stays so that its url and the decision resolve, but no reader
    can open it: no score may land on it, and it says nothing about whether its
    person has been judged, since a merge moves the human votes to the page it
    keeps. A field only some rows carry is NaN on the rest, which is truthy; a
    `KorytaPeople` output from before `deleted` was kept has no such column.
    """
    merged_into = page.get("merged_into")
    deleted = page.get("deleted")
    return (not _missing(merged_into) and bool(str(merged_into).strip())) or (
        not _missing(deleted) and bool(deleted)
    )


@dataclasses.dataclass
class Population:
    """Everyone a model can see, and what the site already thinks of them.

    Keyed by `person_key` throughout. A page is matched to its payload row by
    the rejestr.io id where both carry one, and around a sixth of pages, which
    have none, by the name and the birth date together.

    The population is whatever the payload run covered. `Extract` filters by
    region unless asked for everything, so a regional run gives a regional
    graph: someone whose only tie to a known face runs through a company in the
    next voivodeship is invisible to it. That is the same horizon the current
    model has, not a new limitation.
    """

    #: Payload rows, one per person, in payload order.
    people: pd.DataFrame
    #: Person key -> the koryta node a score on them lands on. Only people the
    #: site has a live page for (`is_gone`); a model cannot vote on anybody
    #: else. Where several pages share a key, one still waiting for a verdict.
    node_ids: dict[str, str]
    #: Person key -> posts held, in payload order.
    employments: dict[str, list[Employment]]
    #: Person key -> candidacies stood.
    candidacies: dict[str, list[Candidacy]]
    #: KRS -> everybody the payloads put in that company.
    roster: dict[str, list[str]]
    #: KRS -> what the KRS register says about the company.
    companies: dict[str, CompanyFacts]
    #: Person key -> how firmly the site has already judged them. Positive for
    #: a published page or an upvote, negative for a downvote, absent for the
    #: unexamined. This is the ground truth the models generalise from, so it
    #: counts humans only - seeding a model on the pipeline's own past votes
    #: would just teach it to repeat itself.
    seed_weights: dict[str, float]
    #: The people eligible for a score: known to the site, with no page of
    #: theirs published or voted on by a human, whatever the vote said. Rating
    #: anybody else is telling somebody something they already know.
    shortlist: list[str]
    #: Person key -> the name the site shows, for the score rows a run writes.
    #: The site's spelling rather than the payload's, because that is what a
    #: reader comparing the two will have in front of them.
    names: dict[str, str] = dataclasses.field(default_factory=dict)

    def seeds(self, sign: int = 1) -> dict[str, float]:
        """Confirmed people whose judgement went the given way, weight positive."""
        return {
            key: abs(weight)
            for key, weight in self.seed_weights.items()
            if weight * sign > 0
        }

    def has_candidacy(self, key: str) -> bool:
        return bool(self.candidacies.get(key))

    def is_rada_spoleczna_seat(self, post: Employment) -> bool:
        """Whether this post is a seat on a rada społeczna, which is unpaid.

        The role says it is a seat on the supervisory organ rather than a job
        in the management, and the company says that organ is a rada
        społeczna. The role alone cannot: the register gives every
        supervisory seat the same label. A Zarząd post at an SPZOZ is its
        salaried director and is not one.
        """
        company = self.companies.get(post.krs)
        return (
            company is not None
            and company.supervisory_body == RADA_SPOLECZNA
            and post.role == SUPERVISORY_ROLE
        )

    def is_unpaid_seat(self, post: Employment) -> bool:
        """Whether nobody is paid for this post: any post at a body whose
        statute pays nobody (`CompanyFacts.paid_seats`), else a seat on a rada
        społeczna. A statute that pays outranks the legal form, as on the site
        (`unpaidSeats` in frontend/shared/companyBodies.ts)."""
        company = self.companies.get(post.krs)
        if company is not None and company.paid_seats is not None:
            return not company.paid_seats
        return self.is_rada_spoleczna_seat(post)

    def holds_only_unpaid_seats(self, key: str) -> bool:
        """Whether this person holds a seat nobody is paid for and no other
        post at a company known to be public, ended posts included."""
        holds_seat = False
        for post in self.employments.get(key, []):
            if self.is_unpaid_seat(post):
                holds_seat = True
                continue
            company = self.companies.get(post.krs)
            if company is not None and company.is_public:
                return False
        return holds_seat

    def display_name(self, key: str) -> str:
        """What to call this person in the output.

        Every key a run scores comes from a koryta row, so `names` has it; the
        fallback is for a caller assembling a `Population` by hand.
        """
        return self.names.get(key) or key


def _paid_seats(krs: object) -> bool | None:
    pay = seat_pay(krs)
    return None if pay is None else pay.paid


def banded_scores(
    raw: typing.Mapping[str, float], span: ScoreRange = FULL_RANGE
) -> dict[str, int]:
    """Put a model's raw output on the shared 1-5 scale, inside its own range.

    By rank, so the shape of the raw distribution does not matter: PageRank
    masses are a power law and co-appointment counts are small integers with
    ties everywhere, and both need to come out as a usable shortlist. People
    scoring zero or less are dropped rather than banded - a model saying
    nothing about somebody is not a vote.

    The rank band is then folded onto `span`, which is how a model that ranks
    its own people perfectly well but is wrong about most of them stops
    outranking one that is right. Ranking and being right are separate
    questions and only the first is knowable without a reader.
    """
    series = pd.Series(raw, dtype="float64")
    positive = series[series > 0]
    if positive.empty:
        return {}

    percentile = positive.rank(pct=True, method="average")

    def band(value: float) -> int:
        for floor, points in SCORE_BANDS:
            if value >= floor:
                return points
        return 1

    return {str(name): span.rescale(band(value)) for name, value in percentile.items()}


def demote_unpaid_seats_only(
    banded: typing.Mapping[str, int], population: Population
) -> dict[str, int]:
    """`banded`, with everybody whose only public posts are seats nobody is
    paid for held at `UNPAID_SEATS_ONLY_CEILING`; unchanged while that is
    None."""
    ceiling = UNPAID_SEATS_ONLY_CEILING
    if ceiling is None:
        return dict(banded)
    return {
        key: min(score, ceiling) if population.holds_only_unpaid_seats(key) else score
        for key, score in banded.items()
    }


class PeopleScoreModel(Pipeline):
    """A model that nominates people to look at next.

    Subclasses set `filename` and `model_tag` and implement `raw_scores`. The
    base handles who is eligible, the 1-5 banding, the rada społeczna ceiling
    and the output shape.
    """

    #: The `userUid` this model's votes are stored under. Anything containing
    #: "pipeline" reads as non-human to the frontend; the tag after it is what
    #: tells two models apart in `stats.votes.models`.
    model_tag: str = "pipeline"

    #: How much of the 1-5 axis this model has earned, measured against what
    #: readers said about the people it named. A model nobody has checked yet
    #: keeps the whole axis - the range is a record of a measurement, not a
    #: guess, and guessing one would be worse than leaving it alone.
    score_range: ScoreRange = FULL_RANGE

    people_payloads: PeoplePayloads
    people_koryta: KorytaPeople
    #: The pages the people import created since the export: the night makes
    #: its new hires' pages after it, and they are the people the queue is for.
    people_created: KorytaPeopleCreated
    people_votes: KorytaVotes
    companies_krs: CompaniesKRS

    def raw_scores(self, ctx: Context, population: Population) -> dict[str, float]:
        """This model's opinion, on whatever scale suits it, keyed by person key.

        Scores for people outside the shortlist are ignored, so a model is free
        to compute over everybody - the graph models have to.
        """
        raise NotImplementedError

    def bands(self, raw: typing.Mapping[str, float]) -> dict[str, int]:
        """The raw scores on the shared 1-5 scale: by rank within the model,
        folded onto its range, unless a model's raw score already means
        something on its own."""
        return banded_scores(raw, self.score_range)

    def process(self, ctx: Context):
        population = self.population(ctx)
        print(
            f"{type(self).__name__}: {len(population.people)} people, "
            f"{len(population.seeds())} positive seeds, "
            f"{len(population.seeds(-1))} negative, "
            f"{len(population.shortlist)} on the shortlist"
        )

        raw = self.raw_scores(ctx, population)
        eligible = set(population.shortlist)
        banded = self.bands(
            {key: score for key, score in raw.items() if key in eligible}
        )
        demoted = demote_unpaid_seats_only(banded, population)
        held = sum(1 for key, score in demoted.items() if score != banded[key])
        if held:
            print(
                f"{type(self).__name__}: {held} people whose only public posts "
                f"are unpaid seats held at {UNPAID_SEATS_ONLY_CEILING}"
            )
        banded = demoted

        records = [
            dataclasses.asdict(
                PersonScore(
                    node_id=population.node_ids[key],
                    name=population.display_name(key),
                    score=score,
                    model=self.model_tag,
                )
            )
            for key, score in banded.items()
        ]
        if not records:
            print(f"{type(self).__name__} found nobody to score")
            return pd.DataFrame(columns=["node_id", "name", "score", "model"])

        df = pd.DataFrame.from_records(records)
        df = df.sort_values(by="score", ascending=False).reset_index(drop=True)
        print(f"{type(self).__name__} scored {len(df)} people")
        print(df["score"].value_counts().sort_index(ascending=False))
        return df.astype({"score": "int32"})

    def population(self, ctx: Context) -> Population:
        people = self.people_payloads.read_or_process(ctx)
        koryta = self.people_koryta.read_or_process(ctx)
        created = self.people_created.read_or_process(ctx)
        votes = self.people_votes.read_or_process(ctx)
        companies = self.companies_krs.read_or_process(ctx)

        employments: dict[str, list[Employment]] = {}
        candidacies: dict[str, list[Candidacy]] = {}
        roster: dict[str, list[str]] = {}
        # The ways a page can name a payload row, for `key_of`: a rejestr.io id,
        # a birth date with a name beside it, and a name alone.
        keys_by_rejestr: dict[str, str] = {}
        rows_born: dict[str, list[tuple[str, str]]] = collections.defaultdict(list)
        keys_by_name: dict[str, set[str]] = collections.defaultdict(set)
        birth_dates: dict[str, str | None] = {}

        for _, row in people.iterrows():
            name = str(row.get("name"))
            born = day_of(row.get("birthDate"))
            key = person_key(row.get("rejestrIo"), name, born)
            ident = rejestr_io_id(row.get("rejestrIo"))
            if ident:
                keys_by_rejestr.setdefault(ident, key)
            if born:
                rows_born[born].append((name, key))
            keys_by_name[name].add(key)
            birth_dates[key] = born

            posts = [
                Employment(
                    krs=str(company["krs"]),
                    role=company.get("role"),
                    start=company.get("start"),
                    end=company.get("end"),
                )
                for company in iter_dicts(row.get("companies"))
                if company.get("krs")
            ]
            employments[key] = posts
            for post in posts:
                roster.setdefault(post.krs, []).append(key)

            candidacies[key] = [
                Candidacy(
                    year=election.get("election_year"),
                    teryt=election.get("teryt"),
                    party=election.get("party"),
                    committee=election.get("committee"),
                )
                for election in iter_dicts(row.get("elections"))
            ]

        def key_of(entry) -> str:
            """The payload row this koryta node is: by the rejestr.io id, then
            by a name that agrees and the same birth date, as the ingest finds
            a person (`SiteSnapshot.resolve`).

            The name alone will do only where one row has it, and the node
            neither links an entry nor stores another birth date. A node with
            no row gets a key of its own.
            """
            ident = rejestr_io_id(entry.get("rejestrIo"))
            if ident and ident in keys_by_rejestr:
                return keys_by_rejestr[ident]
            name, born = str(entry.get("full_name")), day_of(entry.get("birth_date"))
            same = {
                key
                for other, key in rows_born.get(born or "", ())
                if names_agree(other, name)
                # One entry is one person: a node linking another is not theirs.
                and not (ident and key.startswith("rejestr.io/"))
            }
            if len(same) == 1:
                return same.pop()
            named = keys_by_name.get(name, set())
            if len(named) == 1 and not ident:
                key = next(iter(named))
                if not born_another_day(birth_dates[key], born):
                    return key
            return f"page {entry.get('id')}"

        # The pages created since the export after its own, so that a person
        # one of those already stands for keeps it: a page created since for
        # the same person is the identity lookup missing them, and taking
        # their score away from the page people have worked on would be the
        # wrong way round. A new page is not published and nobody has voted on
        # it, so it is read below as a candidate.
        pages = itertools.chain(
            ((entry, False) for _, entry in koryta.iterrows()),
            (
                (entry, True)
                for _, entry in self.created_since(koryta, created).iterrows()
            ),
        )
        node_ids, names, seed_weights, judged = self.judge_pages(
            pages,
            key_of,
            self.human_votes(votes, koryta),
            self.human_voted_nodes(votes),
        )

        return Population(
            people=people,
            node_ids=node_ids,
            employments=employments,
            candidacies=candidacies,
            roster=roster,
            companies=self.company_facts(companies),
            seed_weights=seed_weights,
            shortlist=[
                key for key in node_ids if key not in judged and key in employments
            ],
            names=names,
        )

    @staticmethod
    def judge_pages(
        pages: typing.Iterable[tuple[pd.Series, bool]],
        key_of: typing.Callable[[pd.Series], str],
        human_votes: typing.Mapping[str, float],
        looked_at: typing.Container[str],
    ) -> tuple[dict[str, str], dict[str, str], dict[str, float], set[str]]:
        """What the site's pages say of each person key: the page a score on
        them lands on, the name it shows, their seed weight, and whether they
        have been judged.

        `pages` are (row, created since the export) pairs. Being judged is a
        fact about the person, not the page: two pages can share a key (a
        duplicate nobody has merged yet, or namesakes with no rejestr.io id),
        and either of them published or voted on settles it. Their weight is
        the best said of any of them.
        """
        node_ids: dict[str, str] = {}
        names: dict[str, str] = {}
        seed_weights: dict[str, float] = {}
        judged: set[str] = set()
        gone = 0
        for entry, new_page in pages:
            if is_gone(entry):
                gone += 1
                continue
            key = key_of(entry)
            if new_page and key in node_ids:
                continue
            node_id = str(entry.get("id"))
            name = str(entry.get("full_name"))

            is_public = entry.get("is_public", False)
            if pd.isna(is_public):
                is_public = False

            if is_public or node_id in looked_at:
                judged.add(key)
                # A vote that sums to nothing still means somebody looked; only
                # a direction is something to learn from.
                weight = IS_PUBLIC_SCORE if is_public else human_votes.get(node_id)
                if weight:
                    seed_weights[key] = max(seed_weights.get(key, weight), weight)
            else:
                # The score lands on a page still waiting for a verdict.
                node_ids[key] = node_id
                names[key] = name
            node_ids.setdefault(key, node_id)
            names.setdefault(key, name)

        if gone:
            print(f"{gone} pages merged away or removed left out")
        return node_ids, names, seed_weights, judged

    @staticmethod
    def created_since(koryta: pd.DataFrame, created: pd.DataFrame) -> pd.DataFrame:
        """The pages created today that the export does not have.

        One the export has was created before it was taken, and the export is
        the one to read it from: it knows whether the page has been published
        or voted on since.
        """
        if created is None or created.empty:
            return pd.DataFrame(columns=["id", "full_name", "rejestrIo"])
        known = set(koryta["id"].astype(str)) if "id" in koryta else set()
        new = created[~created["id"].astype(str).isin(known)]
        if len(new):
            print(f"{len(new)} pages created since the export join the site's people")
        return new

    @staticmethod
    def human_votes(votes: pd.DataFrame, koryta: pd.DataFrame) -> dict[str, float]:
        """Node id -> the sum of what people voted on it.

        `KorytaPeople.votes_interesting` would be the obvious source and is the
        wrong one: it is the site's own aggregate, which includes the
        pipeline's vote. A model seeded on it would be seeded on its own output
        and, worse, `shortlist` would drop everybody the pipeline had ever
        scored, so no run after the first could revise a score.
        """
        if votes.empty or "person_koryta_id" not in votes:
            return {}
        totals: dict[str, float] = {}
        for _, row in votes.iterrows():
            target = row.get("person_koryta_id")
            interesting = row.get("interesting")
            # NaN rather than a blank is what a vote with no node on it looks
            # like once pandas has been through it, and NaN is truthy - see
            # `KorytaVotes.process`, which is where those get dropped now.
            if pd.isna(target) or interesting is None or pd.isna(interesting):
                continue
            node_id = str(target).strip()
            if not node_id:
                continue
            totals[node_id] = totals.get(node_id, 0.0) + float(interesting)
        return totals

    @staticmethod
    def human_voted_nodes(votes: pd.DataFrame) -> set[str]:
        """The node ids somebody has voted on, whatever they said.

        The site's `humanVoted`. Not a question `human_votes` can answer: its
        sum is zero for a neutral vote, a vote on quality alone and two readers
        cancelling out, as it is for nobody having looked.
        """
        if votes.empty or "person_koryta_id" not in votes:
            return set()
        return {
            str(target).strip()
            for target in votes["person_koryta_id"]
            if not _missing(target) and str(target).strip()
        }

    @staticmethod
    def company_facts(companies: pd.DataFrame) -> dict[str, CompanyFacts]:
        if companies.empty or "krs" not in companies:
            return {}
        if "form" not in companies:
            print(
                "CompaniesKRS has no form column: no rada społeczna seat can be "
                "told apart, so only bodies whose statute pays nobody hold anyone "
                "under UNPAID_SEATS_ONLY_CEILING"
            )
        facts = {}
        for _, row in companies.iterrows():
            krs = row.get("krs")
            if not krs or pd.isna(krs):
                continue
            is_public = row.get("is_public", False)
            # NaN where the register gave no form; `supervisory_body` wants a
            # string or None.
            form = row.get("form")
            facts[str(krs)] = CompanyFacts(
                name=row.get("name"),
                teryt=str(row["teryt_code"]) if row.get("teryt_code") else None,
                is_public=bool(is_public) if not pd.isna(is_public) else False,
                supervisory_body=supervisory_body(
                    form if isinstance(form, str) else None,
                    row.get("supervisory_organ"),
                ),
                paid_seats=_paid_seats(krs),
            )
        return facts
