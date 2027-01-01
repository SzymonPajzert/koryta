"""The odpis job: who is asked, how politely, what is kept, and what it exits with.

Nothing here reaches the ministry or a bucket: the service is a table, the
bucket a list, the clock a counter.
"""

import gzip
import io
import json
import typing
from dataclasses import asdict
from types import SimpleNamespace

import pandas as pd
import pytest
import requests

import jobs.krs_odpis as job
from entities.company import KRS
from entities.person import RejestrIOKey
from jobs.krs_odpis import crawl, plan, search
from jobs.krs_odpis.log import RUN_LOG, RunLog
from scrapers.krs import odpis_files
from scrapers.krs.scrape import QueryType, RejestrIOQuery
from stores.file import FromPath

A, B, C, D = "0000000029", "0000000031", "0000000041", "0000000043"
TODAY = "2026-10-02"


# ------------------------------------------------------------------ the plan
def test_a_krs_file_reads_hints_and_skips_comments(tmp_path):
    path = tmp_path / "todo.tsv"
    path.write_text(f"# head\n{A}\tS\t5250001090\t3\n\n{B}\n{A}\tP\n{C}\tX\n")
    assert plan.read_krs_file(path) == [
        plan.Candidate(A, plan.REASON_FILE, hint="S"),
        plan.Candidate(B, plan.REASON_FILE),
        plan.Candidate(C, plan.REASON_FILE),
    ]


def test_a_krs_file_refuses_what_is_not_a_krs(tmp_path):
    path = tmp_path / "todo.tsv"
    path.write_text(f"{A}\n123\n")
    with pytest.raises(SystemExit, match="todo.tsv:2"):
        plan.read_krs_file(path)


def test_only_the_company_part_of_the_queue_is_taken():
    queries = [
        RejestrIOQuery(
            krs=KRS("29"),
            queries=[
                QueryType.API_KRS_ODPIS_AKTUALNY_P,
                QueryType.REJESTRIO_ORG_KRS_POWIAZANIA_AKTUALNE,
                QueryType.REJESTRIO_ORG_KRS_POWIAZANIA_HISTORYCZNE,
            ],
            reasons=["refresh", "owned"],
        ),
        RejestrIOQuery(
            person=RejestrIOKey("2145029"),
            queries=[QueryType.REJESTRIO_OSOBY_KRS_POWIAZANIA_AKTUALNE],
        ),
        RejestrIOQuery(krs=KRS("31"), queries=[QueryType.REJESTRIO_ORG]),
        RejestrIOQuery(krs=KRS("29"), queries=[QueryType.REJESTRIO_ORG]),
    ]
    assert plan.from_queries(queries) == [
        plan.Candidate(A, "refresh", paid_calls=2),
        plan.Candidate(B, "unrecorded", paid_calls=0),
    ]


def test_a_404_in_one_register_hints_the_other():
    settled = {
        A: {QueryType.API_KRS_ODPIS_AKTUALNY_S},
        B: {QueryType.API_KRS_ODPIS_AKTUALNY_P},
        C: {QueryType.API_KRS_ODPIS_AKTUALNY_P, QueryType.API_KRS_ODPIS_AKTUALNY_S},
    }
    assert plan.register_hints(settled) == {A: "P", B: "S"}


def stored(krs, day, register="P"):
    name = odpis_files.blob_name(krs, register, day)
    return odpis_files.StoredOdpis(krs=krs, register=register, day=day, blob=name)


def test_select_asks_the_new_and_the_changed_and_keeps_order():
    candidates = [plan.Candidate(k, "owned") for k in (A, B, C, D)]
    held = {
        B: stored(B, "2026-09-14", register="S"),  # moved on the day it was fetched
        C: stored(C, "2026-09-14"),  # unchanged since
        D: stored(D, TODAY),  # fetched today
    }
    changes = {B: "2026-09-14", C: "2026-09-13"}
    the_plan = plan.select(candidates, held, changes, {A: "S"}, TODAY, limit=10)
    assert [(a.krs, a.registers, a.refresh) for a in the_plan.asks] == [
        (A, ("S", "P"), False),
        (B, ("S", "P"), True),
    ]
    assert (the_plan.held, the_plan.fetched_today, the_plan.deferred) == (1, 1, 0)


def test_the_cap_defers_rather_than_drops_and_a_file_hint_wins():
    candidates = [plan.Candidate(A, "f", hint="S"), plan.Candidate(B, "f")]
    the_plan = plan.select(candidates, {}, {}, {A: "P"}, TODAY, limit=1)
    assert [(a.krs, a.registers) for a in the_plan.asks] == [(A, ("S", "P"))]
    assert the_plan.deferred == 1


def test_a_file_that_says_s_asks_it_for_a_body_held_from_p():
    candidates = [plan.Candidate(k, "f", hint="S") for k in (A, B, C)]
    held = {
        A: stored(A, "2026-09-14"),  # P's, and nothing has changed since
        B: stored(B, "2026-09-14", register="S"),
        C: stored(C, TODAY),  # P's, fetched today
    }

    the_plan = plan.select(candidates, held, {}, {}, TODAY, limit=10)

    assert [(a.krs, a.registers, a.refresh) for a in the_plan.asks] == [
        (A, ("S", "P"), True)
    ]
    assert (the_plan.held, the_plan.fetched_today) == (1, 1)


def test_the_graph_puts_its_public_companies_first():
    companies = pd.DataFrame(
        {"krs": ["31", A, C, "31"], "is_public": [False, True, None, False]}
    )
    assert [(c.krs, c.reason) for c in plan.from_graph(companies)] == [
        (A, plan.REASON_GRAPH),
        (B, plan.REASON_GRAPH),
        (C, plan.REASON_GRAPH),
    ]


