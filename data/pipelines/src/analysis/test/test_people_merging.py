"""Which Wikipedia biography, if any, the KRS↔PKW join attaches to a person."""

import io
import itertools
from types import SimpleNamespace

import duckdb
import pandas as pd
import pytest

from analysis.people import (
    PeopleMerged,
    people_merged,
    preferred_spelling,
    unique_probability,
)
from analysis.people_koryta_merged import PeopleKorytaMerged
from analysis.people_pkw_merged import people_pkw_merged
from analysis.people_wiki_merged import people_wiki_merged
from scrapers.koryta.download import CURRENT_DATE
from scrapers.stores import Context, ProcessPolicy
from scrapers.stores.file import VersionedBackup
from scrapers.test_tree import MockIO, MockNLP, MockRejestrIO, MockUtils, MockWeb
from stores.file import FromBytesIO


@pytest.fixture
def ctx():
    return Context(
        io=MockIO(),
        rejestr_io=MockRejestrIO(),
        con=duckdb.connect(),
        utils=MockUtils(),
        web=MockWeb(),
        nlp=MockNLP(),
        refresh_policy=ProcessPolicy.with_default(),
    )


def krs_person(
    first: str, last: str, birth_date: str, second: str | None = None
) -> dict:
    return {
        "first_name": first,
        "last_name": last,
        "second_name": second,
        "birth_year": int(birth_date[:4]),
        "birth_date": birth_date,
        "full_name": [f"{first} {last}"],
        "rejestrio_id": ["1"],
        "employment": [],
    }


def pkw_person(
    first: str,
    last: str,
    birth_year: int | None,
    second: str | None = None,
    years: tuple[str, ...] = ("2024",),
) -> dict:
    """One PKW candidate, as `PeoplePKWMerged` leaves them."""
    return {
        "first_name": first,
        "last_name": last,
        "second_name": second,
        "birth_year": birth_year,
        "full_name": [
            " ".join(part for part in [first, second, last] if part),
        ],
        "teryt_wojewodztwo": ["14"],
        "teryt_powiat": ["1465"],
        "elections": [
            {
                "party": "Komitet Wyborczy Prawo i Sprawiedliwość",
                "election_year": year,
                "election_type": "Samorząd",
                "teryt_candidacy_wojewodztwo": "14",
                "teryt_candidacy_powiat": "1465",
                "teryt_living_wojewodztwo": "14",
                "teryt_living_powiat": "1465",
                "teryt_wojewodztwo": ["14"],
                "teryt_powiat": ["1465"],
                "candidacy_success": True,
            }
            for year in years
        ],
    }


def article(name: str, birth_iso8601: str) -> dict:
    """One Wikipedia biography, as `ProcessWiki` leaves it.

    `birth_iso8601` is whatever `parse_date` made of the infobox: a full date
    where the article gave one, `1959-00-00` where it gave only a year.
    """
    return {
        "source": f"https://pl.wikipedia.org/wiki/{name.replace(' ', '_')}",
        "full_name": name,
        "party": "",
        "birth_iso8601": birth_iso8601,
        "birth_year": int(birth_iso8601[:4]),
        "infoboxes": ["Polityk"],
        "content_score": 1,
        "links": [],
    }


KORYTA_COLUMNS = [
    "first_name",
    "last_name",
    "tail_name",
    "rejestrio_id",
    "koryta_id",
    "full_name",
    "birth_date",
]


def koryta_person(
    full_name: str,
    koryta_id: str,
    rejestrio_id: str | None = "",
    birth_date: str | None = None,
) -> dict:
    """One person node already on the site, as `PeopleKorytaMerged` leaves it."""
    words = full_name.split()
    return {
        "first_name": words[0].lower(),
        "last_name": words[-1].lower(),
        "tail_name": " ".join(words[1:]).lower(),
        "rejestrio_id": rejestrio_id,
        "koryta_id": koryta_id,
        "full_name": full_name,
        "birth_date": birth_date,
    }


def no_koryta() -> pd.DataFrame:
    """A site with nobody on it, for the joins that are not about the site."""
    return pd.DataFrame(columns=KORYTA_COLUMNS)


def match_pkw(ctx, krs: list[dict], pkw: list[dict]) -> pd.DataFrame:
    """Run the merge over nothing but KRS and PKW.

    The mirror of `match`: Wikipedia is left empty because it joins on its own
    terms and would only add noise to a question about candidacies.
    """
    return people_merged(
        ctx,
        pd.DataFrame(krs),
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
        pd.DataFrame(pkw),
        no_koryta(),
        pd.DataFrame(columns=["last_name", "teryt", "count"]),
        pd.DataFrame(columns=["first_name", "p"]),
    )


def candidacy_years(result: pd.DataFrame) -> list[str]:
    """The election years the merge hung on the one person it was given.

    A person the join found nobody for keeps the `elections` of the outer join,
    which is `pd.NA` rather than an empty list - the same "no candidacies" the
    caller is asking about, so it reads back as one.
    """
    elections = result["elections"].iloc[0]
    if elections is None or elections is pd.NA:
        return []
    return sorted(str(e["election_year"]) for e in elections)


def match(ctx, krs: list[dict], articles: list[dict]) -> pd.DataFrame:
    """Run the merge over nothing but KRS and Wikipedia, and hand back the rows.

    The wiki side goes through its own merge first, so the test sees the same
    `birth_date` the pipeline would produce rather than one written by hand.
    PKW is left empty on purpose: it joins in its own right and would only add
    noise to a question about Wikipedia. The two frequency tables are the
    smallest shape `unique_probability` accepts.
    """
    wiki = people_wiki_merged(ctx, pd.DataFrame(articles))
    return people_merged(
        ctx,
        pd.DataFrame(krs),
        wiki,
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
        no_koryta(),
        pd.DataFrame(columns=["last_name", "teryt", "count"]),
        pd.DataFrame(columns=["first_name", "p"]),
    )


def test_a_year_only_biography_matches_somebody_born_that_year(ctx):
    """The bug: `1959-00-00` is neither a date nor NULL, so it matched nobody.

    Polish biographies of local officials routinely give the year alone, and
    KRS knows everybody's full date of birth, so equality can never hold. Only
    297 of 6077 people carried a Wikipedia link, against reviewers repeatedly
    noting "brakuje wikipedii" on people who plainly have an article.
    """
    result = match(
        ctx,
        [krs_person("piotr", "nibylak", "1959-03-02")],
        [article("Piotr Nibylak", "1959-00-00")],
    )

    assert list(result["wiki_name"]) == ["Piotr Nibylak"]


def test_a_year_only_biography_does_not_match_a_different_year(ctx):
    """Dropping the day must not amount to dropping the year with it."""
    result = match(
        ctx,
        [krs_person("piotr", "nibylak", "1984-03-02")],
        [article("Piotr Nibylak", "1959-00-00")],
    )

    assert result["wiki_name"].isna().all()


def test_a_dated_biography_still_has_to_agree_on_the_day(ctx):
    """Where the article is precise, so is the match."""
    result = match(
        ctx,
        [krs_person("piotr", "nibylak", "1959-03-02")],
        [article("Piotr Nibylak", "1959-11-30")],
    )

    assert result["wiki_name"].isna().all()


def test_a_dated_biography_matches_the_day_it_names(ctx):
    result = match(
        ctx,
        [krs_person("piotr", "nibylak", "1959-03-02")],
        [article("Piotr Nibylak", "1959-03-02")],
    )

    assert list(result["wiki_name"]) == ["Piotr Nibylak"]


def test_a_middle_name_only_pkw_knows_still_matches(ctx):
    """The bug: silence about a middle name read as disagreement.

    Jarosław Wieszołek is "jarosław maciej" on the PKW candidate list and plain
    "jarosław" in KRS, so requiring the two to agree exactly cost him all three
    candidacies - and the reader who noticed wrote "Brakuje PKW" on his page.
    """
    result = match_pkw(
        ctx,
        [krs_person("jarosław", "wieszołek", "1971-09-21")],
        [pkw_person("jarosław", "wieszołek", 1971, second="maciej")],
    )

    assert candidacy_years(result) == ["2024"]


