"""What goes to /api/ingest/declarations, and when: no site, no Postgres."""

from __future__ import annotations

import base64
import copy
from dataclasses import replace
from typing import Any

import pytest
import requests

import jobs.bip_declarations as job
from jobs.bip_declarations.upload import (
    INGEST,
    MAX_EXTRACTS_PER_REQUEST,
    SWEEP,
    Extract,
    ListTooOld,
    Site,
    SiteError,
    SiteUnavailable,
    batches,
    plan,
    sweep,
    upload,
)
from scrapers.stores import (
    DeclarationCropRow,
    DeclarationCutRow,
    DeclarationFile,
    DeclarationLink,
    PersonRow,
)
from stores.bip_declarations import MemoryBipDeclarationStore

SHA_ONE = "a" * 64  # Jan Testowy's own declaration
SHA_COUNCIL = "c" * 64  # a council's file: Anna's, a stranger's, Ewa's blank one
SHA_NOTHING = "f" * 64  # Jan's other file, where no label was found
PNG = b"\x89PNG\r\n\x1a\n made up"


def person(
    key: str, first: str, last: str, year: int, age: int, kids: list[str]
) -> PersonRow:
    return PersonRow(
        key=key,
        unit="021704",
        priority=0 if kids else 2,
        election_year=year,
        first_name=first,
        last_name=last,
        person={
            "koryta_ids": kids,
            "teryt": "021704",
            "unit_level": "gmina",
            "unit_name": "Testowo (gmina wiejska)",
            "office": "Rada gminy",
            "pkw_age": age,
        },
        status="found",
        reason="named",
        docs=1,
    )


# Jan was born on 1965-03-12: 60 on 2025-03-17, 53 on 2018-10-21.
JAN_2024 = person("1" * 16, "Jan", "Testowy", 2024, 60, ["jan-page"])
JAN_2018 = person("2" * 16, "Jan", "Testowy", 2018, 53, ["jan-page"])
ANNA = person("3" * 16, "Anna", "Przykladowa", 2024, 50, ["anna-page"])
EWA = person("4" * 16, "Ewa", "Probna", 2024, 45, ["ewa-page"])
NOT_ON_SITE = person("5" * 16, "Adam", "Nieobecny", 2024, 40, [])


def link(key: str, sha: str, named: bool, first_name: bool = True) -> DeclarationLink:
    return DeclarationLink(
        key,
        sha,
        f"https://bip.testowo.example/{sha[:4]}.pdf",
        "https://bip.testowo.example/oswiadczenia",
        "Oświadczenie majątkowe",
        "",
        named,
        first_name,
    )


def crop(sha: str, page: int, sort: str, born: str, name: str) -> DeclarationCropRow:
    return DeclarationCropRow(
        sha,
        page,
        sort=sort,
        birth_date=born,
        score=1.0 if born else 0.4,
        name=name,
        declaration_year=2023,
        date_png=b"" if sort == "blank" else PNG,
        name_png=PNG,
    )


@pytest.fixture
def store() -> MemoryBipDeclarationStore:
    people = [JAN_2024, JAN_2018, ANNA, EWA, NOT_ON_SITE]
    links = [
        link(JAN_2024.key, SHA_ONE, True),
        link(JAN_2018.key, SHA_ONE, True),
        # A council's file the crawler kept for Ewa too, as one of the unit's
        # unnamed files: Jan's own file is not Ewa's.
        link(EWA.key, SHA_ONE, False),
        link(ANNA.key, SHA_COUNCIL, False),
        link(EWA.key, SHA_COUNCIL, False),
        link(NOT_ON_SITE.key, SHA_COUNCIL, False),
        link(JAN_2024.key, SHA_NOTHING, True),
    ]
    files = [
        DeclarationFile(sha, "bip.testowo.example", "", "b.tar.gz", "x.pdf")
        for sha in (SHA_ONE, SHA_COUNCIL, SHA_NOTHING)
    ]
    store = MemoryBipDeclarationStore(
        people, files, links, roots={"021704": ["https://bip.testowo.example/"]}
    )
    store.record_cut(
        DeclarationCutRow(SHA_ONE, 1, "cut"),
        [crop(SHA_ONE, 0, "text_layer", "1965-03-12", "Jan Testowy")],
    )
    store.record_cut(
        DeclarationCutRow(SHA_COUNCIL, 1, "cut"),
        [
            crop(SHA_COUNCIL, 0, "handwritten", "", "Anna Przykladowa"),
            crop(SHA_COUNCIL, 1, "ocr", "1970-01-01", "Ktos Obcy"),
            crop(SHA_COUNCIL, 2, "blank", "", "Ewa Probna"),
        ],
    )
    store.record_cut(DeclarationCutRow(SHA_NOTHING, 1, "no_label"), [])
    return store