E, F = "0000000047", "0000000053"


def test_the_gap_is_the_graphs_public_companies_with_no_odpis_on_file():
    companies = pd.DataFrame(
        {
            "krs": [A, B, C, D, E, F],
            "is_public": [True, True, True, True, False, False],
        }
    )
    stored = {A}  # on file: not in the gap, whatever the bulletin says
    # B last went unanswered; C is in neither register, and would say so
    # again every night; D, E and F were never asked.
    attempts = {A: "fetched", B: "gateway", C: "absent"}

    gap = plan.without_odpis(companies, stored, attempts)

    assert [(c.krs, c.reason) for c in gap] == [
        (D, plan.REASON_NO_ODPIS),
        (B, plan.REASON_NO_ODPIS),
    ]
    everybody = plan.without_odpis(companies, stored, attempts, private=True)
    assert [c.krs for c in everybody] == [D, B, E, F]


def test_the_gap_asks_for_the_live_companies_before_the_struck_off_ones():
    companies = pd.DataFrame(
        {
            "krs": [A, B, C, D, E, F],
            "is_public": [True, True, True, False, False, False],
            # The graph's order is the KRS number's, so the old companies of a
            # state group, struck off long since, come first in it.
            "struck_off": [True, True, False, True, False, False],
        }
    )
    attempts = {B: "gateway", C: "gateway"}

    gap = plan.without_odpis(companies, set(), attempts)

    # The never-asked before the unanswered within each, live or struck off.
    assert [c.krs for c in gap] == [C, A, B]
    everybody = plan.without_odpis(companies, set(), attempts, private=True)
    assert [c.krs for c in everybody] == [C, A, B, E, F, D]


def test_the_sites_private_companies_come_after_the_public_ones_in_their_order():
    companies = pd.DataFrame(
        {
            "krs": [A, B, C, D, E],
            "is_public": [True, False, False, False, True],
            "struck_off": [False, False, True, False, True],
        }
    )
    # The site's private companies, most likely public first: F is not in the
    # graph at all, C already has its odpis, A is public now and asked as such.
    site = [F, D, "41", A]
    attempts = {D: "gateway"}

    gap = plan.without_odpis(companies, {C}, attempts, site=site)

    # Never-asked before unanswered, as within the graph's groups.
    assert [(c.krs, c.reason) for c in gap] == [
        (A, plan.REASON_NO_ODPIS),
        (E, plan.REASON_NO_ODPIS),
        (F, plan.REASON_NO_ODPIS),
        (D, plan.REASON_NO_ODPIS),
    ]
    everybody = plan.without_odpis(companies, {C}, attempts, private=True, site=site)
    assert [c.krs for c in everybody] == [A, E, F, D, B]


def test_a_graph_written_before_struck_off_existed_reads_all_live():
    companies = pd.DataFrame({"krs": [A, B], "is_public": [True, True]})
    as_text = companies.assign(struck_off=["False", "True"])

    assert [c.krs for c in plan.without_odpis(companies, set(), {})] == [A, B]
    assert [c.krs for c in plan.without_odpis(as_text, set(), {})] == [A, B]


def test_the_gap_reads_a_public_flag_however_it_came_back():
    companies = pd.DataFrame({"krs": [29, "31"], "is_public": ["True", "False"]})

    assert [c.krs for c in plan.without_odpis(companies, set(), {})] == [A]


def test_a_company_in_two_lists_is_asked_about_once_for_the_first_reason():
    first = [plan.Candidate(A, plan.REASON_GRAPH)]
    then = [plan.Candidate(A, plan.REASON_NO_ODPIS), plan.Candidate(B, "x")]

    assert plan.joined(first, then) == [
        plan.Candidate(A, plan.REASON_GRAPH),
        plan.Candidate(B, "x"),
    ]


def test_the_cap_covers_the_gap_too():
    """The bulletin's companies first; the gap takes what is left of --max."""
    changed = [plan.Candidate(k, plan.REASON_GRAPH) for k in (A, B)]
    gap = [plan.Candidate(k, plan.REASON_NO_ODPIS) for k in (C, D, E)]
    held = {A: stored(A, "2026-09-14")}  # on file, unchanged since

    the_plan = plan.select(
        plan.joined(changed, gap), held, {A: "2026-09-13"}, {}, TODAY, limit=3
    )

    assert [(a.krs, a.reason) for a in the_plan.asks] == [
        (B, plan.REASON_GRAPH),
        (C, plan.REASON_NO_ODPIS),
        (D, plan.REASON_NO_ODPIS),
    ]
    assert (the_plan.held, the_plan.deferred) == (1, 1)


def test_the_queue_adds_what_the_paid_job_owes_the_public_companies_first():
    companies = pd.DataFrame(
        {"krs": [A, B, C, D, E], "is_public": [False, True, True, False, "True"]}
    )
    queued = [
        plan.Candidate(A, "person_feed", paid_calls=2),
        plan.Candidate(B, "owned", paid_calls=2),
        # The odpis aktualny alone, which krs_free fetches: nothing to buy.
        plan.Candidate(C, "public_owner", paid_calls=0),
        # The service last said it is in neither register.
        plan.Candidate(D, "person_feed", paid_calls=2),
        plan.Candidate(E, "refresh", paid_calls=2),
    ]

    owed = plan.owed_by_the_queue(queued, companies, {D: "absent", A: "gateway"})

    assert [(c.krs, c.reason) for c in owed] == [
        (B, "owned"),
        (E, "refresh"),
        (A, "person_feed"),
    ]


