"""Which companies a run asks the ministry about, and in which register first.

Pure: it is handed the candidates, what the bucket holds, what the bulletin
says and what api-krs has already settled, and decides. Nothing here makes a
request, so every rule is tested on its own.
"""

import re
import typing
from collections import Counter
from collections.abc import Collection, Iterable, Mapping
from dataclasses import dataclass
from pathlib import Path

import pandas as pd

from scrapers.krs import odpis_files
from scrapers.krs.columns import flag, is_public
from scrapers.krs.odpis_attempts import ABSENT, UNANSWERED
from scrapers.krs.scrape import QueryType, RejestrIOQuery

#: What the paid job buys about a company that the odpis now tells for free:
#: everybody tied to it, now and before. `REJESTRIO_ORG`, the company record,
#: is not among them -- the odpis says nothing of what rejestr.io adds to it.
COMPANY_CONNECTIONS = frozenset(
    {
        QueryType.REJESTRIO_ORG_KRS_POWIAZANIA_AKTUALNE,
        QueryType.REJESTRIO_ORG_KRS_POWIAZANIA_HISTORYCZNE,
    }
)

#: What one rejestr.io call costs, as `RejestrIOQuery.cost` prices it.
PLN_PER_CALL = 0.05

REASON_FILE = "krs_file"
REASON_GRAPH = "graph"
#: A company an earlier run owes an answer (`overdue`).
REASON_OVERDUE = "overdue"
#: A company of the graph with no odpis pełny on file (`without_odpis`).
REASON_NO_ODPIS = "no_odpis"

#: Which of those a run asks about too (`--missing`): the public ones; then the
#: ones the site has a page for, which the pipeline calls private (site); or
#: then every private one (all).
MISSING_PUBLIC = "public"
MISSING_SITE = "site"
MISSING_ALL = "all"
MISSING = (MISSING_PUBLIC, MISSING_SITE, MISSING_ALL)

_KRS_LINE = re.compile(r"^\d{10}$")


@dataclass(frozen=True)
class Candidate:
    """A company somebody wants an odpis of, and why."""

    krs: str
    reason: str
    #: The register the source says it is in, "" when it does not know.
    hint: str = ""
    #: rejestr.io connection calls the paid job would make for it.
    paid_calls: int = 0


@dataclass(frozen=True)
class Ask:
    """One company this run asks about, with the registers in the order to try."""

    krs: str
    registers: tuple[str, ...]
    reason: str
    #: On file already, and asked for again.
    refresh: bool = False
    paid_calls: int = 0


@dataclass
class Plan:
    asks: list[Ask]
    #: On file, and the bulletin names no entry since.
    held: int = 0
    #: Fetched today already: once a day is what the bucket's names allow.
    fetched_today: int = 0
    #: Left for the next run by the cap.
    deferred: int = 0


def read_krs_file(path: Path) -> list[Candidate]:
    """KRS numbers one per line, optionally TAB and the register (P or S).

    The `krs_todo.tsv` the CRU crawl writes reads as it is; columns after the
    second are ignored, and so are blank lines and ``#`` comments. A line whose
    first field is not exactly ten digits is refused with its number: a bogus
    KRS would be asked about on every run.
    """
    candidates: list[Candidate] = []
    seen: set[str] = set()
    for number, line in enumerate(path.read_text(encoding="utf-8").splitlines(), 1):
        if not line.strip() or line.lstrip().startswith("#"):
            continue
        fields = [f.strip() for f in line.split("\t")]
        if not _KRS_LINE.match(fields[0]):
            raise SystemExit(f"{path}:{number}: not a 10-digit KRS: {line!r}")
        known = len(fields) > 1 and fields[1] in odpis_files.REGISTERS
        hint = fields[1] if known else ""
        if fields[0] not in seen:
            seen.add(fields[0])
            candidates.append(Candidate(krs=fields[0], reason=REASON_FILE, hint=hint))
    return candidates


def from_queries(queries: Iterable[RejestrIOQuery]) -> list[Candidate]:
    """The company part of `ScrapeRejestrIO`, in its order: person feeds stay paid."""
    candidates: list[Candidate] = []
    seen: set[str] = set()
    for query in queries:
        if query.krs is None or query.krs.id in seen:
            continue
        seen.add(query.krs.id)
        candidates.append(
            Candidate(
                krs=query.krs.id,
                reason=query.primary_reason,
                paid_calls=sum(1 for q in query.queries if q in COMPANY_CONNECTIONS),
            )
        )
    return candidates