def test_a_middle_name_only_krs_knows_still_matches(ctx):
    """Silence is symmetric: PKW is as free to omit one as KRS is."""
    result = match_pkw(
        ctx,
        [krs_person("marcin", "wymyślicki", "1979-05-16", second="tomasz")],
        [pkw_person("marcin", "wymyślicki", 1979)],
    )

    assert candidacy_years(result) == ["2024"]


def test_middle_names_that_disagree_still_do_not_match(ctx):
    """Relaxing silence must not relax contradiction."""
    result = match_pkw(
        ctx,
        [krs_person("jacek", "atrapicki", "1972-07-19", second="piotr")],
        [pkw_person("jacek", "atrapicki", 1972, second="andrzej")],
    )

    assert candidacy_years(result) == []


def test_silence_attaches_every_candidate_it_leaves(ctx):
    """Piotr Przykładeckis stand; KRS names no middle name for its one.

    Any of them could be the person, and nothing says which, so all of them
    go to the page and the reviewers remove the strangers'. Refusing them all,
    as this did, lost the person's own candidacy with them.
    """
    result = match_pkw(
        ctx,
        [krs_person("piotr", "przykładecki", "1955-09-23")],
        [
            pkw_person("piotr", "przykładecki", 1955, second="paweł", years=("2018",)),
            pkw_person("piotr", "przykładecki", 1956, second="teofil", years=("2024",)),
        ],
    )

    assert candidacy_years(result) == ["2018", "2024"]
    assert list(result["pkw_records"].iloc[0]) == [
        "piotr paweł przykładecki 1955",
        "piotr teofil przykładecki 1956",
    ]


def test_an_agreeing_middle_name_names_the_person_and_keeps_the_silent_ones(ctx):
    """4292 people have a record agreeing on the middle name and others silent
    on it. The agreeing one names them, but the silent ones contradict nothing,
    and PKW writes one person down without a middle name as often as with it:
    their candidacies go to the page too."""
    result = match_pkw(
        ctx,
        [krs_person("mariusz", "mandat", "1974-01-04", second="mieczysław")],
        [
            pkw_person("mariusz", "mandat", 1974, second="mieczysław", years=("2014",)),
            pkw_person("mariusz", "mandat", 1974, years=("2002",)),
            pkw_person("mariusz", "mandat", 1975, years=("2010",)),
        ],
    )

    assert candidacy_years(result) == ["2002", "2010", "2014"]
    assert list(result["pkw_name"]) == ["mariusz mieczysław mandat"]


def split_by_place(ctx) -> list[dict]:
    """Anna Kartuch's undated record as `people_pkw_merged` splits it by place.

    Her Sejm runs in małopolskie, a namesake's 2023 run in świętokrzyskie, and
    a European run with no place at all.
    """
    rows = [
        ("12", 2005, "sejmu"),
        ("12", 2019, "sejmu"),
        ("12", 2023, "sejmu"),
        ("26", 2023, "sejmu"),
        ("", 2014, "europarlamentu"),
    ]
    raw = pd.DataFrame(
        [
            {
                "first_name": "Anna",
                "last_name": "Kartuch",
                "middle_name": None,
                "teryt_candidacy": teryt,
                "teryt_living": None,
                "birth_year": None,
                "pkw_name": "Anna KARTUCH",
                "party": "Komitet Wyborczy Prawo i Sprawiedliwość",
                "election_year": year,
                "election_type": kind,
                "candidacy_success": "TRUE",
            }
            for teryt, year, kind in rows
        ]
    )
    return people_pkw_merged(ctx, raw).to_dict("records")


def test_a_person_gets_every_part_of_a_record_split_by_place(ctx):
    """The parts keep the name and the year, so each fits her as the whole did.

    Emptied, the record gave her none of her Sejm wins; split, it gives her
    all of them, and the namesake's 2023 run with them, for a reviewer to
    take off her page - as any candidacy of a record two people fit.
    """
    parts = split_by_place(ctx)
    assert len(parts) == 3

    result = match_pkw(ctx, [krs_person("anna", "kartuch", "1960-08-12")], parts)

    assert candidacy_years(result) == ["2005", "2014", "2019", "2023", "2023"]
    assert list(result["pkw_records"].iloc[0]) == ["Anna KARTUCH ?"] * 3


def test_the_part_with_most_of_the_career_names_the_person(ctx):
    """The parts tie on the name and the year, so the count decides.

    The record that names a person also gives the region their surname is
    counted in for `unique_chance`, and with three equal parts that was
    whichever came first: here the namesake's region, or nowhere at all.
    """
    parts = split_by_place(ctx)

    for order in itertools.permutations(parts):
        # `people_merged` registers its functions once per connection.
        run = SimpleNamespace(con=duckdb.connect())
        result = match_pkw(
            run, [krs_person("anna", "kartuch", "1960-08-12")], list(order)
        )

        assert list(result["teryt_wojewodztwo"].iloc[0]) == ["12"]


def test_a_year_only_biography_needs_the_first_name_exactly(ctx):
    """The bug: Marzena Szufladka's page carried Marek Szufladka's biography.

    `jaro_winkler_similarity('marzena', 'marek')` is 0.8533 - over the
    threshold by three thousandths, on the strength of a shared "mar". A birth
    year rules out almost nobody, so with the day unknown the first name is the
    only thing left telling the two apart and an approximate one tells them
    apart badly: nine of the ten year-only matches that leant on the threshold
    were somebody else.
    """
    result = match(
        ctx,
        [krs_person("marzena", "szufladka", "1971-08-14")],
        [article("Marek Szufladka", "1971-00-00")],
    )

    assert result["wiki_name"].isna().all()


def test_a_dated_biography_still_forgives_a_misspelt_first_name(ctx):
    """The other nine in ten, which the fuzzy match is there for.

    KRS spells Kazimierz Zmyślec "Kazimeirz", and a birth date agreeing to the day says
    who he is regardless - so the tolerance stays where it is corroborated.
    """
    result = match(
        ctx,
        [krs_person("kazimeirz", "zmyślec", "1955-10-11")],
        [article("Kazimierz Jan Zmyślec", "1955-10-11")],
    )

    assert list(result["wiki_name"]) == ["Kazimierz Jan Zmyślec"]


def test_two_biographies_that_both_fit_decide_nothing(ctx):
    """Two biographies of one name, both giving the day KRS has.

    There is nothing to choose between them but the score, which would hang a
    stranger's biography on the page - the same harm the PKW side refuses to
    risk, refused the same way.
    """
    result = match(
        ctx,
        [krs_person("robert", "testulski", "1961-08-21")],
        [
            article("Robert Testulski (urzędnik)", "1961-08-21"),
            article("Robert Testulski (polityk)", "1961-08-21"),
        ],
    )

    assert result["wiki_name"].isna().all()


def test_a_namesake_the_first_name_rules_out_leaves_one_match(ctx):
    """Refusing ambiguity must not refuse what is no longer ambiguous.

    Dariusz Szkicowicz drew two candidates: his own article and Mariusz
    Szkicowicz's, the latter on a shared birth year and the threshold alone.
    With the year-only branch made exact that one is gone before the count is
    taken, and the person keeps the biography that is actually his.
    """
    result = match(
        ctx,
        [krs_person("dariusz", "szkicowicz", "1975-04-27")],
        [
            article("Dariusz Szkicowicz (wicewojewoda)", "1975-04-27"),
            article("Mariusz Szkicowicz", "1975-00-00"),
        ],
    )

    assert list(result["wiki_name"]) == ["Dariusz Szkicowicz (wicewojewoda)"]


def test_a_namesake_matched_on_the_year_takes_nothing_from_one_matched_to_the_day(
    ctx,
):
    """Michał Zieliński (polityk) gives the day KRS has; Michał Zieliński
    (aktor), born the same year, gives only the year. Two titles are two
    people, and the day says which one this is."""
    result = match(
        ctx,
        [krs_person("michał", "zieliński", "1972-07-16")],
        [
            article("Michał Zieliński (polityk)", "1972-07-16"),
            article("Michał Zieliński (aktor)", "1972-00-00"),
        ],
    )

    assert list(result["wiki_name"]) == ["Michał Zieliński (polityk)"]