def test_the_queue_is_read_as_the_last_krs_job_stored_it(monkeypatch):
    # Read from disk, the queue's sets come back as lists and its query types
    # as {"name": ..., "value": ...}: the 2026-10-15 hand run of the night
    # stopped here, at its first look at a stored queue.
    queue = [
        RejestrIOQuery(
            krs=KRS("29", sources={"bulletin"}),
            queries=[
                QueryType.REJESTRIO_ORG_KRS_POWIAZANIA_AKTUALNE,
                QueryType.REJESTRIO_ORG_KRS_POWIAZANIA_HISTORYCZNE,
            ],
            reasons=["owned"],
        ),
        RejestrIOQuery(
            person=RejestrIOKey("2145029"),
            queries=[QueryType.REJESTRIO_OSOBY_KRS_POWIAZANIA_AKTUALNE],
        ),
    ]
    written = pd.DataFrame.from_records([asdict(q) for q in queue]).to_json(
        orient="records", lines=True
    )
    monkeypatch.setattr(
        job.ScrapeRejestrIO,
        "read_or_process",
        lambda self, ctx: pd.read_json(io.StringIO(written), lines=True),
    )
    companies = pd.DataFrame({"krs": [A], "is_public": [True]})

    owed = job.owed_candidates(typing.cast(typing.Any, None), companies, {})

    assert [(c.krs, c.reason, c.paid_calls) for c in owed] == [(A, "owned", 2)]


def test_changed_since_keeps_what_the_bulletin_names_on_or_after_the_day():
    candidates = [plan.Candidate(k, "graph") for k in (A, B, C)]
    changes = {A: "2026-09-25", B: "2026-09-24"}
    kept = plan.changed_since(candidates, changes, "2026-09-25")
    assert [c.krs for c in kept] == [A]


def test_a_company_left_without_an_answer_is_asked_again_the_oldest_try_first():
    attempts = {
        A: ("network", "2026-12-01T02:36:00+01:00"),
        B: ("fetched", "2026-10-02T15:22:28+02:00"),
        C: ("gateway", "2026-10-10T04:48:00+02:00"),
        D: ("absent", "2026-10-02T15:22:28+02:00"),
        E: ("failed", "2026-10-13T04:43:00+02:00"),
    }
    # A's and C's odpisy are from before the entry the try was for; E has none
    # at all, and is not in the graph.
    held = {A: stored(A, "2026-09-14"), C: stored(C, "2026-09-14")}
    changes = {A: "2026-11-30", C: "2026-10-09"}
    graph = pd.DataFrame({"krs": [A, B, C, D]})

    late = plan.overdue(graph, attempts, held, changes, limit=2)

    assert late == [
        plan.Candidate(C, plan.REASON_OVERDUE),
        plan.Candidate(E, plan.REASON_OVERDUE),
    ]
    the_plan = plan.select(late, held, changes, {}, "2026-12-23", limit=10)
    assert [(a.krs, a.refresh) for a in the_plan.asks] == [(C, True), (E, False)]


def test_a_company_a_run_cut_short_never_got_to_is_asked_about_too():
    """Nothing is on record for it: its last try is from before the entry."""
    attempts = {
        A: ("network", "2026-11-28T02:50:00+01:00"),
        B: ("fetched", "2026-10-07T04:43:00+02:00"),
        D: ("absent", "2026-11-28T02:49:00+01:00"),
    }
    held = {
        A: stored(A, "2026-10-07"),
        B: stored(B, "2026-10-07"),
        C: stored(C, "2026-12-01"),  # fetched since its entry
        D: stored(D, "2026-10-07"),
        E: stored(E, "2026-10-07"),  # another crawl's: not in the graph
    }
    changes = dict.fromkeys((A, B, C, D, E), "2026-11-27")
    graph = pd.DataFrame({"krs": [A, B, C, D, F]})

    late = plan.overdue(graph, attempts, held, changes, limit=10)

    # F has none on file, which is for `without_odpis`.
    assert [c.krs for c in late] == [B, A]


def test_a_company_whose_odpis_came_some_other_way_takes_no_place():
    attempts = {
        A: ("network", "2026-10-10T04:48:00+02:00"),
        B: ("network", "2026-10-13T04:43:00+02:00"),
    }
    held = {A: stored(A, "2026-11-20")}
    changes = {A: "2026-10-09", B: "2026-10-12"}
    graph = pd.DataFrame({"krs": [A, B]})

    late = plan.overdue(graph, attempts, held, changes, limit=1)

    assert [c.krs for c in late] == [B]


def test_the_report_says_what_the_paid_job_would_have_bought():
    the_plan = plan.Plan(asks=[plan.Ask(A, ("P", "S"), "refresh", paid_calls=2)])
    text = plan.report(the_plan, [1, 2], "ScrapeRejestrIO")
    assert "2 rejestr.io connection calls" in text and "0.10 PLN" in text


# ----------------------------------------------------------------- the crawl
class Service:
    """Answers in turn: bytes, None (in neither register) or an exception."""

    def __init__(self, answers):
        self.answers = list(answers)
        self.asked = []

    def __call__(self, ask):
        self.asked.append(ask.krs)
        answer = self.answers.pop(0)
        if isinstance(answer, Exception):
            raise answer
        return None if answer is None else ("P", answer)


class Clock:
    """Each fetch takes `step` seconds; nothing else takes time."""

    def __init__(self, steps):
        self.steps = list(steps)
        self.now = 0.0
        self.calls = 0

    def __call__(self):
        self.calls += 1
        if self.calls % 2 == 0:  # the second reading of a fetch
            self.now += self.steps.pop(0) if self.steps else 1.0
        return self.now


def asks(n):
    return [plan.Ask(f"{i:010d}", ("P", "S"), "owned") for i in range(1, n + 1)]


