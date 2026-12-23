"""People only an odpis names: keyed by their PESEL here, found by their name
and birth date on the site.

`SiteSnapshot.resolve` is `lookupPersonDoc` transcribed, `lookupByNameAndBirthDate`
included, and the cases mirror `frontend/tests/server/api/ingest/person.test.ts`.
The fingerprints are made up; none reaches a payload.
"""

from dataclasses import asdict, fields, replace
from types import SimpleNamespace

import pandas as pd

from analysis.payloads.person import (
    PeoplePayloads,
    another_pesels_page,
    matching_one_page,
    missing_from_koryta,
    report_shared_pesel,
)
from analysis.payloads.site import (
    BY_NAME,
    BY_NAME_AND_DATE,
    BY_PAGE_ID,
    BY_REGISTER,
    HELD_BORN,
    HELD_ENTRY,
    HELD_SEVERAL,
    HELD_UNDATED,
    NOT_ON_SITE,
    SiteSnapshot,
)
from entities.composite import Person
from scrapers.stores import Pipeline

BORN = "1971-03-14"
F, G = "f" * 32, "a" * 32
REGISTER = "https://rejestr.io/osoby/"


def page(node_id: str, name: str, **fields) -> dict:
    return {"id": node_id, "type": "person", "name": name, **fields}


def snapshot(*pages: dict) -> SiteSnapshot:
    return SiteSnapshot(pd.DataFrame.from_records(list(pages)), pd.DataFrame())


def person(
    name: str = "Anna Maria Nowak", born: str | None = BORN, register=None
) -> Person:
    return Person(
        name=name,
        companies=[],
        elections=[],
        sources=[],
        rejestrIo=register,
        birthDate=born,
    )


def resolve(site: SiteSnapshot, one: Person) -> tuple[str | None, str]:
    found = site.resolve(asdict(one))
    return (found.page or {}).get("id"), found.how


# ------------------------------------------------------------ the lookup
def test_lands_on_the_page_of_that_name_and_birth_date():
    site = snapshot(page("anna", "Anna Maria Nowak", birthDate=BORN))

    assert resolve(site, person()) == ("anna", BY_NAME_AND_DATE)


def test_finds_the_page_past_its_polish_letters_and_a_middle_name_it_lacks():
    site = snapshot(
        page("anna", "Anna Nowak", birthDate=BORN),
        page("ania", "Ánna Nówak", birthDate="1971-03-15"),
    )

    assert resolve(site, person("Anna Maria Nowák")) == ("anna", BY_NAME_AND_DATE)


def test_lands_on_a_linked_page_of_that_name_and_birth_date():
    site = snapshot(
        page(
            "linked",
            "Anna Maria Nowak",
            birthDate=BORN,
            rejestrIo="https://rejestr.io/osoby/5",
        )
    )

    assert resolve(site, person()) == ("linked", BY_NAME_AND_DATE)


def test_a_namesake_born_on_another_day_is_somebody_else():
    site = snapshot(page("other", "Anna Maria Nowak", birthDate="1980-01-01"))

    assert resolve(site, person()) == (None, NOT_ON_SITE)


def test_a_namesake_with_another_middle_name_is_somebody_else():
    site = snapshot(page("other", "Anna Ewa Nowak", birthDate=BORN))

    assert resolve(site, person()) == (None, NOT_ON_SITE)


def test_a_page_of_the_name_with_no_birth_date_holds_the_person_back():
    site = snapshot(page("undated", "Anna Nowak"))

    assert resolve(site, person()) == (None, HELD_UNDATED)


def test_a_linked_page_of_the_name_with_no_birth_date_holds_the_person_back():
    """177 of the 191 held on 2026-10-09: the entry's person is born on a day
    the page does not store, so it could be them as much as a namesake."""
    site = snapshot(
        page("linked", "Anna Nowak", rejestrIo="https://rejestr.io/osoby/5")
    )

    assert resolve(site, person()) == (None, HELD_UNDATED)


def test_an_entry_still_adopts_an_unlinked_page_of_its_name_with_no_date():
    site = snapshot(page("stary", "Anna Maria Nowak"))

    assert resolve(site, person(register="https://rejestr.io/osoby/7")) == (
        "stary",
        BY_NAME,
    )