def test_a_year_only_biography_goes_to_the_namesake_the_day_did_not_decide(ctx):
    """Robert Testulski (polityk) gives the day, Robert Testulski
    (urzędnik) only the year, and KRS has two Robert Testulskis born that
    year. The day gives the politician his article, and the year-only one has a
    single namesake left - as it would if the politician's were not there."""
    politician = krs_person("robert", "testulski", "1961-08-21")
    namesake = krs_person("robert", "testulski", "1961-03-15")
    result = match(
        ctx,
        [politician, {**namesake, "rejestrio_id": ["2"]}],
        [
            article("Robert Testulski (polityk)", "1961-08-21"),
            article("Robert Testulski (urzędnik)", "1961-00-00"),
        ],
    )

    assert dict(zip(result["birth_date"], result["wiki_name"])) == {
        "1961-08-21": "Robert Testulski (polityk)",
        "1961-03-15": "Robert Testulski (urzędnik)",
    }


def test_a_year_only_biography_naming_another_middle_name_is_somebody_else(ctx):
    """The bug: Ryszard Jan Bajkowicki carried Ryszard Tomasz Bajkowicki's article.

    Both were born in 1951, which is all the article says, so the middle name
    is the one thing telling them apart - and it says they are two people.
    """
    result = match(
        ctx,
        [krs_person("ryszard", "bajkowicki", "1951-10-30", second="jan")],
        [article("Ryszard Tomasz Bajkowicki", "1951-00-00")],
    )

    assert result["wiki_name"].isna().all()


def test_a_year_only_biography_giving_an_initial_still_matches(ctx):
    """Wikipedia writes some middle names as initials: "Adam W. Nowak"."""
    result = match(
        ctx,
        [krs_person("adam", "nowak", "1974-08-18", second="wojciech")],
        [article("Adam W. Nowak", "1974-00-00")],
    )

    assert list(result["wiki_name"]) == ["Adam W. Nowak"]


def test_a_qualifier_in_brackets_is_not_a_middle_name(ctx):
    """What an article's title adds in brackets says what the person is, not
    what they are called, so it contradicts no middle name."""
    result = match(
        ctx,
        [krs_person("andrzej", "atrapczyk", "1946-05-29", second="jan")],
        [article("Andrzej Atrapczyk (ur. 1946)", "1946-00-00")],
    )

    assert list(result["wiki_name"]) == ["Andrzej Atrapczyk (ur. 1946)"]


# ------------------------------- an article matched to the day speaks for KRS
def match_all(ctx, krs: list[dict], pkw: list[dict], articles: list[dict]):
    """Run the merge over KRS, PKW and Wikipedia together, for what one says
    about the others."""
    return people_merged(
        ctx,
        pd.DataFrame(krs),
        people_wiki_merged(ctx, pd.DataFrame(articles)),
        pd.DataFrame(pkw),
        no_koryta(),
        pd.DataFrame(columns=["last_name", "teryt", "count"]),
        pd.DataFrame(columns=["first_name", "p"]),
    )


def test_a_dated_biography_refuses_a_candidacy_naming_another_middle_name(ctx):
    """The bug: Andrzej Kukiełek, born 1953-02-17, stood somewhere in 2010.

    KRS names no middle name for him, so the one Andrzej Kukiełek PKW has born
    in 1953 was his by silence - "Andrzej Bolesław", while his biography,
    matched to the day, calls him "Andrzej Bartłomiej". A full date outweighs
    PKW's year give or take one, so the candidacy is somebody else's.
    """
    result = match_all(
        ctx,
        [krs_person("andrzej", "kukiełek", "1953-02-17")],
        [pkw_person("andrzej", "kukiełek", 1953, second="bolesław", years=("2010",))],
        [article("Andrzej Bartłomiej Kukiełek", "1953-02-17")],
    )

    assert candidacy_years(result) == []
    assert list(result["wiki_name"]) == ["Andrzej Bartłomiej Kukiełek"]


def test_a_dated_biography_picks_the_candidacy_silence_could_not(ctx):
    """Andrzej Umownik, born 1972-10-25, had no candidacy: KRS names no middle
    name, and silence picks nobody out of two Andrzej Umowniks born 1971-1972.
    His biography calls him "Andrzej Sebastian", which one of them is."""
    result = match_all(
        ctx,
        [krs_person("andrzej", "umownik", "1972-10-25")],
        [
            pkw_person("andrzej", "umownik", 1972, second="sebastian", years=("2015",)),
            pkw_person("andrzej", "umownik", 1971, second="jan", years=("2018",)),
        ],
        [article("Andrzej Sebastian Umownik", "1972-10-25")],
    )

    assert candidacy_years(result) == ["2015"]


def test_a_dated_biography_leaves_a_silent_candidacy_alone(ctx):
    """Hanna Zmyślanka is "Hanna Stanisława" to her article and plain "Hanna" in
    both of PKW's records of her. Ranked below a middle name the article names,
    as KRS's would rank them, two silent records would decide nothing, and she
    would lose her candidacies to a rule meant to make them surer. Both records
    are hers, and both bring their candidacies."""
    result = match_all(
        ctx,
        [krs_person("hanna", "zmyślanka", "1946-09-12")],
        [
            pkw_person("hanna", "zmyślanka", 1946, years=("1991", "1993", "1997")),
            pkw_person("hanna", "zmyślanka", None, years=("2011",)),
        ],
        [article("Hanna Stanisława Zmyślanka", "1946-09-12")],
    )

    assert candidacy_years(result) == ["1991", "1993", "1997", "2011"]


def test_the_middle_name_krs_gives_outweighs_the_articles(ctx):
    """Jacek Janusz Strojny to KRS and to PKW, Jacek Artur to his article -
    which is his all the same: born the same day, on the same supervisory board
    (Ciepłownia Łańcut, 2010-2020). The article speaks only where KRS is silent,
    so the candidacy both official sources agree on stays."""
    result = match_all(
        ctx,
        [krs_person("jacek", "strojny", "1977-06-23", second="janusz")],
        [pkw_person("jacek", "strojny", 1977, second="janusz")],
        [article("Jacek Artur Strojny", "1977-06-23")],
    )

    assert candidacy_years(result) == ["2024"]
    assert list(result["wiki_name"]) == ["Jacek Artur Strojny"]


def test_a_year_only_biography_yields_to_the_candidacy(ctx):
    """A year rules out almost nobody, so "ur. 1947" is not enough to refuse
    PKW's Andrzej Włodzimierz Modeliński to KRS's Andrzej Modeliński - it is
    the article, naming Andrzej Maciej, that is somebody else's."""
    result = match_all(
        ctx,
        [krs_person("andrzej", "modeliński", "1947-06-19")],
        [pkw_person("andrzej", "modeliński", 1947, second="włodzimierz")],
        [article("Andrzej Maciej Modeliński", "1947-00-00")],
    )

    assert candidacy_years(result) == ["2024"]
    assert result["wiki_name"].isna().all()


def test_a_year_only_biography_stays_beside_a_silent_candidacy(ctx):
    """Silence on either side still contradicts nothing."""
    result = match_all(
        ctx,
        [krs_person("andrzej", "modeliński", "1947-06-19")],
        [pkw_person("andrzej", "modeliński", 1947)],
        [article("Andrzej Maciej Modeliński", "1947-00-00")],
    )

    assert candidacy_years(result) == ["2024"]
    assert list(result["wiki_name"]) == ["Andrzej Maciej Modeliński"]


def match_koryta(ctx, krs: list[dict], koryta: list[dict]) -> pd.DataFrame:
    """Run the merge over KRS and the site's own pages."""
    return people_merged(
        ctx,
        pd.DataFrame(krs),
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
        pd.DataFrame(koryta, columns=KORYTA_COLUMNS),
        pd.DataFrame(columns=["last_name", "teryt", "count"]),
        pd.DataFrame(columns=["first_name", "p"]),
    )