def by_id(extracts: list[Extract]) -> dict[str, dict[str, Any]]:
    return {e.id: e.record for e in extracts}


def test_only_candidacies_with_a_page_on_the_site_go(store):
    candidacies, _ = plan(store)

    records = {record["key"]: record for record, _ in candidacies}
    assert set(records) == {JAN_2024.key, JAN_2018.key, ANNA.key, EWA.key}
    assert records[JAN_2024.key] == {
        "key": JAN_2024.key,
        "kids": ["jan-page"],
        "teryt": "021704",
        "level": "gmina",
        "office": "Rada gminy",
        "year": 2024,
        "status": "found",
        "reason": "named",
        "files": 1,
        "unitName": "Testowo (gmina wiejska)",
        "bipUrls": ["https://bip.testowo.example/"],
    }


def test_a_typed_date_in_every_pkw_window_settles_without_readers(store):
    _, extracts = plan(store)

    one = by_id(extracts)[f"{SHA_ONE}-p0"]
    # Jan's two candidacies, not Ewa's: Jan's own file is no council's.
    assert one["candidacies"] == [JAN_2024.key, JAN_2018.key]
    assert one["linkNamed"] is True
    assert one["outcome"] == "read"
    assert one["machine"] == {
        "birthDate": "1965-03-12",
        "confidence": "high",
        "method": "text_layer",
        "inPkwWindow": "yes",
        "name": "Jan Testowy",
        "nameMatches": True,
    }
    assert one["declarationYear"] == 2023
    assert one["pageUrl"] == "https://bip.testowo.example/oswiadczenia"


def test_a_typed_date_outside_a_window_goes_to_readers(store):
    store.people[1] = replace(JAN_2018, person={**JAN_2018.person, "pkw_age": 40})

    _, extracts = plan(store)

    one = by_id(extracts)[f"{SHA_ONE}-p0"]
    assert one["outcome"] == "crop"
    assert one["machine"]["confidence"] == "medium"
    assert one["machine"]["inPkwWindow"] == "no"


def test_a_councils_page_goes_to_the_candidacy_whose_name_is_on_it(store):
    _, extracts = plan(store)
    records = by_id(extracts)

    anna = records[f"{SHA_COUNCIL}-p0"]
    assert anna["candidacies"] == [ANNA.key]
    assert anna["linkNamed"] is False
    assert anna["machine"]["nameMatches"] is True
    assert anna["outcome"] == "crop"
    # A stranger's page goes to nobody; Ewa's blank one says so.
    assert f"{SHA_COUNCIL}-p1" not in records
    ewa = records[f"{SHA_COUNCIL}-p2"]
    assert (ewa["candidacies"], ewa["outcome"], ewa["reason"]) == (
        [EWA.key],
        "failed",
        "blank_field",
    )


def test_a_file_that_gave_no_crop_is_a_failed_extract(store):
    _, extracts = plan(store)

    nothing = by_id(extracts)[f"{SHA_NOTHING}-p0"]
    assert (nothing["candidacies"], nothing["outcome"], nothing["reason"]) == (
        [JAN_2024.key],
        "failed",
        "no_label",
    )


SHA_SURNAME = "b" * 64  # a file a link named Anna in by her surname alone


def with_surname_only_file(
    store: MemoryBipDeclarationStore, cut: str, crops: list[DeclarationCropRow]
) -> MemoryBipDeclarationStore:
    store.link_rows.append(link(ANNA.key, SHA_SURNAME, True, first_name=False))
    store.files[SHA_SURNAME] = DeclarationFile(
        SHA_SURNAME, "bip.testowo.example", "", "b.tar.gz", "przykladowa.pdf"
    )
    store.record_cut(DeclarationCutRow(SHA_SURNAME, 1, cut), crops)
    return store