def run(answers, n, steps=(), **kwargs):
    record = []
    result = crawl.crawl(
        asks(n),
        Service(answers),
        record.append,
        0.5,
        sleep=lambda s: None,
        clock=Clock(steps),
        say=lambda m: None,
        **kwargs,
    )
    return result, record


GATEWAY = search.OdpisUnavailable("HTTP 504", status=504)


def test_every_attempt_is_recorded_and_classified():
    result, record = run(
        [b"%PDF", None, GATEWAY, requests.ConnectionError("DNS"), ValueError("bug")]
        + [b"%PDF", b"%PDF"],
        5,
    )
    first = [o.status for o in record[:5]]
    assert first == ["fetched", "absent", "gateway", "network", "failed"]
    # the gateway and the network get a second try; the rest stand
    assert [(o.krs, o.attempt, o.status) for o in record[5:]] == [
        ("0000000003", 2, "fetched"),
        ("0000000004", 2, "fetched"),
    ]
    assert result.unanswered == ["0000000005"]
    assert result.code == crawl.EXIT_UPSTREAM_REFUSING


def test_a_clean_run_exits_zero():
    result, _ = run([b"%PDF"] * 3 + [None], 4)
    assert (result.stopped, result.code) == ("", 0)


def test_twenty_dead_attempts_in_a_row_stop_the_run_once_its_rests_are_spent():
    result, record = run([requests.Timeout("t")] * 30, 30)
    assert len(record) == crawl.MAX_CONSECUTIVE_FAILURES + crawl.STALL_RESTS
    assert result.stopped == f"{len(record)} {crawl.REFUSING}"
    assert result.code == 75


def test_a_slowing_service_stops_the_run_without_a_second_pass():
    steps = [0.5] * 50 + [3.0] * 50
    result, record = run([b"%PDF"] * 120, 120, steps=steps)
    assert "ceiling" in result.stopped
    assert len(record) < 120 and all(o.attempt == 1 for o in record)


def test_asked_to_stop_stops_before_the_next_company():
    calls = iter([False, False, True])
    result, record = run([b"%PDF"] * 5, 5, should_stop=lambda: next(calls))
    assert len(record) == 2 and result.stopped == "asked to stop"


class Time:
    """Simulated seconds: a fetch takes none, a sleep takes what it asks."""

    def __init__(self):
        self.now = 0.0
        self.slept = 0.0

    def clock(self) -> float:
        return self.now

    def sleep(self, seconds: float) -> None:
        self.now += seconds
        self.slept += seconds


def paced(answers, n, time: Time, **kwargs):
    said: list[str] = []
    result = crawl.crawl(
        asks(n),
        Service(answers),
        lambda outcome: None,
        0.0,
        sleep=time.sleep,
        clock=time.clock,
        say=said.append,
        **kwargs,
    )
    return result, said


def test_a_burst_of_no_answers_is_waited_out_and_the_crawl_carries_on():
    """The 504s of 2026-10-02 came in bursts; running on through one is what
    stopped the evening run at 310 of 1,000."""
    time = Time()
    burst = [b"%PDF", GATEWAY, GATEWAY, GATEWAY] + [b"%PDF"] * 6
    result, said = paced(burst + [b"%PDF"] * 3, 10, time)

    assert [line for line in said if line.startswith("Pausing")] == [
        "Pausing 60 s: 3 of the last 4 got no answer"
    ]
    assert time.slept == crawl.COOL_DOWN
    assert (result.stopped, result.code) == ("", 0), "the second pass got the three"


def test_asked_to_stop_in_a_pause_stops_at_once():
    time = Time()
    stop = iter([False] * 5 + [True] * 100)
    result, _ = paced(
        [b"%PDF"] + [GATEWAY] * 3 + [b"%PDF"] * 6,
        10,
        time,
        should_stop=lambda: next(stop),
    )

    assert result.stopped == "asked to stop"
    assert time.slept < crawl.COOL_DOWN


def test_a_run_pauses_a_few_times_at_most():
    time = Time()
    storms = ([GATEWAY] * 3 + [b"%PDF"] * 2) * 10
    result, said = paced(storms + [b"%PDF"] * 30, 50, time)

    assert sum(line.startswith("Pausing") for line in said) == crawl.COOL_DOWNS


TIMEOUT = requests.Timeout("Read timed out. (read timeout=10.0)")


def night(pattern: str) -> list:
    """A night's answers: n for a timeout, f for a document."""
    return [TIMEOUT if c == "n" else b"%PDF" for c in pattern]


def test_a_service_answering_again_is_not_stopped_by_the_window():
    """The first 50 attempts of 2026-10-12 04:42, which stopped that run at
    the 50th - a document served, the 21st in a row."""
    first_50 = "nfffnfnnfnnfnfnnfnnffffnnfnfnfffffffffffffffffffff"
    answers = night(first_50) + [b"%PDF"] * (10 + first_50.count("n"))
    result, said = paced(answers, 60, Time())

    assert not [line for line in said if line.startswith(("Stopping", "Resting"))]
    assert (result.stopped, result.code) == ("", 0), "the second pass got the 15"


def test_a_stalled_service_is_rested_on_and_the_run_carries_on():
    """2026-10-10 and -13: nothing answered for the first minutes of the run."""
    time = Time()
    stall = night("n" * crawl.MAX_CONSECUTIVE_FAILURES)
    answers = stall + night("f" * 10) + night("f" * len(stall))
    result, said = paced(answers, 30, time)

    assert [line for line in said if line.startswith("Resting")] == [
        f"Resting 5 min at 20 of 30 (1 of {crawl.STALL_RESTS}): 20 {crawl.REFUSING}"
    ]
    assert time.slept >= crawl.STALL_REST
    assert (result.stopped, result.code) == ("", 0), "the second pass got the 20"