def test_the_register_id_finds_the_page_whatever_it_is_called(ctx):
    """The point of carrying the id at all.

    The page is named with a middle name and the payload is not, which is the
    170-duplicate case. The register id is the same, so it is the same man.
    """
    result = match_koryta(
        ctx,
        [krs_person("andrzej", "golimont", "1965-04-01")],
        [koryta_person("Andrzej Marcin Golimont", "node-1", rejestrio_id="1")],
    )

    assert list(result["koryta_id"]) == ["node-1"]


def test_a_page_whose_register_id_is_somebody_elses_is_not_this_person(ctx):
    """The collapse case, refused.

    Same name, different register entry: two strangers. Matching them would put
    one man's posts on the other's page - worse than leaving him without one.
    """
    result = match_koryta(
        ctx,
        [krs_person("michal", "nowak", "1961-02-03")],
        [koryta_person("Michal Nowak", "node-1", rejestrio_id="999")],
    )

    assert list(result["koryta_id"]) == [None]


def test_a_page_with_no_register_link_is_still_found_by_name(ctx):
    """868 pages carry no register link, and the name is all there is."""
    result = match_koryta(
        ctx,
        [krs_person("halina", "czapla", "1958-07-07")],
        [koryta_person("Halina Czapla", "node-1")],
    )

    assert list(result["koryta_id"]) == ["node-1"]


def test_a_page_whose_register_link_is_null_is_still_found_by_name(ctx):
    """The stored field is absent, not empty, for a page nobody has linked.

    Worth its own case because SQL answers NULL to both `= ''` and `!= ''`, so
    a join written the obvious way drops these rows off both sides of its OR
    and loses precisely the people the name fallback is for.
    """
    result = match_koryta(
        ctx,
        [krs_person("halina", "czapla", "1958-07-07")],
        [koryta_person("Halina Czapla", "node-1", rejestrio_id=None)],
    )

    assert list(result["koryta_id"]) == ["node-1"]


def test_a_page_named_with_a_middle_name_is_found_by_name_too(ctx):
    """The old join read everything after the first word as the surname, so
    "Andrzej Marcin Golimont" looked like a Mr "Marcin Golimont" and matched
    nobody - losing exactly the people this is for."""
    result = match_koryta(
        ctx,
        [krs_person("andrzej", "golimont", "1965-04-01")],
        [koryta_person("Andrzej Marcin Golimont", "node-1")],
    )

    assert list(result["koryta_id"]) == ["node-1"]


def test_a_double_surname_written_with_a_space_is_still_found(ctx):
    """The register keeps "Pietrzak Sikorska" whole in `last_name`, so the
    surname is the tail of the page's name rather than its last word."""
    result = match_koryta(
        ctx,
        [krs_person("malgorzata", "pietrzak sikorska", "1970-01-01")],
        [koryta_person("Malgorzata Pietrzak Sikorska", "node-1")],
    )

    assert list(result["koryta_id"]) == ["node-1"]


def test_two_pages_a_name_cannot_choose_between_decide_nothing(ctx):
    """The id is written to, not merely reported, so an ambiguous match is a
    page overwritten with somebody else's career. Same refusal `wiki_match`
    makes for the milder harm of a wrong biography."""
    result = match_koryta(
        ctx,
        [krs_person("jan", "kowalski", "1960-05-05")],
        [
            koryta_person("Jan Kowalski", "node-1"),
            koryta_person("Jan Kowalski", "node-2"),
        ],
    )

    assert list(result["koryta_id"]) == [None]


def test_the_register_id_wins_over_a_second_page_that_only_matches_by_name(ctx):
    """A duplicate not yet merged should not make the real page unreachable."""
    result = match_koryta(
        ctx,
        [krs_person("andrzej", "golimont", "1965-04-01")],
        [
            koryta_person("Andrzej Golimont", "node-real", rejestrio_id="1"),
            koryta_person("Andrzej Golimont", "node-dup"),
        ],
    )

    assert list(result["koryta_id"]) == ["node-real"]


def test_one_page_two_namesakes_gives_neither_of_them_the_id(ctx):
    """The hazard the other way round, and the one that bites on real data.

    Refusing where a person matches two pages is not enough: a page can be the
    only candidate for several *different* people. Against the 2026-08-29 export
    87 pages were, one of them reached by six Jerzy Kaczmareks born between 1943
    and 1968. Handing all six the same id would write six careers onto one page
    - a collapse, which is worse than the duplicate the id is here to prevent.
    """
    result = match_koryta(
        ctx,
        [
            krs_person("jerzy", "kaczmarek", "1943-01-01"),
            krs_person("jerzy", "kaczmarek", "1968-01-01"),
        ],
        [koryta_person("Jerzy Kaczmarek", "node-1")],
    )

    assert set(result["koryta_id"]) == {None}


def test_two_krs_rows_carrying_one_register_id_both_reach_the_page(ctx):
    """And the exemption that has to go with it.

    `create_people_table` used to group KRS people by name and birth year, so
    one register entry filed under two dates came out as two rows - 7 pages on
    the site were reached that way. It groups by the entry now and cannot, but
    two rows carrying one register id are still the same man, both belonging on
    his one page; refusing here, the way a shared name is refused, would strand
    him.
    """
    result = match_koryta(
        ctx,
        [
            krs_person("marcin", "adamczyk", "1970-01-01"),
            krs_person("marcin", "adamczyk", "1985-01-01"),
        ],
        [koryta_person("Marcin Adamczyk", "node-1", rejestrio_id="1")],
    )

    assert list(result["koryta_id"]) == ["node-1", "node-1"]


def test_a_person_pkw_has_twice_still_reaches_their_page(ctx):
    """The bug: Andrzej Szkicowski, entry 9000521, was never matched to his page.

    PKW has him as two records with no middle name, born 1954 and 1955, and
    KRS gives none either, so both stayed his candidates. The page match was
    made once per candidate, and the one page found twice read as two pages.
    """
    result = people_merged(
        ctx,
        pd.DataFrame([krs_person("andrzej", "szkicowski", "1954-11-28")]),
        pd.DataFrame(columns=WIKI_COLUMNS),
        pd.DataFrame(
            [
                pkw_person("andrzej", "szkicowski", 1954, years=("2010",)),
                pkw_person("andrzej", "szkicowski", 1955, years=("2014",)),
            ]
        ),
        pd.DataFrame(
            [koryta_person("Andrzej Szkicowski", "node-1", rejestrio_id="1")],
            columns=KORYTA_COLUMNS,
        ),
        pd.DataFrame(columns=["last_name", "teryt", "count"]),
        pd.DataFrame(columns=["first_name", "p"]),
    )

    assert list(result["koryta_id"]) == ["node-1"]


def site_pages(ctx, pages: pd.DataFrame) -> pd.DataFrame:
    """`PeopleKorytaMerged` over these `KorytaPeople` rows."""
    merged = PeopleKorytaMerged()
    merged.koryta_pipeline = SimpleNamespace(read_or_process=lambda ctx: pages)  # type: ignore[assignment]
    return merged.process(ctx).set_index("koryta_id")


def test_a_page_s_birth_date_is_carried_where_it_reads_as_one(ctx):
    """106 pages of the 2026-10-10 export store "", which is no date."""
    stored = {
        "full": "1974-09-05",
        "year": "1974",
        "blank": "",
        "typed": "27.06.1974",
        "none": None,
    }
    pages = pd.DataFrame(
        [
            {
                "id": key,
                "full_name": "Jan Kowalski",
                "rejestrIo": None,
                "birth_date": value,
            }
            for key, value in stored.items()
        ]
    )

    born = site_pages(ctx, pages)["birth_date"]

    assert {key: value for key, value in born.items() if isinstance(value, str)} == {
        "full": "1974-09-05",
        "year": "1974",
    }


def test_a_koryta_people_from_before_birth_dates_still_merges(ctx):
    pages = pd.DataFrame(
        [{"id": "node-1", "full_name": "Jan Kowalski", "rejestrIo": None}]
    )

    assert site_pages(ctx, pages)["birth_date"].isna().all()