def test_an_entry_never_lands_on_a_page_of_its_name_born_on_another_day():
    site = snapshot(page("other", "Anna Maria Nowak", birthDate="1980-01-01"))

    assert resolve(site, person(register="https://rejestr.io/osoby/7")) == (
        None,
        NOT_ON_SITE,
    )


def test_two_pages_of_the_name_and_date_hold_the_person_back():
    site = snapshot(
        page("one", "Anna Maria Nowak", birthDate=BORN),
        page("two", "Anna Nowak", birthDate=BORN),
    )

    assert resolve(site, person()) == (None, HELD_SEVERAL)


def test_a_merged_page_and_its_survivor_are_one_page():
    site = snapshot(
        page("tombstone", "Anna Maria Nowak", birthDate=BORN, merged_into="survivor"),
        page("survivor", "Anna Nowak", birthDate=BORN),
    )

    assert resolve(site, person()) == ("survivor", BY_NAME_AND_DATE)


def test_a_link_or_a_page_id_reaching_a_merged_page_lands_on_its_survivor():
    """A tombstone keeps the link it was found by; the ingest follows the merge
    (`lookupNodeDoc`, `resolveMergedNode`), and so does the plan: 77 payloads
    of 2026-10-10 were counted on a merged page."""
    site = snapshot(
        page("tombstone", "Anna Nowak", rejestrIo=f"{REGISTER}5", merged_into="mid"),
        page("mid", "Anna Nowak", merged_into="survivor"),
        page("survivor", "Anna Maria Nowak", rejestrIo=f"{REGISTER}5"),
    )
    linked = person(born=None, register=f"{REGISTER}5")
    by_id = Person(**{**asdict(person(born=None)), "korytaId": "tombstone"})

    assert resolve(site, linked) == ("survivor", "rejestrIo")
    assert resolve(site, by_id) == ("survivor", "korytaId")


def test_a_merge_into_a_page_the_export_lacks_finds_nothing_and_goes_on():
    tombstone = page(
        "tombstone", "Anna Maria Nowak", rejestrIo=f"{REGISTER}5", merged_into="x"
    )
    linked = person(register=f"{REGISTER}5")

    # Past the link, which finds the tombstone, to the page of that name and
    # birth date.
    site = snapshot(tombstone, page("anna", "Anna Maria Nowak", birthDate=BORN))
    assert resolve(site, linked) == ("anna", BY_NAME_AND_DATE)
    # And past the name, which finds it too, to nobody.
    site = snapshot(tombstone)
    assert resolve(site, linked) == (None, NOT_ON_SITE)


def test_the_name_alone_lands_on_the_survivor_and_is_judged_by_it():
    site = snapshot(
        page("tombstone", "Anna Nowak", merged_into="survivor"),
        page("survivor", "Anna Maria Nowak", rejestrIo=f"{REGISTER}5"),
    )

    assert resolve(site, person(born=None)) == ("survivor", BY_NAME)
    # The survivor links another entry than the payload's, which the
    # tombstone, linking none, would have let through.
    assert resolve(site, person(born=None, register=f"{REGISTER}6")) == (
        None,
        NOT_ON_SITE,
    )


def test_a_page_its_link_reaches_through_a_merge_is_not_also_another_by_name():
    """Counted on the tombstone, the survivor looked reached by the
    name-and-date payload alone, which was sent to it."""
    site = snapshot(
        page("tombstone", "Anna Nowak", rejestrIo=f"{REGISTER}5", merged_into="anna"),
        page("anna", "Anna Maria Nowak", birthDate=BORN),
    )
    hers = person(born=None, register=f"{REGISTER}5")

    assert matching_one_page([hers, person()], site) == [hers]


def test_a_page_linking_another_entry_is_neither_a_match_nor_a_doubt():
    site = snapshot(
        page(
            "linked",
            "Anna Maria Nowak",
            birthDate=BORN,
            rejestrIo="https://rejestr.io/osoby/5",
        ),
        page("undated", "Anna Nowak", rejestrIo="https://rejestr.io/osoby/6/anna"),
    )

    assert resolve(site, person(register="https://rejestr.io/osoby/7")) == (
        None,
        NOT_ON_SITE,
    )