def test_a_run_rests_on_a_stall_a_few_times_at_most():
    time = Time()
    result, said = paced(night("n" * 40), 40, time)

    rests = [line for line in said if line.startswith("Resting")]
    assert len(rests) == crawl.STALL_RESTS
    # one more attempt after each rest, then the end
    assert said[-1] == f"Stopping at 23 of 40: 23 {crawl.REFUSING}"
    assert job.run_state(result) == "failed"


def test_asked_to_stop_in_a_stall_rest_stops_at_once():
    """The night's step limit ends a run with SIGTERM, rests included."""
    time = Time()
    result, _ = paced(night("n" * 40), 40, time, should_stop=lambda: time.now > 1000)

    assert result.stopped == "asked to stop"
    assert 1000 < time.now < 1002


def test_the_stop_rule():
    window = [0.8] * crawl.WINDOW
    assert crawl.stop_reason(window, 0.8, [0] * 50) == ""
    assert "ceiling" in crawl.stop_reason([2.6] * 50, 0.8, [0] * 50)
    assert crawl.stop_reason(window, 0.8, [1] * 10 + [0] * 40) == ""
    assert "got no answer" in crawl.stop_reason(window, 0.8, [1] * 11 + [0] * 39)
    assert crawl.stop_reason([2.6] * 49, 0.8, [1] * 11) == ""


# ------------------------------------------------------------ the run record
def test_the_record_is_written_once_per_part_and_survives_a_failed_write():
    written, refuse = {}, [True]

    def put(name, data):
        if refuse.pop(0) if refuse else False:
            raise RuntimeError("503")
        written[name] = data
        return name

    log = RunLog(put, "run1", flush_every=2, now=lambda: pd.Timestamp("2026-10-02"))
    outcome = crawl.Outcome(A, "fetched", "owned", False, 1, 0.8, "P", 1000)
    log.add(outcome)
    with pytest.raises(RuntimeError):
        log.add(outcome)  # the first flush fails and keeps both pending
    log.add(outcome)
    log.flush()
    name = f"{RUN_LOG.prefix}date=2026-10-02/run1-00000.jsonl.gz"
    assert list(written) == [name]
    lines = gzip.decompress(written[name]).decode().splitlines()
    assert len(lines) == 3 and json.loads(lines[0])["krs"] == A
    assert log.attempts_written == 3


# ------------------------------------------------------------------- the job
def test_one_crawler_at_a_time(tmp_path):
    lock = tmp_path / "locks" / "service.lock"
    with job.one_crawler(lock):
        with pytest.raises(job.CrawlerRunning), job.one_crawler(lock):
            pass
    with job.one_crawler(lock):
        pass


class FakeClient:
    def __init__(self):
        self.objects = {}

    def create_object(self, bucket, blob_name, data, content_type):
        self.objects[(bucket, blob_name)] = (data, content_type)
        return f"gs://{bucket}/{blob_name}"


def test_a_run_files_each_pdf_and_records_each_attempt(monkeypatch):
    answers = {(A, "S"): b"%PDF-A", (B, "P"): None, (B, "S"): None}
    monkeypatch.setattr(
        search,
        "fetch_odpis_pdf",
        lambda krs, register="P", full=True, session=None, timeout=60.0: answers.get(
            (krs, register)
        ),
    )
    monkeypatch.setattr(job, "warsaw_day", lambda: TODAY)
    client = FakeClient()
    the_plan = plan.Plan(
        asks=[plan.Ask(A, ("S", "P"), "file"), plan.Ask(B, ("P", "S"), "file")]
    )
    code = job.run(the_plan, interval=0, flush_every=100, client=client, session=None)
    assert code == 0
    pdfs = {k: v for k, v in client.objects.items() if k[0] == "koryta-pl-crawled"}
    assert pdfs == {
        ("koryta-pl-crawled", odpis_files.blob_name(A, "S", TODAY)): (
            b"%PDF-A",
            "application/pdf",
        )
    }
    records = [k for k in client.objects if k[0] == "koryta-pl-sharedcache"]
    assert len(records) == 1 and records[0][1].startswith(RUN_LOG.prefix)


# ------------------------------------------------- what /admin/procesy is told


class RecordingRun:
    """Stands in for `stores.job_runs.JobRun`, keeping what the run told it."""

    def __init__(self):
        self.calls: list[tuple[str, dict]] = []

    def start(self, **kwargs):
        self.calls.append(("start", kwargs))
        return self

    def progress(self, done=None, **kwargs):
        self.calls.append(("progress", {"done": done, **kwargs}))

    def finish(self, state, **kwargs):
        self.calls.append(("finish", {"state": state, **kwargs}))

    def ending(self) -> dict:
        [end] = [args for call, args in self.calls if call == "finish"]
        return end


def run_reported(monkeypatch, answers, asks_, client=None, status=None):
    monkeypatch.setattr(
        search,
        "fetch_odpis_pdf",
        lambda krs, register="P", full=True, session=None, timeout=60.0: answers(
            krs, register
        ),
    )
    monkeypatch.setattr(job, "warsaw_day", lambda: TODAY)
    # A burst of no answers rests a real minute, and a stall real minutes; the
    # rests have tests of their own.
    monkeypatch.setattr(crawl, "COOL_DOWN", 0.0)
    monkeypatch.setattr(crawl, "STALL_REST", 0.0)
    status = status or RecordingRun()
    code = job.run(
        plan.Plan(asks=asks_),
        interval=0,
        flush_every=100,
        client=client or FakeClient(),
        session=None,
        status=status,
    )
    return code, status