def test_a_surname_only_link_s_page_goes_only_when_the_name_on_it_is_theirs(store):
    with_surname_only_file(
        store,
        "cut",
        [
            crop(SHA_SURNAME, 0, "ocr", "1974-05-05", "Anna Maria Przykladowa"),
            # A relative's declaration, filed under the same surname.
            crop(SHA_SURNAME, 1, "ocr", "1950-02-02", "Beata Przykladowa-Nowak"),
            crop(SHA_SURNAME, 2, "handwritten", "", ""),
        ],
    )

    records = by_id(plan(store)[1])

    anna = records[f"{SHA_SURNAME}-p0"]
    assert anna["candidacies"] == [ANNA.key]
    assert anna["machine"]["nameMatches"] is True
    assert anna["outcome"] == "crop"
    assert f"{SHA_SURNAME}-p1" not in records
    assert f"{SHA_SURNAME}-p2" not in records


def test_a_surname_only_link_s_page_goes_on_its_date_when_the_name_is_unread(store):
    # Anna is 50 in PKW's 2024 files: born from 1974-03-18 to 1975-03-17.
    with_surname_only_file(
        store,
        "cut",
        [
            crop(SHA_SURNAME, 0, "ocr", "1974-05-05", "ANNAPRZYKLADOWA"),
            crop(SHA_SURNAME, 1, "ocr", "1974-05-05", ""),
            crop(SHA_SURNAME, 2, "ocr", "1950-02-02", ""),  # too old
            crop(SHA_SURNAME, 3, "ocr", "1974", ""),  # a year alone
            # Her husband's, born the same year: his name was read.
            crop(SHA_SURNAME, 4, "ocr", "1974-06-06", "Jan Przykladowy"),
        ],
    )

    records = by_id(plan(store)[1])

    sent = {i for i in records if i.startswith(SHA_SURNAME)}
    assert sent == {f"{SHA_SURNAME}-p0", f"{SHA_SURNAME}-p1"}
    anna = records[f"{SHA_SURNAME}-p0"]
    assert (anna["candidacies"], anna["linkNamed"]) == ([ANNA.key], True)
    assert anna["machine"]["nameMatches"] is False
    assert anna["machine"]["inPkwWindow"] == "yes"


def test_a_second_name_is_not_the_candidate_s_first(store):
    # Jan is on the list, so "Jan Anna ..." reads as somebody else's name.
    with_surname_only_file(
        store,
        "cut",
        [
            crop(SHA_SURNAME, 0, "ocr", "1950-02-02", "Jan Anna Przykladowa"),
            crop(SHA_SURNAME, 1, "handwritten", "", "Wplynelo Anna Przykladowa"),
        ],
    )

    records = by_id(plan(store)[1])

    assert f"{SHA_SURNAME}-p0" not in records
    assert records[f"{SHA_SURNAME}-p1"]["machine"]["nameMatches"] is True


def test_the_candidate_s_own_middle_name_may_be_read_first(store):
    store.people[2] = replace(ANNA, person={**ANNA.person, "middle_name": "Ewa"})
    page = "Ewa Przykladowa z domu Probna, Anna"
    with_surname_only_file(
        store, "cut", [crop(SHA_SURNAME, 0, "handwritten", "", page)]
    )

    assert f"{SHA_SURNAME}-p0" in by_id(plan(store)[1])


def test_a_first_name_with_a_misread_l_is_still_another_s(store):
    store.people[0] = replace(store.people[0], first_name="Paweł")
    with_surname_only_file(
        store,
        "cut",
        [
            crop(SHA_SURNAME, 0, "ocr", "1950-02-02", "Pawet Anna Przykladowa"),
            crop(SHA_SURNAME, 1, "ocr", "1974-06-06", "Pawet Przykladowy"),
        ],
    )

    assert not [i for i in by_id(plan(store)[1]) if i.startswith(SHA_SURNAME)]


def test_may_on_a_stamp_is_nobody_s_name(store):
    store.people[0] = replace(store.people[0], first_name="Maja")
    page = "Wplynelo 6 maja 2024 Anna Przykladowa"
    with_surname_only_file(
        store, "cut", [crop(SHA_SURNAME, 0, "handwritten", "", page)]
    )

    assert f"{SHA_SURNAME}-p0" in by_id(plan(store)[1])


def test_a_council_s_page_does_not_go_on_its_date(store):
    # One of twenty councillors is as old as Anna often enough.
    store.record_cut(
        DeclarationCutRow(SHA_COUNCIL, 1, "cut"),
        [crop(SHA_COUNCIL, 0, "ocr", "1974-05-05", "")],
    )

    assert not [e for e in plan(store)[1] if e.record["sha256"] == SHA_COUNCIL]