def test_an_entry_finds_its_page_whose_link_carries_the_name_after_the_number():
    """The register lookup asks for the bare link and misses a page storing it
    the way a browser writes it, so the name finds the page - compared as
    strings, the page's own entry was turned away and given a second one."""
    site = snapshot(page("stary", "Anna Maria Nowak", rejestrIo=f"{REGISTER}7/anna"))

    assert resolve(site, person(register=f"{REGISTER}7")) == ("stary", BY_NAME)
    assert resolve(site, person(born=None, register=f"{REGISTER}7")) == (
        "stary",
        BY_NAME,
    )


def test_another_entry_never_finds_a_page_whose_link_carries_the_name():
    site = snapshot(page("other", "Anna Maria Nowak", rejestrIo=f"{REGISTER}5/anna"))

    assert resolve(site, person(born=None, register=f"{REGISTER}7")) == (
        None,
        NOT_ON_SITE,
    )


def test_neither_a_date_nor_an_entry_matches_by_the_exact_name_as_before():
    site = snapshot(
        page(
            "linked",
            "Anna Maria Nowak",
            birthDate="1980-01-01",
            rejestrIo="https://rejestr.io/osoby/5",
        )
    )

    assert resolve(site, person(born=None)) == ("linked", BY_NAME)


# ------------------------------------------------------- a double surname
def test_an_entry_adopts_the_page_writing_its_hyphen_with_a_space():
    """The payload hyphenates a double surname where PKW or Wikipedia does;
    the page an earlier night made has the register's space."""
    site = snapshot(page("stary", "Anna Nowak Rudnik"))

    assert resolve(
        site, person("Anna Nowak-Rudnik", register="https://rejestr.io/osoby/7")
    ) == ("stary", BY_NAME)


def test_the_page_of_the_exact_hyphenated_name_comes_first():
    site = snapshot(
        page("spaced", "Anna Nowak Rudnik"), page("hyphenated", "Anna Nowak-Rudnik")
    )

    assert resolve(site, person("Anna Nowak-Rudnik", born=None)) == (
        "hyphenated",
        BY_NAME,
    )


def test_a_space_in_the_payload_does_not_find_a_hyphen_on_the_page():
    """Only the hyphen the pipeline writes in is read as a space - as before,
    "Anna Nowak Rudnik" is not the exact name of "Anna Nowak-Rudnik"."""
    site = snapshot(page("hyphenated", "Anna Nowak-Rudnik"))

    assert resolve(site, person("Anna Nowak Rudnik", born=None)) == (
        None,
        NOT_ON_SITE,
    )


def test_an_undated_page_writing_the_hyphen_with_a_space_holds_the_person_back():
    site = snapshot(page("undated", "Anna Nowak Rudnik"))

    assert resolve(site, person("Anna Nowak-Rudnik")) == (None, HELD_UNDATED)


# ------------------------------------------- the page the payload names
LATAWIECKI = page(
    "latawiecki",
    "Krzysztof Latawiecki",
    birthDate="1974-09-05",
    rejestrIo="",
    published=True,
)


def namesake(**fields) -> Person:
    """The 2026-10-10 payload of entry 9000501, named onto the MEP's page."""
    entry = person("Krzysztof Latawiecki", "1963-04-22", f"{REGISTER}9000501")
    return replace(entry, **{"korytaId": "latawiecki", **fields})


def test_a_page_the_payload_names_born_on_another_day_holds_it_back():
    """`refuseAnotherBirthDate`: a 409, and no other page looked for."""
    site = snapshot(
        LATAWIECKI, page("other", "Krzysztof Latawiecki", birthDate="1963-04-22")
    )

    assert resolve(site, namesake()) == (None, HELD_BORN)
    assert matching_one_page([namesake()], site) == []
    assert missing_from_koryta([namesake()], site) == []


def test_a_page_the_payload_names_is_held_to_the_year_it_stores_alone():
    assert resolve(snapshot({**LATAWIECKI, "birthDate": "1974"}), namesake()) == (
        None,
        HELD_BORN,
    )
    assert resolve(snapshot({**LATAWIECKI, "birthDate": "1963"}), namesake()) == (
        "latawiecki",
        BY_PAGE_ID,
    )


def test_a_page_the_payload_names_with_no_birth_date_is_still_the_page():
    for stored in ("", None):
        site = snapshot({**LATAWIECKI, "birthDate": stored})

        assert resolve(site, namesake()) == ("latawiecki", BY_PAGE_ID)
    assert resolve(snapshot(LATAWIECKI), namesake(birthDate=None)) == (
        "latawiecki",
        BY_PAGE_ID,
    )


