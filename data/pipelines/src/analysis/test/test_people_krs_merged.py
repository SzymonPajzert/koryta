"""One rejestr.io person, one KRS row, however the register spells them - and
two people, however alike they are called.

`create_people_table` grouped by the name, and rejestr.io writes one person's
name the way each company's entry has it: with Polish letters and without,
under a maiden name and a married one, with the middle name and without. Every
spelling came out as a row of its own carrying the same register id, 87 ids in
the 2026-10-01 crawl, and `people_merged` then kept one row per name and birth
year - dropping the other row's posts from the person's page. The other way
round, 904 rows of the 2026-10-07 crawl held two entries with two birth dates.

The people here are invented; the spellings are the kinds measured.
"""

import random
from types import SimpleNamespace

import duckdb
import pandas as pd
import pytest

from analysis.people import people_merged
from analysis.people_krs_merged import people_krs_merged

A, B, C, D = "0000000029", "0000000031", "0000000041", "0000000043"
BORN = "1970-02-08"


def post(
    id: str,
    first: str,
    last: str,
    second: str | None,
    krs: str,
    born: str = BORN,
    full_name: str | None = None,
) -> dict:
    """One post, as `PeopleKRS` gives it: one row per person per company.

    `second` is rejestr.io's `drugie_imiona`: a name, "" for a person it says
    has none, and None for an entry that does not say.
    """
    return {
        "id": id,
        "first_name": first,
        "last_name": last,
        "second_names": second,
        "full_name": full_name or f"{first} {last}",
        "birth_date": born,
        "employed_krs": krs,
        "employed_role": "Zarząd",
        "employed_start": "2020-01-10",
        "employed_end": None,
        "employed_for": "1.00",
    }


@pytest.fixture
def ctx():
    con = duckdb.connect()
    yield SimpleNamespace(con=con)
    con.close()


def merge(ctx, posts: list[dict]) -> pd.DataFrame:
    return people_krs_merged(ctx, pd.DataFrame(posts))


def companies(row) -> list[str]:
    return sorted(e["employed_krs"] for e in row["employment"])


def test_one_person_spelled_two_ways_is_one_row(ctx):
    """The ASCII copy of a surname and the original are one man.

    Before, each spelling grouped on its own and the two rows both carried
    register id 7.
    """
    merged = merge(
        ctx,
        [
            post("7", "Marcin", "Makietański", "Jerzy", A),
            post("7", "Marcin", "Makietanski", "Jerzy", B),
            post("7", "Marcin", "Makietanski", "Jerzy", C),
        ],
    )

    assert len(merged) == 1
    row = merged.iloc[0]
    assert companies(row) == [A, B, C]
    assert list(row["rejestrio_id"]) == ["7"]
    # The entry typed without Polish letters is the copy, even outnumbering
    # the original two to one.
    assert row["last_name"] == "makietański"


def test_a_namesake_keeps_his_own_row(ctx):
    """Two men, one name, one birth year, two middle names.

    The pattern behind most of the 87: the register leaves the second man's
    middle name out at one company, that entry fell in with every other
    Marcin Nowak born in 1972, and so the first man's row carried the second
    man's id and post. Given his own spelling, the entry stays with him.
    """
    merged = merge(
        ctx,
        [
            post("1", "Marcin", "Nowak", "Krzysztof", A, born="1972-03-25"),
            post("2", "Marcin", "Nowak", "Mikołaj", B, born="1972-08-29"),
            post("2", "Marcin", "Nowak", "Mikołaj", C, born="1972-08-29"),
            post("2", "Marcin", "Nowak", None, D, born="1972-08-29"),
        ],
    ).set_index("second_name")

    assert list(merged.loc["krzysztof", "rejestrio_id"]) == ["1"]
    assert companies(merged.loc["krzysztof"]) == [A]
    assert list(merged.loc["mikołaj", "rejestrio_id"]) == ["2"]
    assert companies(merged.loc["mikołaj"]) == [B, C, D]