def test_a_surname_only_link_s_file_that_gave_no_crop_is_no_failed_extract(store):
    with_surname_only_file(store, "no_label", [])

    assert not [e for e in plan(store)[1] if e.record["sha256"] == SHA_SURNAME]


def test_a_file_named_by_first_name_goes_whatever_the_name_read(store):
    store.record_cut(
        DeclarationCutRow(SHA_ONE, 1, "cut"),
        [crop(SHA_ONE, 0, "ocr", "1965-03-12", "Jam Tsetowy")],
    )

    jan = by_id(plan(store)[1])[f"{SHA_ONE}-p0"]

    assert jan["candidacies"] == [JAN_2024.key, JAN_2018.key]
    assert jan["linkNamed"] is True
    assert jan["machine"]["nameMatches"] is False


SHA_DOUBLE = "d" * 64  # Maria's declaration
# One person: PKW spelled her surname one way in 2018 and another in 2024.
MARIA_2018 = person("6" * 16, "Maria", "KOWALSKA - NOWAK", 2018, 47, ["maria-page"])
MARIA_2024 = person("7" * 16, "Maria", "KOWALSKA-NOWAK", 2024, 53, ["maria-page"])


def with_marias_file(
    store: MemoryBipDeclarationStore, links: list[DeclarationLink]
) -> MemoryBipDeclarationStore:
    store.people += [MARIA_2018, MARIA_2024]
    store.link_rows += links
    store.files[SHA_DOUBLE] = DeclarationFile(
        SHA_DOUBLE, "bip.testowo.example", "", "b.tar.gz", "kowalska-nowak.pdf"
    )
    store.record_cut(
        DeclarationCutRow(SHA_DOUBLE, 1, "cut"),
        [crop(SHA_DOUBLE, 0, "handwritten", "", "Maria Kowalska-Nowak")],
    )
    return store


def test_a_surname_spelled_two_ways_is_one_persons_file(store):
    with_marias_file(
        store,
        [
            link(MARIA_2018.key, SHA_DOUBLE, True),
            link(MARIA_2024.key, SHA_DOUBLE, True),
        ],
    )

    maria = by_id(plan(store)[1])[f"{SHA_DOUBLE}-p0"]

    assert maria["candidacies"] == [MARIA_2018.key, MARIA_2024.key]
    assert maria["linkNamed"] is True
    assert maria["outcome"] == "crop"


def test_a_councils_page_goes_to_one_person_whose_surname_is_spelled_two_ways(store):
    with_marias_file(
        store,
        [
            link(MARIA_2018.key, SHA_DOUBLE, False),
            link(MARIA_2024.key, SHA_DOUBLE, False),
            link(ANNA.key, SHA_DOUBLE, False),
        ],
    )

    maria = by_id(plan(store)[1])[f"{SHA_DOUBLE}-p0"]

    assert maria["candidacies"] == [MARIA_2018.key, MARIA_2024.key]
    assert maria["linkNamed"] is False
    assert maria["machine"]["nameMatches"] is True


class FakeSite:
    """Takes every request, skipping what `skip` names, and keeps them all."""

    def __init__(self, skip: dict[str, str] | None = None):
        self.posts: list[tuple[str, dict[str, Any]]] = []
        self.skip = skip or {}

    def post(self, path: str, body: dict[str, Any]) -> dict[str, Any]:
        self.posts.append((path, copy.deepcopy(body)))
        if path == SWEEP:
            return {"compared": 0}
        return {
            "status": "ok",
            "candidacies": {
                "skipped": [
                    {"key": c["key"], "reason": self.skip[c["key"]]}
                    for c in body.get("candidacies", [])
                    if c["key"] in self.skip
                ]
            },
            "extracts": {
                "skipped": [
                    {
                        "id": f"{e['sha256']}-p{e['page']}",
                        "reason": self.skip[e["sha256"]],
                    }
                    for e in body.get("extracts", [])
                    if e["sha256"] in self.skip
                ]
            },
        }