def site_page(
    node_id: str,
    name: str,
    rejestr_io: str | None = None,
    merged_into: str | None = None,
) -> dict:
    """One person node as `KorytaPeople` stores it: a tombstone, where
    `merged_into` names the page it was merged into."""
    return {
        "id": node_id,
        "full_name": name,
        "rejestrIo": rejestr_io,
        "merged_into": merged_into,
        "birth_date": None,
    }


def match_site(ctx, krs: list[dict], pages: list[dict]) -> pd.DataFrame:
    """`match_koryta` over the pages as `KorytaPeople` stores them, read
    through `PeopleKorytaMerged` the way the night reads them."""
    koryta = site_pages(ctx, pd.DataFrame(pages)).reset_index()
    return match_koryta(ctx, krs, koryta.to_dict("records"))


def test_a_page_merged_away_leaves_its_entry_to_the_page_it_went_into(ctx):
    """The merge keeps the tombstone's link and carries it onto the survivor,
    so an entry whose page was merged reached two pages, and `koryta_match`
    gave it neither: on 2026-10-24 that was every such entry, 171 of 171.
    Andrzej Marcin Golimont's page, linking 383093, was merged into Andrzej
    Golimont's."""
    link = "https://rejestr.io/osoby/383093"
    result = match_site(
        ctx,
        [registered(krs_person("andrzej", "golimont", "1965-04-01"), "383093")],
        [
            site_page("tombstone", "Andrzej Marcin Golimont", link, "survivor"),
            site_page("survivor", "Andrzej Golimont", link),
        ],
    )

    assert list(result["koryta_id"]) == ["survivor"]


def test_a_page_merged_away_is_not_a_namesake_of_the_page_it_went_into(ctx):
    """Nor in the name tier. Marcin Kierwiński's page, linking no entry, was
    merged into Marcin Piotr Kierwiński's, which links none either, and entry
    1104298 fitted both by name: two pages, so neither."""
    result = match_site(
        ctx,
        [registered(krs_person("marcin", "kierwiński", "1976-08-22"), "1104298")],
        [
            site_page("tombstone", "Marcin Kierwiński", merged_into="survivor"),
            site_page("survivor", "Marcin Piotr Kierwiński"),
        ],
    )

    assert list(result["koryta_id"]) == ["survivor"]


def test_a_page_merged_away_lends_its_name_to_no_namesake(ctx):
    """Why a tombstone is left out rather than followed to its survivor.

    Witold Heronim Szkicownik's page linked no entry and was merged into Witold
    Szkicownik's, which links 9000531, and by its name it fits namesakes of his:
    9000532, born 1968, is one. Kept, the tombstone offered them itself.
    Followed, it would offer them the survivor - a page linking somebody
    else's entry, which the name tier offers nobody. Only the namesake is in
    the register here, so that the rule alone answers, and not the survivor's
    own entry making the name ambiguous.
    """
    result = match_site(
        ctx,
        [registered(krs_person("witold", "szkicownik", "1968-03-19"), "9000532")],
        [
            site_page("tombstone", "Witold Heronim Szkicownik", merged_into="survivor"),
            site_page(
                "survivor", "Witold Szkicownik", "https://rejestr.io/osoby/9000531"
            ),
        ],
    )

    assert list(result["koryta_id"]) == [None]


@pytest.mark.parametrize(
    "survivor",
    [("Anna Kowalska", "https://rejestr.io/osoby/200"), ("Anna Nowak", None)],
    ids=["links-another-entry", "links-none-under-another-name"],
)
def test_a_page_merged_away_keeps_the_entry_its_survivor_does_not_link(ctx, survivor):
    """Unless the survivor links the tombstone's entry, the tombstone is the
    one page that does, and it stays. The merge carries a link onto a survivor
    that has none but never over one it has, an admin may merge two pages
    linking two entries, and a survivor's own link can be edited away after
    the merge. Left out, entry 100 looked as if no page had it, and the name
    tier gave it the unlinked namesake's page. Kept, it reaches the tombstone,
    which the ingest follows to the survivor as it follows the entry's own
    link, and where the survivor links another entry it holds the payload."""
    name, survivor_link = survivor
    link = "https://rejestr.io/osoby/100"
    result = match_site(
        ctx,
        [registered(krs_person("anna", "kowalska", "1970-01-01"), "100")],
        [
            site_page("tombstone", "Anna Kowalska", link, "survivor"),
            site_page("survivor", name, survivor_link),
            site_page("namesake", "Anna Kowalska"),
        ],
    )

    assert list(result["koryta_id"]) == ["tombstone"]


@pytest.mark.parametrize(
    "merged_into",
    [{}, {"merged_into": float("nan")}],
    ids=["built-before-merges", "restored-with-no-merge"],
)
def test_a_koryta_people_with_no_merge_keeps_every_page(ctx, merged_into):
    """A `KorytaPeople` built before 2026-09-22 has no `merged_into`, and one
    restored where no page was merged reads the column back as NaN. Neither
    has a page to leave out."""
    page = {"id": "node-1", "full_name": "Jan Kowalski", "rejestrIo": None}

    pages = site_pages(ctx, pd.DataFrame([{**page, **merged_into}]))

    assert list(pages.index) == ["node-1"]


LATAWIECKI_1963 = {
    **krs_person("krzysztof", "latawiecki", "1963-04-22"),
    "rejestrio_id": ["9000501"],
}


def test_a_page_born_on_another_day_is_not_this_person_by_name(ctx):
    """Krzysztof Latawiecki's page, an MEP born 1974-09-05 with no register
    link, was the only page entry 9000501 - a Krzysztof Latawiecki born
    1963-04-22 - fitted by name, and the 2026-10-10 payload carried its id."""
    result = match_koryta(
        ctx,
        [LATAWIECKI_1963],
        [koryta_person("Krzysztof Latawiecki", "node-1", birth_date="1974-09-05")],
    )

    assert list(result["koryta_id"]) == [None]


def test_a_page_born_on_the_day_is_still_this_person_by_name(ctx):
    result = match_koryta(
        ctx,
        [LATAWIECKI_1963],
        [koryta_person("Krzysztof Latawiecki", "node-1", birth_date="1963-04-22")],
    )

    assert list(result["koryta_id"]) == ["node-1"]


@pytest.mark.parametrize("stored, matched", [("1974", None), ("1963", "node-1")])
def test_a_page_storing_only_a_year_is_held_to_the_year(ctx, stored, matched):
    result = match_koryta(
        ctx,
        [LATAWIECKI_1963],
        [koryta_person("Krzysztof Latawiecki", "node-1", birth_date=stored)],
    )

    assert list(result["koryta_id"]) == [matched]


def test_the_register_link_wins_over_a_birth_date_the_page_stores(ctx):
    """One entry is one human. Seven pages on 2026-10-10 link their entry and
    store another date - Jarosław Andrzej Marszałek's 1967-11-21 against the
    register's 1967-01-21 - and that is a reviewer's to fix, not a reason to
    lose the page."""
    result = match_koryta(
        ctx,
        [LATAWIECKI_1963],
        [
            koryta_person(
                "Krzysztof Latawiecki",
                "node-1",
                rejestrio_id="9000501",
                birth_date="1974",
            )
        ],
    )

    assert list(result["koryta_id"]) == ["node-1"]


def test_the_namesake_a_date_rules_out_leaves_the_page_to_the_other(ctx):
    """A page born on another day is not a candidate at all, so it no longer
    counts against the one namesake born on the page's day."""
    result = match_koryta(
        ctx,
        [
            krs_person("jerzy", "kaczmarek", "1943-01-01"),
            krs_person("jerzy", "kaczmarek", "1968-01-01"),
        ],
        [koryta_person("Jerzy Kaczmarek", "node-1", birth_date="1968-01-01")],
    )

    matched = result.dropna(subset=["koryta_id"])
    assert dict(zip(matched["birth_date"], matched["koryta_id"])) == {
        "1968-01-01": "node-1"
    }


# ------------------------------------------ two register entries, two people
# After krs-people-full-birth-date's tests. A PKW candidacy goes to everyone it
# fits, and the reviewers judge whose it is.
def registered(person: dict, rejestrio_id: str) -> dict:
    return {**person, "rejestrio_id": [rejestrio_id]}