def test_a_page_linking_the_payloads_own_entry_is_the_page_whatever_its_date():
    """One entry is one human; the page's date is a reviewer's to fix."""
    site = snapshot(
        {**LATAWIECKI, "rejestrIo": f"{REGISTER}9000501/krzysztof-latawiecki"}
    )

    assert resolve(site, namesake()) == ("latawiecki", BY_PAGE_ID)


# ---------------------------- a page reached under another entry's link
BAJKORA = page(
    "bajkora",
    "Tadeusz Bajkora",
    birthDate="1953-06-14",
    rejestrIo=f"{REGISTER}9000511",
    published=True,
)


def under_another_entry(**fields) -> Person:
    """The 10-06 payload for Tadeusz Bajkora's page, under his namesake's
    entry: `people_merged` had grouped the two."""
    entry = person("Tadeusz Bajkora", "1953-06-14", f"{REGISTER}9000512")
    return replace(entry, **{"korytaId": "bajkora", **fields})


def test_a_page_the_payload_names_linking_another_entry_holds_it_back():
    """`refuseAnotherEntry`: a 409, and no other page looked for - not even
    the one that links the payload's entry."""
    site = snapshot(
        BAJKORA, page("namesake", "Tadeusz Bajkora", rejestrIo=f"{REGISTER}9000512")
    )

    assert resolve(site, under_another_entry()) == (None, HELD_ENTRY)
    assert matching_one_page([under_another_entry()], site) == []
    assert missing_from_koryta([under_another_entry()], site) == []


def test_another_birth_date_is_the_hold_a_page_is_held_by_first():
    """The ingest asks about the date first, and says so in its 409."""
    site = snapshot(BAJKORA)

    assert resolve(site, under_another_entry(birthDate="1952-09-07")) == (
        None,
        HELD_BORN,
    )


def test_the_pages_own_entry_spelled_another_way_is_still_the_page():
    own = under_another_entry(rejestrIo=f"{REGISTER}9000511")
    for spelled in (f"{REGISTER}9000511/tadeusz-bajkora", f"{REGISTER}9000511/"):
        site = snapshot({**BAJKORA, "rejestrIo": spelled})

        assert resolve(site, own) == ("bajkora", BY_PAGE_ID)
    assert resolve(snapshot({**BAJKORA, "rejestrIo": ""}), under_another_entry()) == (
        "bajkora",
        BY_PAGE_ID,
    )


def test_an_entry_merged_into_a_page_linking_another_holds_it_back():
    """The register lookup follows the merge, as `lookupNodeDoc` does."""
    merged = page(
        "merged",
        "Tadeusz Bajkora",
        rejestrIo=f"{REGISTER}9000512",
        merged_into="bajkora",
    )
    by_register = under_another_entry(korytaId=None)

    assert resolve(snapshot(BAJKORA, merged), by_register) == (None, HELD_ENTRY)
    survivor = {**BAJKORA, "rejestrIo": f"{REGISTER}9000512"}
    assert snapshot(merged, survivor).resolve(asdict(by_register)).how == BY_REGISTER


# ------------------------------------------------------ the run's guards
def test_people_the_ingest_would_hold_back_are_neither_new_nor_on_the_site():
    site = snapshot(page("undated", "Anna Nowak"))
    held = person()

    assert missing_from_koryta([held], site) == []
    assert matching_one_page([held], site) == []


def test_two_people_of_one_name_and_birth_date_are_left_out_together():
    """The second would land on the page the first was just given."""
    site = snapshot()
    one, other = person(), person("Anna Nowak")
    entries = [person(register="osoby/1"), person(register="osoby/2")]

    assert missing_from_koryta([one, other], site) == []
    # Two register entries are two people to the ingest, and so are two days.
    assert missing_from_koryta(entries, site) == entries
    apart = [person(), person(born="1980-01-01")]
    assert missing_from_koryta(apart, site) == apart