def test_upload_sends_candidacies_then_extracts_then_sweeps(store):
    site = FakeSite()

    result = upload(store, site, tag="t", run_id="r", log=lambda _: None)

    paths = [path for path, _ in site.posts]
    assert paths == [INGEST, INGEST, SWEEP]
    first, second = site.posts[0][1], site.posts[1][1]
    assert len(first["candidacies"]) == 4 and "extracts" not in first
    assert {e["outcome"] for e in second["extracts"]} == {"read", "crop", "failed"}
    picture = next(e for e in second["extracts"] if e["outcome"] == "crop")["images"]
    assert base64.b64decode(picture["date"]) == PNG
    assert result.candidacies == {"stored": 4}
    assert result.extracts == {"stored": 4}


def test_a_second_upload_sends_only_what_changed(store):
    upload(store, FakeSite(), tag="t", run_id="r1", log=lambda _: None)
    unchanged = FakeSite()
    upload(store, unchanged, tag="t", run_id="r2", log=lambda _: None)
    assert unchanged.posts == []

    store.people[2] = replace(ANNA, status="not_found", reason="not_listed")
    changed = FakeSite()
    upload(store, changed, tag="t", run_id="r3", log=lambda _: None)
    assert [c["key"] for c in changed.posts[0][1]["candidacies"]] == [ANNA.key]
    assert [e["sha256"] for e in changed.posts[1][1]["extracts"]] == [SHA_COUNCIL]
    assert [path for path, _ in changed.posts] == [INGEST, INGEST, SWEEP]


def test_a_page_tied_to_a_candidacy_since_takes_its_crops_along(store):
    upload(store, FakeSite(), tag="t", run_id="r1", log=lambda _: None)
    pages = {"koryta_ids": ["jan-page", "the-other-jan-s-page"]}
    store.people[0] = replace(JAN_2024, person={**JAN_2024.person, **pages})

    candidacies, extracts = plan(store)

    assert [r["kids"] for r, _ in candidacies] == [["jan-page", "the-other-jan-s-page"]]
    # Every crop of his, as sent before; nobody else's.
    assert {e.id for e in extracts} == {f"{SHA_ONE}-p0", f"{SHA_NOTHING}-p0"}
    sent = store.sent("extract")
    assert all(e.digest == sent[e.id].digest for e in extracts)

    # They go before what is new, and once.
    store.record_cut(
        DeclarationCutRow(SHA_COUNCIL, 1, "cut"),
        [crop(SHA_COUNCIL, 4, "handwritten", "", "Ewa Probna")],
    )
    _, extracts = plan(store)
    assert [e.id for e in extracts][-1] == f"{SHA_COUNCIL}-p4"
    upload(store, FakeSite(), tag="t", run_id="r2", log=lambda _: None)
    assert plan(store) == ([], [])


def with_another_page_for_jan(store):
    upload(store, FakeSite(), tag="t", run_id="r1", log=lambda _: None)
    pages = {"koryta_ids": ["jan-page", "the-other-jan-s-page"]}
    store.people[0] = replace(JAN_2024, person={**JAN_2024.person, **pages})


def test_a_run_stopped_before_the_crops_leaves_them_for_the_next(store):
    with_another_page_for_jan(store)

    upload(store, FakeSite(), tag="t", run_id="r2", max_requests=1, log=lambda _: None)

    candidacies, extracts = plan(store)
    assert candidacies == []
    assert {e.id for e in extracts} == {f"{SHA_ONE}-p0", f"{SHA_NOTHING}-p0"}


def test_a_sample_leaves_a_candidacy_sent_before_to_a_whole_run(store):
    with_another_page_for_jan(store)
    store.record_cut(
        DeclarationCutRow(SHA_NOTHING, 1, "cut"),
        [crop(SHA_NOTHING, 1, "handwritten", "", "Jan Testowy")],
    )

    upload(store, FakeSite(), tag="t", run_id="r2", sample=1, log=lambda _: None)

    candidacies, extracts = plan(store)
    assert [r["key"] for r, _ in candidacies] == [JAN_2024.key]
    assert f"{SHA_ONE}-p0" in {e.id for e in extracts}


def test_a_skip_the_site_may_not_repeat_is_tried_again(store):
    upload(
        store,
        FakeSite(
            skip={SHA_COUNCIL: "unknown_candidacy", SHA_NOTHING: "no_site_person"}
        ),
        tag="t",
        run_id="r1",
        log=lambda _: None,
    )
    again = FakeSite()
    upload(store, again, tag="t", run_id="r2", log=lambda _: None)

    sent = {f"{e['sha256']}-p{e['page']}" for e in again.posts[0][1]["extracts"]}
    assert sent == {f"{SHA_COUNCIL}-p0", f"{SHA_COUNCIL}-p2"}
    assert store.sent("extract")[f"{SHA_NOTHING}-p0"].reason == "no_site_person"