class NoRunRecord(FakeClient):
    """Files the PDFs, and refuses every part of the run record."""

    def create_object(self, bucket, blob_name, data, content_type):
        if bucket == job.RUN_BUCKET:
            raise OSError(f"503 writing gs://{bucket}/{blob_name}")
        return super().create_object(bucket, blob_name, data, content_type)


def test_a_record_that_cannot_be_written_after_the_crawl_fails_the_run(monkeypatch):
    status = RecordingRun()

    with pytest.raises(OSError, match="503"):
        run_reported(
            monkeypatch,
            lambda krs, register: b"%PDF",
            [plan.Ask(A, ("P",), "file")],
            client=NoRunRecord(),
            status=status,
        )

    end = status.ending()
    assert (end["state"], end["stop_reason"]) == ("failed", "raised OSError")
    assert "503" in end["errors"][0]
    assert end["done"] == 1


def test_a_run_reports_each_company_and_how_it_ended(monkeypatch):
    code, status = run_reported(
        monkeypatch,
        lambda krs, register: b"%PDF" if krs == A else None,
        [plan.Ask(A, ("P",), "file"), plan.Ask(B, ("P",), "file")],
    )
    assert code == 0
    assert status.calls[0] == ("start", {})
    assert [args["done"] for call, args in status.calls if call == "progress"] == [1, 2]
    end = status.ending()
    assert end["state"] == "succeeded" and end["exit_code"] == 0
    assert end["counters"] == {
        "fetched": 1,
        "absent": 1,
        "gateway": 0,
        "network": 0,
        "failed": 0,
    }
    assert end["done"] == 2 and end["stop_reason"] is None


def test_companies_the_gateway_ate_leave_the_run_partial(monkeypatch):
    def answers(krs, register):
        raise search.OdpisUnavailable("HTTP 504", status=504)

    code, status = run_reported(monkeypatch, answers, [plan.Ask(A, ("P",), "file")])
    end = status.ending()
    assert code == crawl.EXIT_UPSTREAM_REFUSING
    assert end["state"] == "partial"
    assert end["errors"] and end["errors"][0].startswith(f"{A}: ")


def test_a_service_that_stops_answering_fails_the_run(monkeypatch):
    def answers(krs, register):
        raise requests.Timeout("t")

    many = [plan.Ask(f"{i:010d}", ("P",), "file") for i in range(1, 30)]
    code, status = run_reported(monkeypatch, answers, many)
    end = status.ending()
    assert code == crawl.EXIT_UPSTREAM_REFUSING
    assert end["state"] == "failed"
    assert end["stop_reason"].endswith(crawl.REFUSING)


class MaintenancePage:
    status_code = 200
    content = b"\n\n<html><head><title>Przerwa techniczna</title></head></html>"


class DownForMaintenance:
    """The ministry down for maintenance: its page, with HTTP 200, for every POST."""

    def __init__(self):
        self.posted = 0

    def post(self, url, **kwargs):
        self.posted += 1
        return MaintenancePage()


def test_a_maintenance_page_is_filed_as_nothing_and_fails_the_run(monkeypatch):
    """The 2026-11-21 night filed 500 of them as odpisy and called it a success."""
    monkeypatch.setattr(job, "warsaw_day", lambda: TODAY)
    monkeypatch.setattr(crawl, "COOL_DOWN", 0.0)
    monkeypatch.setattr(crawl, "STALL_REST", 0.0)
    client, status, session = FakeClient(), RecordingRun(), DownForMaintenance()
    many = [plan.Ask(f"{i:010d}", ("P", "S"), "no_odpis") for i in range(1, 30)]

    code = job.run(
        plan.Plan(asks=many),
        interval=0,
        flush_every=100,
        client=client,
        session=session,
        status=status,
    )

    assert code == crawl.EXIT_UPSTREAM_REFUSING
    assert not [k for k in client.objects if k[0] == "koryta-pl-crawled"]
    # No rest: a stall is waited out, a maintenance page is not.
    assert session.posted == crawl.MAX_CONSECUTIVE_FAILURES
    end = status.ending()
    assert end["state"] == "failed"
    assert end["counters"]["failed"] == crawl.MAX_CONSECUTIVE_FAILURES
    assert end["counters"]["fetched"] == 0
    assert "maintenance page" in end["errors"][0]


def test_a_slowed_service_is_how_a_run_ends_not_a_failure():
    stopped = crawl.Result(stopped="trailing-50 mean 3.00s over the 2.50s ceiling")
    assert job.run_state(stopped) == "partial"
    assert job.run_state(crawl.Result()) == "succeeded"


def test_an_interrupted_run_is_partial(monkeypatch):
    def answers(krs, register):
        raise KeyboardInterrupt

    code, status = run_reported(monkeypatch, answers, [plan.Ask(A, ("P",), "file")])
    assert code == job.EXIT_INTERRUPTED
    assert status.ending()["state"] == "partial"


@pytest.fixture
def offline(monkeypatch):
    """`main` with the pipelines and the service swapped out; returns its policies."""
    policies = []

    def setup_context(policy):
        policies.append(policy)
        return object(), None

    monkeypatch.setattr(job, "setup_context", setup_context)
    monkeypatch.setattr(
        job, "bulletin_changes", lambda ctx, sources: {A: TODAY, C: "2026-09-01"}
    )
    monkeypatch.setattr(
        job,
        "make_plan",
        lambda ctx, candidates, changes, today, limit, sources: plan.select(
            candidates, {}, changes, {}, today, limit
        ),
    )
    monkeypatch.setattr(job, "run", lambda *a, **k: pytest.fail("asked the service"))
    return policies