def test_of_a_linked_and_an_unlinked_namesake_only_the_unlinked_waits():
    """The linked one makes a page with its link, which nothing else lands
    on while its namesake is held; two were held for theirs on 2026-10-10."""
    linked, unlinked = person(register="osoby/1"), person("Anna Nowak")
    third = person("Anna M. Nowak")

    assert missing_from_koryta([linked, unlinked], snapshot()) == [linked]
    assert missing_from_koryta([unlinked, third, linked], snapshot()) == [linked]

    # And the next run, with the linked one's page made, the namesake reaches
    # it by name and date, where the link reaches it too: left alone.
    made = snapshot(
        page("made", "Anna Maria Nowak", birthDate=BORN, rejestrIo="osoby/1")
    )
    assert missing_from_koryta([linked, unlinked], made) == []
    assert matching_one_page([linked, unlinked], made) == [linked]


def test_two_payloads_reaching_one_page_by_name_and_date_are_both_left_out():
    site = snapshot(page("anna", "Anna Maria Nowak", birthDate=BORN))

    assert matching_one_page([person()], site) == [person()]
    assert matching_one_page([person(), person("Anna Nowak")], site) == []


def test_a_page_its_own_entry_reaches_is_not_also_somebody_elses_by_name():
    site = snapshot(
        page("anna", "Anna Maria Nowak", birthDate=BORN, rejestrIo=f"{REGISTER}5")
    )
    hers = person(register=f"{REGISTER}5")

    assert matching_one_page([hers, person()], site) == [hers]


def test_a_page_whose_entry_has_another_pesel_is_somebody_else():
    """Name and date agree, but the odpisy give the page's entry another PESEL:
    two people, whom the ingest - which never sees a PESEL - would take for one."""
    site = snapshot(
        page(
            "linked",
            "Anna Maria Nowak",
            birthDate=BORN,
            rejestrIo="https://rejestr.io/osoby/5",
        )
    )
    payload = person()

    assert another_pesels_page(site, payload, frozenset({F}), {"5": frozenset({G})})
    assert not another_pesels_page(site, payload, frozenset({F}), {"5": frozenset({F})})
    # Nothing known either way.
    assert not another_pesels_page(site, payload, frozenset({F}), {})
    assert not another_pesels_page(site, payload, frozenset(), {"5": frozenset({G})})


# ------------------------------------------------------------ the payload
def row(**fields) -> pd.Series:
    base = {
        "full_name": ["Anna Maria Nowak"],
        "rejestrio_id": [],
        "pesel_fingerprint": [F],
        "birth_date": BORN,
        "koryta_id": None,
        "employment": [],
        "elections": [],
    }
    return pd.Series({**base, **fields})


def payload_of(**fields) -> Person:
    pipeline = Pipeline.create(PeoplePayloads)
    return pipeline.map_person_payload(ctx=None, row=row(**fields))  # type: ignore[arg-type]


def test_somebody_only_an_odpis_names_is_sent_by_name_and_birth_date():
    sent = payload_of()

    assert (sent.name, sent.birthDate, sent.rejestrIo) == (
        "Anna Maria Nowak",
        BORN,
        None,
    )
    # The PESEL is the pipeline's alone: no field for it, and not in any value.
    assert not any("pesel" in one.name.lower() for one in fields(Person))
    assert F not in repr(asdict(sent))


def test_a_page_found_by_the_name_alone_is_not_sent_as_theirs():
    """`people_merged` matched a page by the name; the ingest decides by the
    name and the birth date instead."""
    assert payload_of(koryta_id="namesake").korytaId is None
    assert payload_of(rejestrio_id=["5"], koryta_id="anna").korytaId == "anna"


def test_two_entries_of_one_pesel_go_out_as_two_people_named_for_a_reviewer(capsys):
    """Ids 9000101 and 9000102 share a PESEL. Each goes out under its own entry,
    never merged, and the run names the pair - not the PESEL - for a reviewer."""
    rows = [
        row(rejestrio_id=["9000102"]),
        row(rejestrio_id=["9000101"]),
        row(rejestrio_id=["5"], pesel_fingerprint=[G]),
    ]
    payloads = [payload_of(**dict(one)) for one in rows]

    report_shared_pesel(payloads, rows)

    assert [one.rejestrIo for one in payloads] == [
        f"{REGISTER}9000102",
        f"{REGISTER}9000101",
        f"{REGISTER}5",
    ]
    out = capsys.readouterr().out
    assert "1 PESELs are two rejestr.io entries or more" in out
    assert out.rstrip().endswith(": 9000101, 9000102")
    assert F not in out and G not in out