def test_priority_keeps_its_candidacies_and_the_extracts_serving_them(store):
    store.people[2] = replace(ANNA, priority=1)  # a draft with a birth date

    candidacies, extracts = plan(store, priorities={1})

    assert [r["key"] for r, _ in candidacies] == [ANNA.key]
    assert [e.id for e in extracts] == [f"{SHA_COUNCIL}-p0"]


def test_priority_leaves_a_councils_file_a_councils(store):
    # The council's file names Anna and Ewa. With only Anna's candidacies kept
    # it still holds two people's declarations, so the stranger's page and
    # Ewa's go nowhere rather than to Anna.
    store.people[2] = replace(ANNA, priority=1)
    store.link_rows = [
        replace(link, named=True)
        if link.sha256 == SHA_COUNCIL and link.key in (ANNA.key, EWA.key)
        else link
        for link in store.link_rows
    ]

    _, extracts = plan(store, priorities={1})

    assert [e.id for e in extracts] == [f"{SHA_COUNCIL}-p0"]
    assert extracts[0].record["candidacies"] == [ANNA.key]


def with_public_post(row: PersonRow, value: bool | None) -> PersonRow:
    return replace(row, person={**row.person, "public_post": value})


def test_public_post_keeps_the_people_the_site_would_publish(store):
    # Anna held a paid post at a public company; Jan and Ewa never did.
    store.people = [with_public_post(p, p.key == ANNA.key) for p in store.people]

    candidacies, extracts = plan(store, public_post=True)

    assert [r["key"] for r, _ in candidacies] == [ANNA.key]
    assert [e.id for e in extracts] == [f"{SHA_COUNCIL}-p0"]
    assert extracts[0].record["candidacies"] == [ANNA.key]


def test_public_post_refuses_a_list_that_does_not_say(store):
    with pytest.raises(ListTooOld):
        plan(store, public_post=True)
    # and nothing changes without the flag
    candidacies, _ = plan(store)
    assert {r["key"] for r, _ in candidacies} == {
        JAN_2024.key,
        JAN_2018.key,
        ANNA.key,
        EWA.key,
    }


def test_a_sample_is_that_many_crops_and_the_candidacies_they_serve(store):
    candidacies, extracts = plan(store, sample=1)

    # By id, Jan's own file comes first; a failed extract is no crop.
    assert [e.id for e in extracts] == [f"{SHA_ONE}-p0"]
    assert [r["key"] for r, _ in candidacies] == [JAN_2024.key, JAN_2018.key]


def test_the_next_sample_takes_the_crops_not_sent_yet(store):
    upload(store, FakeSite(), tag="t", run_id="r1", sample=1, log=lambda _: None)

    candidacies, extracts = plan(store, sample=5)

    assert [e.id for e in extracts] == [f"{SHA_COUNCIL}-p0"]
    assert [r["key"] for r, _ in candidacies] == [ANNA.key]


def test_batches_keep_to_the_sites_limits():
    small = [Extract(str(i), {}, "", image_bytes=1000) for i in range(30)]
    assert [len(b) for b in batches(small)] == [MAX_EXTRACTS_PER_REQUEST, 5]
    big = [Extract(str(i), {}, "", image_bytes=3_000_000) for i in range(4)]
    assert [len(b) for b in batches(big)] == [2, 2]


class Tokens:
    who = "test"
    interactive = False

    def __init__(self):
        self.refreshed = 0

    def token(self) -> str:
        return f"token-{self.refreshed}"

    def refresh(self) -> str:
        self.refreshed += 1
        return self.token()


class Response:
    def __init__(self, status: int, body: Any = None):
        self.status_code = status
        self.ok = status < 400
        self._body = body
        self.text = str(body)

    def json(self) -> Any:
        return self._body


class Session:
    def __init__(self, *answers: Response | Exception):
        self.answers = list(answers)
        self.calls: list[dict[str, Any]] = []

    def post(self, url: str, **kwargs: Any) -> Response:
        self.calls.append({"url": url, **kwargs})
        answer = self.answers.pop(0)
        if isinstance(answer, Exception):
            raise answer
        return answer