def test_a_dry_run_plans_and_asks_nothing(tmp_path, offline, capsys):
    path = tmp_path / "todo.tsv"
    path.write_text(f"{A}\n")
    assert job.main(["--krs-file", str(path), "--dry-run", "--max", "5"]) == 0
    assert "Asking about 1" in capsys.readouterr().out
    # A file needs only the bulletin rebuilt, not the paid queue's pipelines.
    assert offline[0].refresh_pipelines == {"KRSUpdates"}


def test_the_queue_is_planned_without_the_people_merge(offline, monkeypatch, capsys):
    """The queue's people are the paid job's; its merge was most of a 10 GB peak."""
    monkeypatch.setattr(
        job,
        "queue_candidates",
        lambda ctx, sources: [plan.Candidate(krs=A, reason="owned")],
    )

    assert job.main(["--dry-run"]) == 0

    [policy] = offline
    assert policy.should_refresh("ScrapeRejestrIO")
    assert not policy.should_refresh("PeopleMerged")


def test_the_queue_is_planned_from_what_its_tree_already_read(monkeypatch):
    """Read again from disk, the bulletin alone was 143 MB and 26 s."""

    class Held:
        def __init__(self, df):
            self.df, self.reads = df, 0

        def read_or_process(self, ctx):
            self.reads += 1
            return self.df

    updates = Held(pd.DataFrame({"krs": [A], "date": ["2026-10-01"]}))
    scraped = Held(pd.DataFrame(columns=["krs", "method", "date", "not_found"]))

    class Queue:
        def __init__(self):
            self.updates, self.already_scraped = updates, scraped

        def read_or_process_list(self, ctx):
            return []

    monkeypatch.setattr(job, "ScrapeRejestrIO", Queue)
    monkeypatch.setattr(job.odpis_files, "stored_odpisy", lambda ctx: {})
    sources = job.Sources()

    job.queue_candidates(None, sources)

    assert job.bulletin_changes(None, sources) == {A: "2026-10-01"}
    job.make_plan(None, [], {}, TODAY, 5, sources)
    assert (updates.reads, scraped.reads) == (1, 1)


def test_the_weekly_refresh_asks_about_the_graph_the_bulletin_names(
    offline, monkeypatch, capsys
):
    monkeypatch.setattr(
        job, "graph_companies", lambda ctx: pd.DataFrame({"krs": [A, B, C]})
    )
    argv = ["--graph", "--changed-since", "2026-09-25", "--dry-run"]
    assert job.main(argv) == 0
    out = capsys.readouterr().out
    assert "1 companies from CompaniesKRS the bulletin names since 2026-09-25" in out
    assert "Asking about 1" in out
    # Without --missing the run record is not read.
    assert "KrsOdpisAttempts" not in offline[0].refresh_pipelines


def test_the_nights_run_asks_about_those_an_earlier_run_owes_an_answer(
    offline, monkeypatch, capsys
):
    monkeypatch.setattr(
        job, "graph_companies", lambda ctx: pd.DataFrame({"krs": [A, B]})
    )
    monkeypatch.setattr(job.odpis_files, "stored_odpisy", lambda ctx: {})

    class Attempts:
        def read_or_process(self, ctx):
            tries = [
                (A, "network", "2026-09-28T04:43:00+02:00"),
                (D, "network", "2026-09-29T04:43:00+02:00"),
                (E, "network", "2026-09-30T04:43:00+02:00"),
            ]
            return pd.DataFrame(tries, columns=["krs", "status", "at"])

    monkeypatch.setattr(job, "KrsOdpisAttempts", Attempts)
    argv = ["--graph", "--changed-since", TODAY, "--overdue", "2", "--dry-run"]

    assert job.main(argv) == 0

    # The bulletin names A today as well, and it is asked about once.
    out = capsys.readouterr().out
    assert "then 1 more an earlier run owes an answer" in out
    assert "by reason {'graph': 1, 'overdue': 1}" in out
    # The run record is folded afresh: the last night's attempts are in it.
    assert "KrsOdpisAttempts" in offline[0].refresh_pipelines


def test_the_nights_run_asks_the_public_companies_with_no_odpis_after(
    offline, monkeypatch, capsys
):
    monkeypatch.setattr(
        job,
        "graph_companies",
        lambda ctx: pd.DataFrame(
            {"krs": [A, B, C, D], "is_public": [True, True, False, True]}
        ),
    )
    # A is named by the bulletin today; B and D have nothing on file, and
    # the service last said D is in neither register.
    monkeypatch.setattr(job.odpis_files, "stored_odpisy", lambda ctx: {C: None})
    monkeypatch.setattr(job, "last_attempts", lambda ctx: {D: "absent"})
    asked: list = []
    monkeypatch.setattr(
        job,
        "make_plan",
        lambda ctx, candidates, changes, today, limit, sources: (
            asked.extend(candidates)
            or plan.select(candidates, {}, changes, {}, today, limit)
        ),
    )
    argv = ["--graph", "--changed-since", TODAY, "--missing", "public", "--dry-run"]

    assert job.main(argv) == 0

    assert [(c.krs, c.reason) for c in asked] == [
        (A, plan.REASON_GRAPH),
        (B, plan.REASON_NO_ODPIS),
    ]
    # The run record is folded afresh: tonight's attempts are in it.
    assert "KrsOdpisAttempts" in offline[0].refresh_pipelines
    assert "then 1 more (public) with no odpis on file" in capsys.readouterr().out