def test_a_stated_absence_beats_a_middle_name_guessed_from_the_full_name(ctx):
    """An entry that does not say gets its middle name from `full_name`. The
    entry that says he has none is the one to believe."""
    merged = merge(
        ctx,
        [
            post("3", "Jan", "Nowak", "", A),
            post("3", "Jan", "Nowak", None, B, full_name="Jan Adam Nowak"),
        ],
    )

    assert len(merged) == 1
    assert pd.isna(merged.iloc[0]["second_name"])
    assert companies(merged.iloc[0]) == [A, B]


@pytest.mark.parametrize(
    "first, last, full_name, middle",
    [
        ("Tymon", "Tymoniak", "Tymon Tymoniak", []),
        ("Ada", "Zadarnowska", "Ada Zadarnowska", []),
        ("Jan", "Radawecki", "Jan Janusz Radawecki", ["janusz"]),
        ("Anna", "Zadarnowska Kos", "Anna Maria Zadarnowska Kos", ["maria"]),
    ],
)
def test_a_middle_name_is_guessed_by_whole_words(ctx, first, last, full_name, middle):
    """A first name inside the surname, or inside the middle name, is not cut
    out of it: Tymon Tymoniak has no middle name, and not "iak"."""
    merged = merge(ctx, [post("3", first, last, None, A, full_name=full_name)])

    assert list(merged["second_name"].dropna()) == middle


def test_the_spelling_does_not_depend_on_row_order(ctx):
    """A maiden and a married name, each written once: nothing ranks one
    above the other, so the alphabet decides, and decides the same way
    whatever order the crawl hands the rows over in."""
    posts = [
        post("5", "Anna", "Rusiecka", "", A),
        post("5", "Anna", "Moskwa", "", B),
        post("6", "Ewa", "Wróbel", "", C),
        post("6", "Ewa", "Dąbrowska", "", D),
    ]
    spellings = set()
    for seed in range(4):
        shuffled = posts[:]
        random.Random(seed).shuffle(shuffled)
        merged = merge(ctx, shuffled).sort_values("first_name")
        spellings.add(tuple(merged["last_name"]))

    assert spellings == {("moskwa", "dąbrowska")}


def by_id(merged: pd.DataFrame) -> dict[tuple[str, ...], list[str]]:
    """Each row's register ids, and the companies it holds posts at."""
    return {
        tuple(sorted(row["rejestrio_id"])): companies(row)
        for _, row in merged.iterrows()
    }


def test_two_register_entries_are_two_people_whatever_they_are_called(ctx):
    """The bug: Tomasz Atrapczyk, entry 9000541, born 1973-07-30 and written with
    no middle name, was on two strangers' rows at once.

    Grouped by name and birth year, his entry joined every Tomasz Atrapczyk born
    in 1973 that had a middle name - the one born in November and
    Tomasz Marcin, born in March - so both rows carried his id and his post.
    No register entry has two birth dates, and two entries are two people.
    """
    merged = merge(
        ctx,
        [
            post("11", "Tomasz", "Atrapczyk", None, A, born="1973-07-30"),
            post("12", "Tomasz", "Atrapczyk", "Wacław", B, born="1973-11-09"),
            post("13", "Tomasz", "Atrapczyk", "Marcin", C, born="1973-03-18"),
        ],
    )

    assert by_id(merged) == {("11",): [A], ("12",): [B], ("13",): [C]}


def test_two_register_entries_born_the_same_day_stay_two_people(ctx):
    """Ten pairs of entries share a name and a birth date in the 2026-10-07
    crawl. Two people or one written twice, the register says two, and a
    payload names one entry - so neither is folded into the other."""
    merged = merge(
        ctx,
        [
            post("21", "Adam", "Wójcik", "", A, born="1954-08-20"),
            post("22", "Adam", "Wójcik", "", B, born="1954-08-20"),
        ],
    )

    assert by_id(merged) == {("21",): [A], ("22",): [B]}


def test_each_person_keeps_their_own_birth_year(ctx):
    """Years within one of each other were moved to the later one, so that
    PKW's `election_year - age` would find the person. Across two entries
    that put two people in one year, and on one row."""
    merged = merge(
        ctx,
        [
            post("31", "Jan", "Kowalski", "", A, born="1972-05-01"),
            post("32", "Jan", "Kowalski", "", B, born="1973-01-01"),
        ],
    ).set_index("birth_year")

    assert list(merged.loc[1972, "rejestrio_id"]) == ["31"]
    assert list(merged.loc[1973, "rejestrio_id"]) == ["32"]