def test_site_signs_in_again_once_on_a_401():
    tokens = Tokens()
    session = Session(Response(401), Response(200, {"status": "ok"}))
    site = Site("https://autopush.example/", tokens, session, sleep=lambda _: None)

    assert site.post(INGEST, {}) == {"status": "ok"}
    assert session.calls[0]["url"] == "https://autopush.example/api/ingest/declarations"
    assert [c["headers"]["Authorization"] for c in session.calls] == [
        "Bearer token-0",
        "Bearer token-1",
    ]


def test_site_waits_out_an_outage_and_gives_up_after_a_while():
    waits: list[float] = []
    site = Site(
        "https://autopush.example",
        Tokens(),
        Session(
            Response(503), requests.ConnectionError("down"), Response(200, {"ok": 1})
        ),
        sleep=waits.append,
    )
    assert site.post(INGEST, {}) == {"ok": 1}
    assert waits == [5, 15]

    down = Site(
        "https://a", Tokens(), Session(*[Response(502)] * 4), sleep=lambda _: None
    )
    with pytest.raises(SiteUnavailable):
        down.post(INGEST, {})


def test_site_stops_on_a_request_it_refuses():
    site = Site("https://a", Tokens(), Session(Response(400, "kids: too small")))
    with pytest.raises(SiteError, match="400 kids: too small"):
        site.post(INGEST, {})


def swept(
    published: tuple[str, ...] = (),
    held: tuple[tuple[str, str], ...] = (),
    *,
    cap: bool = False,
    skipped: str | None = None,
) -> dict[str, Any]:
    """An answer of /api/declarations/sweep (`SweepResult` on the site)."""
    return {
        "checked": 50,
        "changed": 1,
        "reverted": {"restored": [], "held": []},
        "drain": {
            "day": "2026-11-23",
            "limit": 200,
            "skipped": skipped,
            "published": list(published),
            "held": [{"personId": p, "reason": r} for p, r in held],
            "confirmed": [],
            "failed": [],
            "capReached": cap,
            "waiting": None,
        },
    }


class SweepSite:
    """Answers each sweep with the next of `answers`, and keeps the requests."""

    endpoint = "https://autopush.example"

    def __init__(self, *answers: dict[str, Any]):
        self.answers = list(answers)
        self.posts: list[tuple[str, dict[str, Any]]] = []

    def post(self, path: str, body: dict[str, Any]) -> dict[str, Any]:
        self.posts.append((path, body))
        return self.answers.pop(0)


def test_sweep_goes_on_until_the_days_limit_is_used():
    site = SweepSite(
        swept(("a", "b"), (("c", "two_places"),)),
        swept(("d",), cap=True),
        swept(("never",)),
    )

    run = sweep(site, log=lambda _: None)

    assert site.posts == [(SWEEP, {}), (SWEEP, {})]
    assert run.published == ["a", "b", "d"]
    assert run.held == {"two_places": 1}
    assert (run.sweeps, run.checked, run.stopped) == (2, 100, "cap")


def test_sweep_stops_at_a_pass_that_takes_up_nobody():
    site = SweepSite(swept(("a",)), swept(), swept(("never",)))
    run = sweep(site, log=lambda _: None)
    assert (run.sweeps, run.published, run.stopped) == (2, ["a"], "empty")


def test_sweep_stops_where_the_site_skips_the_pass():
    run = sweep(SweepSite(swept(skipped="night")), log=lambda _: None)
    assert (run.sweeps, run.stopped) == (1, "night")


def test_sweep_stops_after_its_sweeps():
    run = sweep(SweepSite(*[swept(("a",))] * 4), max_sweeps=3, log=lambda _: None)
    assert (run.sweeps, len(run.published), run.stopped) == (3, 3, "max_sweeps")


def test_the_sweep_command_says_whether_pages_are_left(monkeypatch, capsys):
    monkeypatch.setattr(job, "token_source", lambda endpoint: Tokens())
    monkeypatch.setattr(
        job, "Site", lambda endpoint, tokens: SweepSite(swept(("a",)), swept(("b",)))
    )
    assert job.main(["sweep", "--max-sweeps", "2"]) == job.EXIT_TRY_LATER
    out = capsys.readouterr().out
    assert "https://autopush.example/osoba/a\nhttps://autopush.example/osoba/b\n" in out
    assert out.rstrip().endswith("stopped: max_sweeps")

    monkeypatch.setattr(
        job, "Site", lambda endpoint, tokens: SweepSite(swept(("c",), cap=True))
    )
    assert job.main(["sweep"]) == 0