JAN_FEBRUARY = registered(krs_person("jan", "nowak", "1970-02-08"), "7")
JAN_NOVEMBER = registered(krs_person("jan", "nowak", "1970-11-30"), "8")


@pytest.mark.parametrize("order", [1, -1])
def test_namesakes_born_the_same_year_are_both_kept_in_either_order(ctx, order):
    """It kept one row per name and birth year, so whichever the row order
    put second went missing, register entry and posts with it."""
    result = match_koryta(ctx, [JAN_FEBRUARY, JAN_NOVEMBER][::order], [])

    assert sorted(result["birth_date"]) == ["1970-02-08", "1970-11-30"]


def test_a_candidacy_two_namesakes_could_have_stood_for_goes_to_both(ctx):
    """PKW knows the year, give or take one; it cannot say which of the two stood.

    So both get it, and the reviewers judge on the page whose it is - rather
    than look it up again by hand for whichever of them it was.
    """
    february_1971 = registered(krs_person("jan", "nowak", "1971-02-08"), "8")
    result = match_pkw(
        ctx, [JAN_FEBRUARY, february_1971], [pkw_person("jan", "nowak", 1970)]
    )

    assert list(result["pkw_name"]) == ["jan nowak", "jan nowak"]


def test_a_namesake_silent_on_the_middle_name_gets_the_candidacy_too(ctx):
    """A middle name is weighed per person, not across people: Jan Adam agrees
    with the candidacy, and the Jan Nowak born in November, with no middle name
    on record, fits it as well."""
    adam = registered(krs_person("jan", "nowak", "1970-02-08", second="adam"), "7")
    result = match_pkw(
        ctx, [adam, JAN_NOVEMBER], [pkw_person("jan", "nowak", 1970, second="adam")]
    ).set_index("birth_date")

    assert result.loc["1970-02-08", "pkw_name"] == "jan adam nowak"
    assert result.loc["1970-11-30", "pkw_name"] == "jan adam nowak"


def test_every_person_gets_every_candidacy_that_fits_them(ctx):
    """Jan Piotr, born 1971, fits both silent records, born 1970 and 1972, and
    gets both; Jan Adam, born 1970, is two years off the second, and gets the
    first only."""
    adam = registered(krs_person("jan", "nowak", "1970-02-08", second="adam"), "7")
    piotr = registered(krs_person("jan", "nowak", "1971-03-01", second="piotr"), "8")
    result = match_pkw(
        ctx,
        [adam, piotr],
        [
            pkw_person("jan", "nowak", 1970, years=("2018",)),
            pkw_person("jan", "nowak", 1972, years=("2024",)),
        ],
    ).set_index("birth_date")

    assert list(result.loc["1970-02-08", "pkw_records"]) == ["jan nowak 1970"]
    assert list(result.loc["1971-03-01", "pkw_records"]) == [
        "jan nowak 1970",
        "jan nowak 1972",
    ]


def test_namesakes_born_the_same_day_are_both_kept_whatever_they_score(ctx):
    """Only one of them matches the candidacy; that must not cost the other his row."""
    robert = registered(krs_person("janusz", "kowalczyk", "1962-06-03", "robert"), "1")
    piotr = registered(krs_person("janusz", "kowalczyk", "1962-06-03", "piotr"), "2")
    result = match_pkw(
        ctx, [robert, piotr], [pkw_person("janusz", "kowalczyk", 1962, second="robert")]
    )

    assert sorted(i for ids in result["rejestrio_id"] for i in ids) == ["1", "2"]
    assert list(result["pkw_name"].dropna()) == ["janusz robert kowalczyk"]


def test_a_year_only_biography_two_namesakes_fit_is_neither_of_theirs(ctx):
    """The same for Wikipedia: "ur. 1970" fits both Jan Nowaks, so neither."""
    result = match(
        ctx, [JAN_FEBRUARY, JAN_NOVEMBER], [article("Jan Nowak", "1970-00-00")]
    )

    assert result["wiki_name"].isna().all()


# ---------------------------------------------------------- double surnames
def test_a_double_surname_written_with_a_space_finds_pkws_hyphen(ctx):
    """The bug: Władysław Kosiniak-Kamysz's page had none of his Sejm seats.

    The register keeps a double surname as two parts, which rejestr.io prints
    with a space between them and PKW with a hyphen: "kosiniak kamysz" against
    "kosiniak-kamysz". Compared as written, 52 of the 6,000 register people
    with a space in the surname had any PKW record on 2026-10-10.
    """
    result = match_pkw(
        ctx,
        [krs_person("władysław", "kosiniak kamysz", "1981-08-10")],
        [
            pkw_person(
                "władysław",
                "kosiniak-kamysz",
                1981,
                second="marcin",
                years=("2019", "2023"),
            )
        ],
    )

    assert candidacy_years(result) == ["2019", "2023"]


def test_a_hyphen_with_spaces_round_it_is_the_same_surname(ctx):
    """Either source types one now and then, the register and PKW's lists
    alike."""
    result = match_pkw(
        ctx,
        [krs_person("iwona", "wzorna - próbna", "1970-05-05")],
        [pkw_person("iwona", "wzorna-próbna", 1970)],
    )

    assert candidacy_years(result) == ["2024"]


def test_folding_the_separator_joins_nothing_else(ctx):
    """A Kosiniak and a Kamysz are other people, and so is a Kosiniak-Kamysz
    born two years later."""
    result = match_pkw(
        ctx,
        [krs_person("władysław", "kosiniak kamysz", "1981-08-10")],
        [
            pkw_person("władysław", "kosiniak", 1981, years=("2010",)),
            pkw_person("władysław", "kamysz", 1981, years=("2014",)),
            pkw_person("władysław", "kosiniakkamysz", 1981, years=("2018",)),
            pkw_person("władysław", "kosiniak-kamysz", 1983, years=("2024",)),
        ],
    )

    assert candidacy_years(result) == []


def test_a_double_surname_written_with_a_space_finds_its_biography(ctx):
    """Wikipedia writes the hyphen too, and none of the 6,000 had an article."""
    result = match(
        ctx,
        [krs_person("władysław", "kosiniak kamysz", "1981-08-10")],
        [article("Władysław Marcin Kosiniak-Kamysz", "1981-08-10")],
    )

    assert list(result["wiki_name"]) == ["Władysław Marcin Kosiniak-Kamysz"]
    # The surname as the article writes it, which the payload takes the hyphen
    # from (`payloads.person.hyphenate_surname`).
    assert list(result["wiki_last_name"]) == ["kosiniak-kamysz"]


def test_every_matched_record_s_surname_is_carried_for_the_payload(ctx):
    """`pkw_last_names`: the surnames of all the records attached, not only
    the one that names the person, so a hyphen in any of them reaches the
    payload whichever record ranked first."""
    result = match_pkw(
        ctx,
        [krs_person("iwona", "wzorna próbna", "1970-05-05")],
        [
            pkw_person("iwona", "wzorna próbna", 1970, years=("2018",)),
            pkw_person("iwona", "wzorna - próbna", 1970, years=("2024",)),
        ],
    )

    assert candidacy_years(result) == ["2018", "2024"]
    assert list(result["pkw_last_names"].iloc[0]) == [
        "wzorna - próbna",
        "wzorna próbna",
    ]


# ------------------------------------------------- which spelling names the row
def spelled(first: str, last: str, birth_date: str, second: str, *names: str) -> dict:
    """A KRS person whose register entries spell them as `names`, in that order."""
    return {
        **krs_person(first, last, birth_date, second=second),
        "full_name": list(names),
    }


def test_a_namesake_spelled_two_ways_keeps_his_row(ctx):
    """The bug: Tomasz Marcin Atrapczyk, born 1973-03-18, was a row one night and
    gone the next.

    His entries read "Tomasz Atrapczyk" and "Tomasz Marcin Atrapczyk", and `krs_name`
    was whichever of the two duckdb listed first. As "Tomasz Atrapczyk" he shared
    a name and a birth year with a sportsman born that November, and
    `unique_krs` keeps one row per name and year.
    """
    result = match_koryta(
        ctx,
        [
            spelled(
                "tomasz",
                "atrapczyk",
                "1973-03-18",
                "marcin",
                "Tomasz Atrapczyk",
                "Tomasz Marcin Atrapczyk",
            ),
            spelled("tomasz", "atrapczyk", "1973-11-09", "wacław", "Tomasz Atrapczyk"),
        ],
        [],
    )

    assert sorted(result["krs_name"]) == ["Tomasz Atrapczyk", "Tomasz Marcin Atrapczyk"]