def owed_by_the_queue(
    candidates: Iterable[Candidate],
    companies: pd.DataFrame,
    attempts: Mapping[str, str],
) -> list[Candidate]:
    """The queue's companies the paid job would buy connections for, public first.

    What `--queue` adds to a graph run. The night's paid step buys a company
    only once its free odpis was asked for and did not come, and the graph run
    asks only for what the bulletin names and the public companies with none
    on file - so a company that came into the queue another way waited for
    nobody. On 2026-10-15, 960 of the queue's 1,024 such companies had no odpis
    on file; 493 of them were private, which the gap never reaches, and half
    of the 467 public ones came after the 2,220th of its 2,868, some nine
    nights off.

    A company the queue lists for its odpis aktualny alone is `krs_free`'s, and
    one the service last said is in neither register (`attempts`: KRS to the
    newest attempt's status) is left out, as `without_odpis` leaves it out.
    """
    krs = companies["krs"].astype(str).str.zfill(10)
    unknown = pd.Series(False, index=companies.index)
    public = set(krs[is_public(companies.get("is_public", unknown))])
    owed = [c for c in candidates if c.paid_calls and attempts.get(c.krs) != ABSENT]
    return [c for c in owed if c.krs in public] + [
        c for c in owed if c.krs not in public
    ]


def from_graph(companies: pd.DataFrame) -> list[Candidate]:
    """Every company the pipelines know (`CompaniesKRS`), the public ones first.

    The order is what a capped run reaches first: a publicly owned company is
    the one a page is likeliest to show.
    """
    krs = companies["krs"].astype(str).str.zfill(10)
    public = companies.get("is_public", pd.Series(False, index=companies.index))
    ordered = pd.concat([krs[public.eq(True)], krs[~public.eq(True)]])
    return [Candidate(krs=k, reason=REASON_GRAPH) for k in dict.fromkeys(ordered)]


def changed_since(
    candidates: Iterable[Candidate], changes: Mapping[str, str], since: str
) -> list[Candidate]:
    """The candidates whose entry the bulletin names on or after `since`, an ISO day."""
    return [c for c in candidates if changes.get(c.krs, "") >= since]


def is_current(held: odpis_files.StoredOdpis | None, changed: str | None) -> bool:
    """Whether the odpis on file has the entry's last change, `changed` being
    the last day the bulletin names it."""
    return held is not None and (changed is None or changed < held.day)


def overdue(
    companies: pd.DataFrame,
    attempts: Mapping[str, tuple[str, str]],
    stored: Mapping[str, odpis_files.StoredOdpis],
    changes: Mapping[str, str],
    limit: int,
) -> list[Candidate]:
    """The companies an earlier run owes an answer, the longest waiting first,
    at most `limit` of them.

    `--changed-since` asks about a company while its entry is new, and not
    again. One is owed where its last try got no answer (`attempts`: KRS to
    how the newest ended and when), or where the graph's odpis on file is from
    before its last entry: no try is on record where the service cut a run
    short or the bulletin came late. On 2026-12-23 that was 65 of the
    site's companies, 22 of them with a failed try.

    A failed one waits from its last try, so that one that keeps failing goes
    to the back. One the service last said is in neither register is left out.
    """
    graph = set(companies["krs"].astype(str).str.zfill(10))
    since: dict[str, str] = {}
    for krs in graph | set(attempts):
        status, at = attempts.get(krs, ("", ""))
        if status == ABSENT or is_current(stored.get(krs), changes.get(krs)):
            continue
        if status in UNANSWERED:
            since[krs] = at
        elif krs in graph and krs in stored:
            since[krs] = changes[krs]
    ordered = sorted(since, key=lambda krs: (since[krs], krs))
    return [Candidate(krs=k, reason=REASON_OVERDUE) for k in ordered[:limit]]


def without_odpis(
    companies: pd.DataFrame,
    stored: Collection[str],
    attempts: Mapping[str, str],
    private: bool = False,
    site: Iterable[str] = (),
) -> list[Candidate]:
    """The graph's companies with no odpis pełny on file, in the order to ask.

    The gap the bulletin does not close. `--changed-since` asks a company only
    once the bulletin names it again, so one that came into the graph after its
    last register entry - a public owner's company found by the register job,
    one a feed names, one that holds only rejestr.io's historical feed - was
    never asked at all: 739 live companies held only that feed on 2026-10-09.

    The public ones first. Then `site`, in the order given: the companies the
    site has a page for and the pipeline calls private, most likely public
    first. Nothing else asks for them - a struck-off one is never named by the
    bulletin again - so a public owner that only the odpis names stays unread:
    on 2026-11-19, 529 of them had no odpis of any kind, Tauron Ciepło and PGE
    KWB Bełchatów among them. They need not be in the graph. The rest of the
    graph only with `private`. Within the graph's groups, the
    live companies come before those the register has struck off
    (`CompaniesKRS`'s `struck_off`): a live company's odpis names the board it
    has now. The struck-off owner rule makes public many old companies of the
    state groups, which the graph's order - the KRS number's - puts first: on
    2026-10-09 they were 1,252 of the 4,153 public ones in the gap, and 130 to
    184 of each of the first seven nights' ~235 asks. The service gives a
    struck-off company's odpis too, with the boards it had, so they are asked
    for after. Within those, the companies never asked come before those whose
    last attempt got no answer, so a few that keep failing do not hold up the
    rest. One whose last answer was that neither register has the number
    (`attempts`: KRS to the newest attempt's status) is left out: it would
    answer the same every night.
    """
    krs = companies["krs"].astype(str).str.zfill(10)
    unknown = pd.Series(False, index=companies.index)
    public = is_public(companies.get("is_public", unknown))
    # An output written before the column existed: all of them live, which
    # is the order the gap had then.
    struck = flag(companies.get("struck_off", unknown))
    groups: list[Iterable[str]] = [
        krs[public & standing] for standing in (~struck, struck)
    ]
    groups.append([str(k).zfill(10) for k in site])
    if private:
        groups += [krs[~public & standing] for standing in (~struck, struck)]
    ordered: list[str] = []
    for group in groups:
        gap = [
            k
            for k in dict.fromkeys(group)
            if k not in stored and attempts.get(k) != ABSENT
        ]
        ordered += [k for k in gap if k not in attempts]
        ordered += [k for k in gap if k in attempts]
    return [Candidate(krs=k, reason=REASON_NO_ODPIS) for k in dict.fromkeys(ordered)]