def test_the_nights_run_asks_the_paid_queues_companies_before_the_gap(
    offline, monkeypatch, capsys
):
    monkeypatch.setattr(
        job,
        "graph_companies",
        lambda ctx: pd.DataFrame(
            {"krs": [A, B, C, D, E], "is_public": [True, True, False, True, False]}
        ),
    )

    class Queue:
        def read_or_process_list(self, ctx):
            connections = [
                QueryType.REJESTRIO_ORG_KRS_POWIAZANIA_AKTUALNE,
                QueryType.REJESTRIO_ORG_KRS_POWIAZANIA_HISTORYCZNE,
            ]
            return [
                RejestrIOQuery(krs=KRS(k), queries=connections, reasons=[why])
                for k, why in ((E, "person_feed"), (D, "owned"), (A, "refresh"))
            ]

    monkeypatch.setattr(job, "ScrapeRejestrIO", Queue)
    # A is named by the bulletin today and B and D have nothing on file: D is
    # both owed by the queue and in the gap, and is asked about once, as owed.
    monkeypatch.setattr(job.odpis_files, "stored_odpisy", lambda ctx: {C: None})
    monkeypatch.setattr(job, "last_attempts", lambda ctx: {})
    asked: list = []
    monkeypatch.setattr(
        job,
        "make_plan",
        lambda ctx, candidates, changes, today, limit, sources: (
            asked.extend(candidates)
            or plan.select(candidates, {}, changes, {}, today, limit)
        ),
    )
    argv = ["--graph", "--changed-since", TODAY, "--queue"]

    assert job.main([*argv, "--missing", "public", "--dry-run"]) == 0

    assert [(c.krs, c.reason) for c in asked] == [
        (A, plan.REASON_GRAPH),
        (D, "owned"),
        (E, "person_feed"),
        (B, plan.REASON_NO_ODPIS),
    ]
    [policy] = offline
    # Read as krs_free left it, not rebuilt for the bulletin this run refreshes.
    assert "ScrapeRejestrIO" in policy.exclude_refresh
    assert not policy.should_refresh("PeopleMerged")
    assert policy.should_refresh("KrsOdpisAttempts")
    out = capsys.readouterr().out
    assert "then 2 more the paid job owes rejestr.io for" in out
    assert "then 1 more (public) with no odpis on file" in out


def test_the_sites_private_companies_are_read_off_last_nights_likely_public_list(
    offline, monkeypatch, capsys
):
    monkeypatch.setattr(
        job,
        "graph_companies",
        lambda ctx: pd.DataFrame({"krs": [A, B, C], "is_public": [True, False, False]}),
    )
    monkeypatch.setattr(job.odpis_files, "stored_odpisy", lambda ctx: {})
    monkeypatch.setattr(job, "last_attempts", lambda ctx: {})
    reads: list = []

    class Leads:
        def read(self, ctx):
            reads.append(ctx)
            return pd.DataFrame({"krs": ["43", C]})

        def read_or_process(self, ctx):
            raise AssertionError("the likely-public list is never rebuilt here")

    monkeypatch.setattr(job, "CompaniesLikelyPublic", Leads)
    asked: list = []
    monkeypatch.setattr(
        job,
        "make_plan",
        lambda ctx, candidates, changes, today, limit, sources: (
            asked.extend(candidates)
            or plan.select(candidates, {}, changes, {}, today, limit)
        ),
    )
    argv = ["--graph", "--changed-since", "2099-01-01", "--dry-run"]

    assert job.main([*argv, "--missing", "site"]) == 0

    # The public one, then the site's in the list's order; B is on no list.
    assert [c.krs for c in asked] == [A, D, C]
    assert len(reads) == 1
    assert "then 3 more (site) with no odpis on file" in capsys.readouterr().out

    asked.clear()
    assert job.main([*argv, "--missing", "public"]) == 0
    assert [c.krs for c in asked] == [A]
    assert len(reads) == 1


def test_with_no_likely_public_list_on_file_the_site_adds_nothing(monkeypatch, capsys):
    class Missing:
        def read(self, ctx):
            raise FileNotFoundError("versioned/companies_likely_public")

    monkeypatch.setattr(job, "CompaniesLikelyPublic", Missing)

    assert job.site_order(object()) == []
    assert "No CompaniesLikelyPublic to read" in capsys.readouterr().out


def test_half_a_likely_public_list_costs_the_sites_companies_not_the_step(
    tmp_path, capsys
):
    """A night stopped while it wrote the list leaves half of it, which the
    next nights read until the list is a week old and built again."""
    half = tmp_path / "companies_likely_public.jsonl"
    half.write_text(f'{{"krs":"{A}","node":"a"}}\n{{"krs":"0000')
    ctx = SimpleNamespace(io=SimpleNamespace(read_data=lambda ref: FromPath(half)))

    assert job.site_order(ctx) == []
    assert "No CompaniesLikelyPublic to read" in capsys.readouterr().out


def test_the_queue_is_added_to_a_graph_run_only(capsys):
    with pytest.raises(SystemExit):
        job.main(["--queue", "--dry-run"])
    assert "add --graph" in capsys.readouterr().err


@pytest.mark.parametrize("flag", [["--missing", "public"], ["--overdue", "2"]])
def test_the_gap_and_the_overdue_are_the_graphs_only(flag, capsys):
    with pytest.raises(SystemExit):
        job.main([*flag, "--dry-run"])
    assert "add --graph" in capsys.readouterr().err


def test_a_day_that_is_not_a_day_is_refused(capsys):
    with pytest.raises(SystemExit):
        job.parser().parse_args(["--graph", "--changed-since", "last week"])
    assert "YYYY-MM-DD" in capsys.readouterr().err


def test_a_file_and_the_graph_are_one_or_the_other(capsys):
    with pytest.raises(SystemExit):
        job.parser().parse_args(["--graph", "--krs-file", "todo.tsv"])