def test_the_name_is_the_spelling_the_row_was_matched_by(ctx):
    """Marcin Makietański's entries are typed with Polish letters and without.

    `create_people_table` gives his register id the spelling with them, and
    PKW is matched against that - so the row's name has to be that one too,
    not the copy typed without them that happened to be listed first.
    """
    result = match_pkw(
        ctx,
        [
            spelled(
                "marcin",
                "makietański",
                "1978-02-23",
                "jerzy",
                "Marcin Makietanski",
                "Marcin Makietański",
            )
        ],
        [pkw_person("marcin", "makietański", 1978, second="jerzy")],
    )

    assert list(result["krs_name"]) == ["Marcin Makietański"]
    assert candidacy_years(result) == ["2024"]


@pytest.mark.parametrize(
    "names",
    list(
        itertools.permutations(
            ["Andrzej Atrapczyk", "ANDRZEJ JAN ATRAPCZYK", "Andrzej Jan Atrapczyk"]
        )
    ),
)
def test_the_spelling_does_not_depend_on_the_order_it_comes_in(names):
    """The middle name, then not shouting - whichever order duckdb lists them."""
    assert (
        preferred_spelling(list(names), "andrzej", "jan", "atrapczyk")
        == "Andrzej Jan Atrapczyk"
    )


def test_a_person_with_no_spelling_has_no_name():
    assert preferred_spelling(None, "jan", None, "nowak") is None
    assert preferred_spelling([None, " "], "jan", None, "nowak") is None