def test_a_seat_without_an_entry_joins_the_one_entry_with_its_name_and_date(ctx):
    """An odpis seat whose PESEL matched nobody rejestr.io lists at that
    company. The PESEL gives the date, so the one entry with the same name
    and date is the same person, and the seat is one of their posts."""
    merged = merge(
        ctx,
        [
            post("41", "Jan", "Nowak", "Adam", A, born="1961-06-01"),
            post(None, "Jan", "Nowak", "", C, born="1961-06-01"),
        ],
    )

    assert by_id(merged) == {("41",): [A, C]}


def test_a_seat_two_entries_could_be_is_left_on_its_own(ctx):
    """Silence decides only when it leaves one candidate."""
    merged = merge(
        ctx,
        [
            post("21", "Adam", "Wójcik", "", A, born="1954-08-20"),
            post("22", "Adam", "Wójcik", "", B, born="1954-08-20"),
            post(None, "Adam", "Wójcik", "", C, born="1954-08-20"),
        ],
    )

    assert by_id(merged) == {("21",): [A], ("22",): [B], (): [C]}


def test_a_seat_naming_another_middle_name_is_somebody_else(ctx):
    merged = merge(
        ctx,
        [
            post("41", "Jan", "Nowak", "Adam", A, born="1961-06-01"),
            post(None, "Jan", "Nowak", "Piotr", C, born="1961-06-01"),
        ],
    )

    assert by_id(merged) == {("41",): [A], (): [C]}


def merge_people(ctx, krs: pd.DataFrame) -> pd.DataFrame:
    """`people_merged` over these KRS people and nobody else."""
    return people_merged(
        ctx,
        krs,
        pd.DataFrame(
            columns=[
                "first_name",
                "last_name",
                "second_name",
                "birth_year",
                "birth_date",
                "full_name",
                "source",
                "is_polityk",
                "wiki_score",
            ]
        ),
        pd.DataFrame(
            columns=[
                "first_name",
                "last_name",
                "second_name",
                "birth_year",
                "full_name",
                "teryt_wojewodztwo",
                "teryt_powiat",
                "elections",
            ]
        ),
        pd.DataFrame(
            columns=[
                "first_name",
                "last_name",
                "tail_name",
                "rejestrio_id",
                "koryta_id",
                "full_name",
            ]
        ),
        pd.DataFrame(columns=["last_name", "teryt", "count"]),
        pd.DataFrame(columns=["first_name", "p"]),
    )


def test_people_merged_never_prints_a_pesel_fingerprint(ctx, capsys):
    """It prints a sample of every input, and the KRS people now carry their
    salted PESEL - which no log line may show."""
    printed = "f" * 32
    krs = merge(
        ctx, [{**post(None, "Jan", "Nowak", "", A), "pesel_fingerprint": printed}]
    )
    assert list(krs["pesel_fingerprint"][0]) == [printed]

    merged = merge_people(ctx, krs)

    assert printed not in capsys.readouterr().out
    assert list(merged["pesel_fingerprint"][0]) == [printed]


def test_people_merged_keeps_two_entries_with_one_name_and_birth_year(ctx):
    """`unique_krs` kept one row per name and birth year: of the two Tomasz
    Atrapczyks born in 1973 under one name, it dropped one."""
    krs = merge(
        ctx,
        [
            post("11", "Tomasz", "Atrapczyk", None, A, born="1973-07-30"),
            post("12", "Tomasz", "Atrapczyk", "Wacław", B, born="1973-11-09"),
        ],
    )

    assert by_id(merge_people(ctx, krs)) == {("11",): [A], ("12",): [B]}


def test_people_merged_keeps_every_post_of_a_person_spelled_two_ways(ctx):
    """The harm, end to end: `unique_krs` keeps one row per name and birth
    year, so of two rows for one man it dropped one along with its posts."""
    krs = merge(
        ctx,
        [
            post("9", "Piotr", "Kisiel", "Włodzimierz", A),
            post("9", "Piotr", "Kisiel", "Wlodzimierz", B),
        ],
    )

    result = merge_people(ctx, krs)

    assert len(result) == 1
    assert companies(result.iloc[0]) == [A, B]