def joined(*lists: Iterable[Candidate]) -> list[Candidate]:
    """The candidates of each list in turn, a company only where it comes first."""
    seen: set[str] = set()
    out: list[Candidate] = []
    for candidates in lists:
        for candidate in candidates:
            if candidate.krs not in seen:
                seen.add(candidate.krs)
                out.append(candidate)
    return out


def register_hints(settled: Mapping[str, set[QueryType]]) -> dict[str, str]:
    """The register api-krs found a company in, from where it answered 404.

    A company sits in one register and the other answers 404 for it
    (`scrape.settled_registers`), so a 404 from S means P and the reverse.
    """
    hints = {}
    for krs, answered in settled.items():
        p_missing = QueryType.API_KRS_ODPIS_AKTUALNY_P in answered
        s_missing = QueryType.API_KRS_ODPIS_AKTUALNY_S in answered
        if p_missing != s_missing:
            hints[str(krs).zfill(10)] = "S" if p_missing else "P"
    return hints


def order(first: str) -> tuple[str, ...]:
    """Both registers, the likely one first: a wrong guess costs one request."""
    return (first, "S" if first == "P" else "P")


def select(
    candidates: Iterable[Candidate],
    stored: Mapping[str, odpis_files.StoredOdpis],
    changes: Mapping[str, str],
    hints: Mapping[str, str],
    today: str,
    limit: int,
) -> Plan:
    """The run's asks, in candidate order, and what was left out and why.

    An odpis on file is fetched again only when the bulletin names the entry
    on or after the day it was fetched: the history only grows when the entry
    changes, and a change the same day may have come after the fetch. Never
    twice in one day -- one name per company per day is all the bucket holds.
    The register comes from the odpis on file, then the source's hint, then
    api-krs; with none, P first, the larger register. Where the odpis on file
    is P's and the source says S, the body has left P since: S is asked,
    whether or not the bulletin names it.
    """
    plan = Plan(asks=[])
    for candidate in candidates:
        held = stored.get(candidate.krs)
        moved = held is not None and held.register == "P" and candidate.hint == "S"
        refresh = False
        if held is not None:
            if held.day >= today:
                plan.fetched_today += 1
                continue
            if is_current(held, changes.get(candidate.krs)) and not moved:
                plan.held += 1
                continue
            refresh = True
        if len(plan.asks) >= limit:
            plan.deferred += 1
            continue
        first = (
            (held.register if held and not moved else "")
            or candidate.hint
            or hints.get(candidate.krs, "")
            or "P"
        )
        plan.asks.append(
            Ask(
                krs=candidate.krs,
                registers=order(first),
                reason=candidate.reason,
                refresh=refresh,
                paid_calls=candidate.paid_calls,
            )
        )
    return plan


def report(plan: Plan, candidates: typing.Sized, source: str) -> str:
    reasons = Counter(ask.reason for ask in plan.asks)
    paid = sum(ask.paid_calls for ask in plan.asks)
    refreshes = sum(1 for ask in plan.asks if ask.refresh)
    return (
        f"{len(candidates):,} companies from {source}: {plan.held:,} on file and "
        f"unchanged, {plan.fetched_today:,} fetched today, {plan.deferred:,} left "
        f"for the next run.\n"
        f"Asking about {len(plan.asks):,} ({refreshes:,} of them again), by "
        f"reason {dict(reasons)}.\n"
        f"The paid job would make {paid:,} rejestr.io connection calls for them "
        f"({paid * PLN_PER_CALL:.2f} PLN)."
    )