# ---------------------------------------- the surname count, however it is read
WIKI_COLUMNS = [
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


def surname_count(teryt) -> pd.DataFrame:
    """How many people bear "kucza" in one voivodeship, as `NamesCountByRegion`."""
    return pd.DataFrame([{"last_name": "kucza", "count": 16.0, "teryt": teryt}])


def match_region(ctx, voivodeships: list[str], names: pd.DataFrame) -> pd.DataFrame:
    """Run the merge over one KRS person, their candidacy and a surname count."""
    candidate = {**pkw_person("jan", "kucza", 1950), "teryt_wojewodztwo": voivodeships}
    return people_merged(
        ctx,
        pd.DataFrame([krs_person("jan", "kucza", "1950-05-01")]),
        pd.DataFrame(columns=WIKI_COLUMNS),
        pd.DataFrame([candidate]),
        no_koryta(),
        names,
        pd.DataFrame([{"first_name": "jan", "p": 0.01}]),
    )


@pytest.mark.parametrize(
    "teryt",
    [
        pytest.param("02", id="as-written"),
        pytest.param(2, id="restored-unpinned"),
        pytest.param("2", id="read-back-after-that-restore"),
    ],
)
def test_the_regional_surname_count_joins_however_the_code_was_read(ctx, teryt):
    """`NamesCountByRegion`'s codes have reached the merge in all three shapes.

    Built, or read through its pin, they are "02". A restore made before the
    pin re-inferred them as integers and wrote those back to disk, so every
    later read of that file gave "2" - which, as text, found no surname count
    in the four voivodeships with a leading zero. One person, priced the same
    all three ways.
    """
    result = match_region(ctx, ["02"], surname_count(teryt))

    assert result["unique_chance"].iloc[0] == pytest.approx(
        unique_probability(0.01, None, False, 16.0)
    )


def test_a_candidacy_with_no_voivodeship_does_not_stop_the_merge(ctx):
    """The crash: "Could not convert string '' to INT64".

    PKW records no voivodeship for 13,343 candidates, most of them on the Sejm
    lists of 1991, 1993 and 1997. With the surname counts restored as integers,
    DuckDB cast PKW's text codes to compare them, and `koryta_scrape_krs_free`
    ended at the first empty one. No voivodeship is no regional count: the
    national default.
    """
    result = match_region(ctx, [""], surname_count(2))

    assert candidacy_years(result) == ["2024"]
    assert result["unique_chance"].iloc[0] == pytest.approx(
        unique_probability(0.01, None, False, None)
    )


class SharedCacheOnly(MockIO):
    """A checkout with nothing on disk and every output in the shared cache.

    Where a fresh workspace, CI or a Cloud Run container starts. A backup is
    read through `FromBytesIO`, as a real restore reads it, and whatever the
    run would write - locally or back to the cache - is kept here instead.
    """

    def __init__(self, backups: dict[str, pd.DataFrame]):
        self.backups = {}
        for filename, frame in backups.items():
            buffer = io.BytesIO()
            frame.to_json(buffer, orient="records", lines=True)
            self.backups[filename] = buffer.getvalue()
        self.written: dict[str, str] = {}
        self.dumper = SimpleNamespace(dump_pandas=lambda: None)

    def read_data(self, fs):
        if isinstance(fs, VersionedBackup) and fs.filename in self.backups:
            return FromBytesIO(io.BytesIO(self.backups[fs.filename]), fs.filename)
        raise FileNotFoundError(fs)

    def get_mtime(self, fs):
        return None

    def write_file(self, fs, content):
        buffer = io.BytesIO()
        content(buffer)
        self.written[fs.filename] = buffer.getvalue().decode()


LINKED = koryta_person("Anna Maria Kowalska", "node-1", rejestrio_id="11")
UNLINKED = koryta_person("Halina Czapla", "node-2")


@pytest.mark.parametrize(
    "pages",
    [
        pytest.param([LINKED, UNLINKED], id="as-the-site-is"),
        pytest.param([LINKED], id="every-page-linked"),
        # Backed up before the pages' birth dates were carried, 2026-10-10.
        pytest.param(
            [
                {k: v for k, v in page.items() if k != "birth_date"}
                for page in (LINKED, UNLINKED)
            ],
            id="backup-without-birth-dates",
        ),
    ],
)
def test_a_cold_run_restores_what_the_merge_reads_and_still_merges(
    ctx, monkeypatch, pages
):
    """`koryta_scrape_krs_free`'s crash, end to end.

    Rebuilding PeopleMerged where none of its inputs is on disk restores all
    seven from the shared cache. The surname counts came back with integer codes
    and the merge died on the first candidate with no voivodeship. The site's
    register ids come back as text only while some page has none; once every
    page is linked they would have come back as integers too.
    """
    monkeypatch.setenv("DISABLE_BACKUP", "0")
    kowalska = krs_person("anna", "kowalska", "1962-01-01", second="maria")
    kucza = krs_person("jan", "kucza", "1950-05-01")
    shared = SharedCacheOnly(
        {
            "people_krs_merged": pd.DataFrame(
                [
                    {**kowalska, "rejestrio_id": ["11"]},
                    {**kucza, "rejestrio_id": ["12"]},
                ]
            ),
            "people_wiki_merged": people_wiki_merged(
                ctx, pd.DataFrame([article("Piotr Nibylak", "1959-03-02")])
            ),
            "people_pkw_merged": pd.DataFrame(
                [
                    {
                        **pkw_person("anna", "kowalska", 1962, second="maria"),
                        "teryt_wojewodztwo": ["02"],
                    },
                    {**pkw_person("jan", "kucza", 1950), "teryt_wojewodztwo": [""]},
                ]
            ),
            "people_koryta_merged": pd.DataFrame(pages),
            "names_count_by_region": pd.DataFrame(
                [
                    {"last_name": "kowalska", "count": 2079.0, "teryt": "02"},
                    {"last_name": "kucza", "count": 16.0, "teryt": "32"},
                ]
            ),
            "first_name_freq": pd.DataFrame(
                [
                    {"first_name": "anna", "count": 200, "p": 0.02},
                    {"first_name": "jan", "count": 100, "p": 0.01},
                    {"first_name": "maria", "count": 300, "p": 0.03},
                ]
            ),
            f"removed_candidacies_{CURRENT_DATE}": pd.DataFrame(
                [removed("another-page", "0401", "2024")]
            ),
        }
    )
    cold = Context(
        io=shared,
        rejestr_io=MockRejestrIO(),
        con=duckdb.connect(),
        utils=MockUtils(),
        web=MockWeb(),
        nlp=MockNLP(),
        refresh_policy=ProcessPolicy({"PeopleMerged"}),
    )

    merged = PeopleMerged().read_or_process(cold).set_index("krs_name")

    assert merged.loc["anna kowalska", "unique_chance"] == pytest.approx(
        unique_probability(0.02, 0.03, True, 2079.0)
    )
    assert merged.loc["anna kowalska", "koryta_id"] == "node-1"
    assert merged.loc["jan kucza", "unique_chance"] == pytest.approx(
        unique_probability(0.01, None, False, None)
    )
    # The restore writes the counts back to disk as the cache holds them.
    restored = shared.written["names_count_by_region/names_count_by_region.jsonl"]
    assert '"teryt":"02"' in restored


def pkw_in(
    first: str, last: str, birth_year: int, powiat: str, years=("2024",)
) -> dict:
    """One PKW record standing in `powiat`, as `pkw_person` but placed."""
    person = pkw_person(first, last, birth_year, years=years)
    for election in person["elections"]:
        election.update(
            teryt_candidacy_wojewodztwo=powiat[:2],
            teryt_candidacy_powiat=powiat,
            teryt_wojewodztwo=[powiat[:2]],
            teryt_powiat=[powiat],
        )
    person["teryt_wojewodztwo"] = [powiat[:2]]
    person["teryt_powiat"] = [powiat]
    return person


def removed(koryta_id: str, teryt: str, year: str, kind: str | None = "local"):
    """A candidacy taken off a page as somebody else's
    (`KorytaRemovedCandidacies`)."""
    return {
        "koryta_id": koryta_id,
        "teryt": teryt,
        "year": year,
        "kind": kind,
        "reason": "Imiennik. Oświadczenie majątkowe tej osoby jest z innego miejsca.",
    }


def match_with_page(
    ctx, krs: list[dict], pkw: list[dict], pages: list[dict], removals: list[dict]
) -> pd.DataFrame:
    """`match_pkw` with pages on the site and candidacies taken off them."""
    return people_merged(
        ctx,
        pd.DataFrame(krs),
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
        pd.DataFrame(pkw),
        pd.DataFrame(pages, columns=KORYTA_COLUMNS),
        pd.DataFrame(columns=["last_name", "teryt", "count"]),
        pd.DataFrame(columns=["first_name", "p"]),
        pd.DataFrame(removals),
    )


def candidacy_places(result: pd.DataFrame, krs_row: int = 0) -> list[str]:
    elections = result["elections"].iloc[krs_row]
    if elections is None or elections is pd.NA:
        return []
    return sorted(str(e["teryt_candidacy_powiat"]) for e in elections)


def test_a_candidacy_taken_off_the_page_takes_its_record_off_the_person(ctx):
    """Anna Kowalska's declaration is from powiat strzeliński; a namesake's
    2024 run in powiat aleksandrowski came off her page. The namesake's
    record stops being hers, so the night sends her neither the run nor its
    committee's party again (decision on 2026-11-22)."""
    result = match_with_page(
        ctx,
        [krs_person("anna", "kowalska", "1979-07-15")],
        [
            pkw_in("anna", "kowalska", 1979, "0217"),
            pkw_in("anna", "kowalska", 1979, "0401"),
        ],
        [koryta_person("Anna Kowalska", "kowalska", rejestrio_id="1")],
        [removed("kowalska", "0401", "2024")],
    )

    assert candidacy_places(result) == ["0217"]


def test_a_removal_leaves_the_record_with_everybody_else_it_fits(ctx):
    """One record is one human, but which one is for each page to say: the
    other Anna Kowalska, born the same year, keeps the run her namesake's page
    took off."""
    other = krs_person("anna", "kowalska", "1979-03-01")
    other["rejestrio_id"] = ["2"]
    result = match_with_page(
        ctx,
        [krs_person("anna", "kowalska", "1979-07-15"), other],
        [
            pkw_in("anna", "kowalska", 1979, "0217"),
            pkw_in("anna", "kowalska", 1979, "0401"),
        ],
        [koryta_person("Anna Kowalska", "kowalska", rejestrio_id="1")],
        [removed("kowalska", "0401", "2024")],
    )

    by_entry = {
        tuple(row["rejestrio_id"]): sorted(
            str(e["teryt_candidacy_powiat"]) for e in row["elections"]
        )
        for _, row in result.iterrows()
    }
    assert by_entry == {("1",): ["0217"], ("2",): ["0217", "0401"]}


@pytest.mark.parametrize(
    "removal",
    [
        pytest.param(removed("kowalska", "0401", "2018"), id="another-year"),
        pytest.param(removed("kowalska", "1465", "2024"), id="another-place"),
        pytest.param(
            removed("kowalska", "0401", "2024", kind="european"),
            id="another-election",
        ),
        pytest.param(removed("another-page", "0401", "2024"), id="another-page"),
    ],
)
def test_a_removal_elsewhere_or_in_another_year_takes_nothing_off(ctx, removal):
    result = match_with_page(
        ctx,
        [krs_person("anna", "kowalska", "1979-07-15")],
        [
            pkw_in("anna", "kowalska", 1979, "0217"),
            pkw_in("anna", "kowalska", 1979, "0401"),
        ],
        [koryta_person("Anna Kowalska", "kowalska", rejestrio_id="1")],
        [removal],
    )

    assert candidacy_places(result) == ["0217", "0401"]


def test_a_removal_with_no_office_matches_any_election_of_its_year(ctx):
    result = match_with_page(
        ctx,
        [krs_person("anna", "kowalska", "1979-07-15")],
        [
            pkw_in("anna", "kowalska", 1979, "0217"),
            pkw_in("anna", "kowalska", 1979, "0401"),
        ],
        [koryta_person("Anna Kowalska", "kowalska", rejestrio_id="1")],
        [removed("kowalska", "0401", "2024", kind=None)],
    )

    assert candidacy_places(result) == ["0217"]


def test_a_removal_keeps_the_record_s_runs_where_the_person_stood(ctx):
    """PKW's national runs are undated, so namesakes' Sejm and Senate runs
    pool into one record: Marek Szpargański's Sejm runs in pomorskie and a
    namesake's Senate run in śląskie. Taking the Senate run off his page takes
    that place's runs off him, not his own."""
    pooled = pkw_in("marek", "szpargański", 1973, "22", years=("2005", "2011"))
    senate = dict(pooled["elections"][1])
    senate.update(
        teryt_candidacy_wojewodztwo="24",
        teryt_candidacy_powiat="24",
        teryt_wojewodztwo=["24"],
        teryt_powiat=["24"],
        election_type="senatu",
    )
    for run in pooled["elections"]:
        run["election_type"] = "sejmu"
    pooled["elections"].append(senate)
    result = match_with_page(
        ctx,
        [krs_person("marek", "szpargański", "1973-04-19")],
        [pooled],
        [koryta_person("Marek Szpargański", "szparganski", rejestrio_id="1")],
        [removed("szparganski", "24", "2011", kind="parliament")],
    )

    assert sorted(
        (str(e["teryt_candidacy_powiat"]), str(e["election_year"]))
        for e in result["elections"].iloc[0]
    ) == [("22", "2005"), ("22", "2011")]


def test_a_sejmik_run_is_matched_where_the_payload_files_it(ctx):
    """PKW gives a sejmik run the powiat code „XX00”, which the payload files
    under the województwo."""
    sejmik = pkw_in("anna", "kowalska", 1979, "0400")
    result = match_with_page(
        ctx,
        [krs_person("anna", "kowalska", "1979-07-15")],
        [pkw_in("anna", "kowalska", 1979, "0217"), sejmik],
        [koryta_person("Anna Kowalska", "kowalska", rejestrio_id="1")],
        [removed("kowalska", "04", "2024")],
    )

    assert candidacy_places(result) == ["0217"]