# ------------------------------------------------------- a run with no scope
def unscoped_run(
    rows: list[pd.Series],
    site: SiteSnapshot | None,
    prints=None,
    only_changed: bool = False,
) -> PeoplePayloads:
    """`koryta PeoplePayloads` over these rows, given neither scope."""
    pipeline = Pipeline.create(PeoplePayloads)
    people = pd.DataFrame(rows)
    pipeline.people = SimpleNamespace(read_or_process=lambda ctx: people)  # type: ignore[assignment]
    # The flags come off the process's own argv, which a test does not have.
    pipeline.__dict__["args"] = SimpleNamespace(
        only_changed=only_changed,
        on_koryta=False,
        not_on_koryta=False,
        koryta_date=None,
    )
    pipeline._prints = prints or {}
    if site is None:

        def unread(ctx):
            raise AssertionError("read the export")

        pipeline.site_snapshot = unread  # type: ignore[method-assign]
    else:
        pipeline._snapshot = site
    return pipeline


def unscoped(rows: list[pd.Series], site: SiteSnapshot | None, prints=None):
    """What `koryta PeoplePayloads` with no scope would send, by name."""
    pipeline = unscoped_run(rows, site, prints)
    return pipeline.unscoped_payloads(None, pd.DataFrame(rows))  # type: ignore[arg-type]


def test_a_run_with_no_scope_guards_the_people_only_an_odpis_names(capsys):
    """submit_people.sh pipes such a run into the uploader: 4 of the 7,001
    people only an odpis names went out unguarded on the 2026-10-10 outputs
    where a scoped run holds them, besides the 202 the ingest would refuse."""
    site = snapshot(
        page("undated", "Ewa Kowalska"),
        page("linked", "Jan Zieliński", birthDate=BORN, rejestrIo=f"{REGISTER}5"),
    )
    rows = [
        # Born the same day under agreeing names: one page between them.
        row(full_name=["Anna Maria Nowak"]),
        row(full_name=["Anna Nowak"], pesel_fingerprint=[G]),
        # Held by the ingest, behind a page that stores no birth date.
        row(full_name=["Ewa Kowalska"], pesel_fingerprint=["b" * 32]),
        # On the page of an entry the odpisy give another PESEL.
        row(full_name=["Jan Zieliński"], pesel_fingerprint=["c" * 32]),
        row(full_name=["Adam Wiśniewski"], pesel_fingerprint=["d" * 32]),
        row(full_name=["Piotr Nowak"], rejestrio_id=["7"], pesel_fingerprint=[]),
    ]

    sent = unscoped(rows, site, prints={"5": frozenset({"e" * 32})})

    assert [one.name for one in sent] == ["Adam Wiśniewski", "Piotr Nowak"]
    out = capsys.readouterr().out
    assert "1 of 4 people only an odpis names go by name and birth date" in out
    assert "2 left out: one name and birth date with another payload" in out


def test_a_run_of_linked_people_alone_reads_no_export():
    rows = [row(full_name=["Piotr Nowak"], rejestrio_id=["7"], pesel_fingerprint=[])]

    assert [one.rejestrIo for one in unscoped(rows, None)] == [f"{REGISTER}7"]


def test_only_changed_alone_guards_the_people_only_an_odpis_names_too():
    """To `only_changed` a person the ingest would hold, and both of two
    namesakes born the same day, are new people to send: `ONLY_CHANGED=1
    submit_people.sh` sent them, 206 on the 2026-10-10 outputs."""
    site = snapshot(page("undated", "Ewa Kowalska"))
    rows = [
        row(full_name=["Anna Maria Nowak"]),
        row(full_name=["Anna Nowak"], pesel_fingerprint=[G]),
        row(full_name=["Ewa Kowalska"], pesel_fingerprint=["b" * 32]),
        row(full_name=["Adam Wiśniewski"], pesel_fingerprint=["d" * 32]),
        row(full_name=["Piotr Nowak"], rejestrio_id=["7"], pesel_fingerprint=[]),
    ]

    sent = unscoped_run(rows, site, only_changed=True).process(None)  # type: ignore[arg-type]

    assert list(sent["name"]) == ["Adam Wiśniewski", "Piotr Nowak"]
