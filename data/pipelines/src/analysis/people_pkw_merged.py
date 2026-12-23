from collections.abc import Iterable, Mapping

import pandas as pd

from analysis.utils.tables import create_people_table
from entities.kbw import UNKNOWN_END_REASON
from scrapers.kbw.changes import KbwMandateChanges
from scrapers.kbw.researched_ends import ENDED_SEATS, Ended
from scrapers.kbw.text import fold
from scrapers.pkw.process import PeoplePKW
from scrapers.stores import Context, Pipeline


class PeoplePKWMerged(Pipeline):
    filename = "people_pkw_merged"
    pkw_pipeline: PeoplePKW
    mandates: KbwMandateChanges

    def process(self, ctx: Context):
        pkw = self.pkw_pipeline.read_or_process(ctx)
        changes = mandate_changes(pkw, self.mandates.read_or_process(ctx))
        return people_pkw_merged(ctx, pkw, changes)


#: What KBW says of a candidacy's seat, as the merge carries it.
MANDATE_COLUMNS = ("mandate_end", "end_reason", "seat_from")
_CANDIDACY = ["pkw_name", "_type", "_year", "_teryt", "office", "_party"]
#: The columns of PeoplePKW those are read off.
_RUN = [
    "pkw_name",
    "election_type",
    "election_year",
    "teryt_candidacy",
    "office",
    "party",
]
#: PKW's word for the elections whose candidacies it writes no office of.
_NATIONAL = {"Sejm": "sejmu", "Senat": "senatu"}


def _keyed(frame: pd.DataFrame) -> pd.DataFrame:
    """The frame with the columns a PeoplePKW candidacy is told apart by, in
    one spelling: a jsonl round trip makes a TERYT code an int, a year a str.
    KBW's changes, which say no kind of election, are all of local seats."""
    kinds = frame.get("election_type", pd.Series(None, frame.index, dtype=object))
    teryt = frame["teryt_candidacy"].astype("string").fillna("")
    return frame.assign(
        _type=kinds.fillna("samorządu"),
        _year=frame["election_year"].astype(str),
        _teryt=teryt.str.split(".").str[0].str.zfill(6),
        _party=frame["party"].fillna("").astype(str),
    )


def researched_ends(
    pkw: pd.DataFrame, seats: Mapping[tuple[str, int], Iterable[Ended]] = ENDED_SEATS
) -> pd.DataFrame:
    """The ends looked up by hand (`scrapers.kbw.researched_ends`), told as KBW's
    are: each of the one candidacy won under its name for its office at its vote.
    One that fits none, or two people's, is left out."""
    won = _keyed(pkw[pkw["candidacy_success"].astype(str).str.upper() == "TRUE"])
    rows, unplaced = [], []
    for (office, year), ends in seats.items():
        kind = _NATIONAL.get(office)
        for_office = won["_type"] == kind if kind else won["office"] == office
        runs = won[for_office & (won["_year"] == str(year))]
        names = [
            " ".join([*fold(first).split()[:1], fold(last)])
            for first, last in zip(runs["first_name"], runs["last_name"])
        ]
        for end in ends:
            fits = runs[[name == fold(end.name) for name in names]]
            if end.teryt:
                fits = fits[fits["_teryt"] == end.teryt]
            fits = fits.drop_duplicates(_CANDIDACY)
            if len(fits) == 1:
                [run] = fits[_RUN].to_dict("records")
                rows.append(
                    {**run, "role": "ended", "day": end.day, "reason": end.reason}
                )
            else:
                unplaced.append(f"{end.name}, {office} {year}: {len(fits)}")
    if unplaced:
        print("Researched ends that fit no one candidacy:", "; ".join(unplaced))
    return pd.DataFrame(rows, columns=[*_RUN, "role", "day", "reason"])


def mandate_changes(pkw: pd.DataFrame, kbw: pd.DataFrame) -> pd.DataFrame:
    """What was looked up by hand (`researched_ends`), then what KBW says: a
    candidacy keeps the first end it is given."""
    return pd.concat([researched_ends(pkw), kbw], ignore_index=True)


def with_mandate_changes(
    pkw: pd.DataFrame, changes: pd.DataFrame | None
) -> pd.DataFrame:
    """Each candidacy with the day its seat ended and why, or the day its
    candidate took a seat over (`scrapers.kbw`), by the first change that says
    it. An end nothing dates has its reason alone, `UNKNOWN_END_REASON` where
    there is none either; a seat taken over on a day nobody gives has nothing."""
    if changes is None or changes.empty:
        return pkw.assign(**{column: None for column in MANDATE_COLUMNS})
    keyed = _keyed(changes)
    ended = keyed[keyed["role"] == "ended"].rename(
        columns={"day": "mandate_end", "reason": "end_reason"}
    )[[*_CANDIDACY, "mandate_end", "end_reason"]]
    said = ended["mandate_end"].notna() | ended["end_reason"].notna()
    ended["end_reason"] = ended["end_reason"].where(said, UNKNOWN_END_REASON)
    dated = keyed[keyed["day"].notna()]
    took_over = dated[dated["role"] == "took_over"].rename(
        columns={"day": "seat_from"}
    )[[*_CANDIDACY, "seat_from"]]
    merged = (
        _keyed(pkw)
        .merge(ended.drop_duplicates(_CANDIDACY), on=_CANDIDACY, how="left")
        .merge(took_over.drop_duplicates(_CANDIDACY), on=_CANDIDACY, how="left")
    )
    for column in MANDATE_COLUMNS:
        # None, not NaN, where KBW says nothing: SQL reads a NaN as a value.
        merged[column] = (
            merged[column].astype(object).where(merged[column].notna(), None)
        )
    return merged.drop(columns=["_type", "_year", "_teryt", "_party"])


#: What the merge carries of each candidacy.
CANDIDACY_FIELDS = (
    "party",
    "election_year",
    "election_type",
    "teryt_candidacy_wojewodztwo",
    "teryt_candidacy_powiat",
    "teryt_living_wojewodztwo",
    "teryt_living_powiat",
    "teryt_wojewodztwo",
    "teryt_powiat",
    "candidacy_success",
    "office",
    "party_member",
    "supported_by",
    *MANDATE_COLUMNS,
)


def candidacy_rows(con, pkw_data, changes: pd.DataFrame | None = None):  # noqa: F841
    """Fills `people_pkw_merged_raw`: a row for each candidacy, whatever its
    rounds (`fold_rounds`), with its candidate's names in lower case, the
    `birth_year` its own age gives and `CANDIDACY_FIELDS`."""
    pkw_data = with_mandate_changes(pkw_data, changes)
    if "office" not in pkw_data.columns:
        # A `person_pkw` built before it had the column: every office unknown,
        # so every local candidacy stays „Samorząd” and nothing is folded.
        pkw_data = pkw_data.assign(office=None)
    for statement in ("party_member", "supported_by"):
        if statement not in pkw_data.columns:
            # One built before PKW's backing column was read: nobody backed,
            # and nobody said what party they belong to.
            pkw_data = pkw_data.assign(**{statement: None})

    con.execute(
        """
    CREATE OR REPLACE TABLE people_pkw_merged_raw AS
    SELECT
        lower(first_name) as first_name,
        lower(last_name) as last_name,
        lower(middle_name) as second_name,
        -- Where the candidacy was, and where the candidate lived, which
        -- are not the same question and used to be answered by the same
        -- unordered list. `list_distinct` drops NULLs and reorders what is
        -- left, so for anybody whose home powiat differs from the one they
        -- stood in - and PKW does not always record the first - the
        -- residence could come out in front, and everything downstream
        -- takes element one.
        teryt_candidacy[:2] as teryt_candidacy_wojewodztwo,
        teryt_candidacy[:4] as teryt_candidacy_powiat,
        teryt_living[:2] as teryt_living_wojewodztwo,
        teryt_living[:4] as teryt_living_powiat,
        -- Everywhere the person is connected to, candidacy first.
        -- `list_filter` keeps the order `list_distinct` did not.
        list_filter([
            teryt_candidacy[:2],
            teryt_living[:2],
        ], x -> x IS NOT NULL) as teryt_wojewodztwo,
        list_filter([
            teryt_candidacy[:4],
            teryt_living[:4],
        ], x -> x IS NOT NULL) as teryt_powiat,
        birth_year,
        pkw_name as full_name,
        party,
        election_year,
        election_type,
        candidacy_success,
        CAST(office AS VARCHAR) AS office,
        -- What the candidate said of their own party, and who backed them:
        -- `scrapers.pkw.affiliations` reads parties off both.
        CAST(party_member AS VARCHAR) AS party_member,
        CAST(supported_by AS VARCHAR) AS supported_by,
        CAST(mandate_end AS VARCHAR) AS mandate_end,
        CAST(end_reason AS VARCHAR) AS end_reason,
        CAST(seat_from AS VARCHAR) AS seat_from,
    FROM pkw_data
    WHERE first_name IS NOT NULL AND last_name IS NOT NULL
    """
    )
    fold_rounds(con)


def people_pkw_merged(ctx: Context, pkw_data, changes: pd.DataFrame | None = None):  # noqa: F841
    con = ctx.con
    candidacy_rows(con, pkw_data, changes)

    row_num = len(con.sql("select * from people_pkw_merged_raw").df())
    print(f"people_pkw_merged_raw has {row_num} rows")

    create_people_table(
        con,
        "people_pkw_merged",
        to_list=["full_name"],
        flatten_list=["teryt_wojewodztwo", "teryt_powiat"],
        elections={field: field for field in CANDIDACY_FIELDS},
    )

    split_records_by_place(con)

    return con.sql("select * from people_pkw_merged").df()


def fold_rounds(con):
    """One row per candidacy where the office is known, whatever the rounds.

    The 2002, 2006 and 2010 mayoral files list a candidate once per round, and
    the rows differ only in the result: a first-round `2` for whoever went
    through, then the second round's verdict. Folded into the elections by
    `list_distinct` they stayed two candidacies wherever the run-off was won -
    a loss and a win for one race. A person stands for one office once per
    election, so rows that agree on everything but the result are one
    candidacy, won if any of its rows says so.

    Rows with no office are left as they are: a council run and a mayoral run
    in one town are just as alike without one, and they are two candidacies.
    """
    con.execute(
        """
    CREATE OR REPLACE TABLE people_pkw_merged_raw AS
    SELECT * FROM people_pkw_merged_raw WHERE office IS NULL
    UNION ALL BY NAME
    SELECT
        * EXCLUDE (candidacy_success, party_member, supported_by),
        CASE
            WHEN bool_or(candidacy_success = 'TRUE') THEN 'TRUE'
            WHEN bool_or(candidacy_success = 'FALSE') THEN 'FALSE'
        END AS candidacy_success,
        -- Whatever a round's row says: a statement written on one round's
        -- row only must not keep the two rounds apart.
        max(party_member) AS party_member,
        max(supported_by) AS supported_by,
    FROM people_pkw_merged_raw
    WHERE office IS NOT NULL
    GROUP BY ALL
    """
    )


def split_records_by_place(con):
    """Split a PKW record that stands in two places at once, one record per place.

    Namesakes of the same age are merged on purpose: somebody who filed as
    "Donald Tusk" in one election and "Donald Franciszek Tusk" in the next is
    one person, and `create_people_table` joins the two records to say so. It
    cannot tell that apart from two different people who share a name and a
    birth year, and some records give themselves away by standing in two
    places at once - Tomasz Wojciech Krasowski in both Warszawa and powiat
    sokólski, in 2010, 2014, 2018 and 2024; Andrzej Jankowski in Ostrów
    Wielkopolski and in Leszno in 2010, which is the "wiele osób na raz zostało
    połączonych" note on his page.

    Such a record used to have its candidacies emptied, and the emptying took
    whole careers with it. PKW's Sejm, Senate and European lists since 2001
    carry no age, so a name whose dated holders are more than a year apart
    pools all its national runs into one undated record, and one namesake's
    run emptied it: Anna Paluch, a PiS MP, had none of her Sejm wins in okręg
    14 from 2005 to 2019, because a namesake from Koprzywnica stood in okręg 33
    in 2023. On the 2026-10-10 inputs that was 18,980 records, and 30,820
    candidacies of 4,187 register people - 400 Sejm wins among them. Szymon,
    2026-10-11: split them by place instead.

    Each part keeps the record's name, middle name and birth year, so it fits
    exactly the people the whole record did, and attaches the way any record
    does: to every person nothing contradicts. Which part is whose is the
    reviewers' to judge, as for any record two people fit. The runs that
    clashed reach people the way every ingested candidacy does - as an edge
    the ingest stores unpublished, which only a reviewer puts live - and name
    no party for them (`parties_from_candidacies`), since a page's parties go
    live with the page.

    A part is a województwo. 16,342 of the 18,980 records clash only between
    two of them, and a województwo keeps together what one career there looks
    like: a gmina council, the powiat's, the sejmik above them, a Sejm run in
    the region's okręg - none of which contradicts the others. Where two
    powiats of one województwo clash, as Ostrów Wielkopolski and Leszno do
    (2,638 records), that województwo is split by powiat instead, and its runs
    for the whole region - sejmik, Sejm, Senate - make a part of their own, as
    no powiat has a better claim to them than another. A run with no place -
    the European lists of 2009, 2014 and 2024, the Sejm lists of the 1990s,
    some Senate ones - is a part of its own too: it contradicts no other part and
    nothing says which it goes with, and copied into every part one candidacy
    would become several, each to be judged on its own.

    One office per election is the rule being applied, so candidacies are only
    compared within the same year *and* the same kind of election - a
    europarliament seat and a gmina council seat in 2024 are two different
    contests. A województwo code is not a contradiction with a powiat inside
    it: standing for the sejmik and for a local council in the same region is
    an ordinary thing to do, and the two are recorded at different depths.

    `elections_ambiguous` marks a part of a record that was split.
    """
    con.execute(
        """
    CREATE OR REPLACE TABLE people_pkw_places AS
    WITH candidacies AS (
        SELECT
            person_row,
            ord,
            e,
            coalesce(e.teryt_candidacy_powiat, e.teryt_powiat[1]) AS teryt
        FROM (
            SELECT
                rowid AS person_row,
                unnest(elections) AS e,
                generate_subscripts(elections, 1) AS ord
            FROM people_pkw_merged
        )
    )
    -- A sejmik candidacy is filed under the województwo's own code, XX0000,
    -- which cut to powiat depth is XX00 - a prefix of no powiat, so every
    -- other candidacy in the region read as a second place. At its real
    -- depth, XX, it is a prefix of all of them. An empty code, which the Sejm
    -- lists of the 1990s and most European ones have, is no place at all.
    SELECT
        person_row,
        ord,
        e,
        e.election_year AS election_year,
        e.election_type AS election_type,
        CASE
            WHEN teryt LIKE '__00' THEN teryt[:2]
            ELSE nullif(teryt, '')
        END AS teryt
    FROM candidacies
    """
    )
    con.execute(
        """
    CREATE OR REPLACE TABLE people_pkw_contradictions AS
    SELECT a.person_row, a.teryt AS here, b.teryt AS there
    FROM people_pkw_places a
    JOIN people_pkw_places b
        ON a.person_row = b.person_row
        AND a.election_year = b.election_year
        AND a.election_type = b.election_type
    WHERE a.teryt IS NOT NULL
        AND b.teryt IS NOT NULL
        AND NOT starts_with(a.teryt, b.teryt)
        AND NOT starts_with(b.teryt, a.teryt)
    """
    )
    con.execute(
        """
    CREATE OR REPLACE TABLE people_pkw_parts AS
    WITH crowded AS (
        -- The województwa where two of its powiats clash, which one part
        -- for the województwo would leave standing in two places.
        SELECT DISTINCT person_row, here[:2] AS wojewodztwo
        FROM people_pkw_contradictions
        WHERE here[:2] = there[:2]
    )
    SELECT
        p.person_row,
        CASE
            WHEN p.teryt IS NULL THEN NULL
            WHEN c.wojewodztwo IS NOT NULL THEN p.teryt
            ELSE p.teryt[:2]
        END AS place,
        list(p.e ORDER BY p.ord) AS elections
    FROM people_pkw_places p
    LEFT JOIN crowded c
        ON c.person_row = p.person_row AND c.wojewodztwo = p.teryt[:2]
    WHERE p.person_row IN (SELECT person_row FROM people_pkw_contradictions)
    GROUP BY ALL
    """
    )

    records, parts = con.sql(
        "SELECT count(DISTINCT person_row), count(*) FROM people_pkw_parts"
    ).fetchone() or (0, 0)
    print(
        f"{records} merged PKW records stand in two places at once and have "
        f"been split into {parts} by place"
    )

    con.execute(
        """
    CREATE OR REPLACE TABLE people_pkw_merged AS
    SELECT p.*, false AS elections_ambiguous
    FROM people_pkw_merged p
    WHERE p.rowid NOT IN (SELECT person_row FROM people_pkw_parts)
    UNION ALL BY NAME
    SELECT
        p.* REPLACE (
            s.elections AS elections,
            -- Everywhere the part is connected to, as the record lists it.
            list_distinct(flatten(
                list_transform(s.elections, e -> e.teryt_wojewodztwo)
            )) AS teryt_wojewodztwo,
            list_distinct(flatten(
                list_transform(s.elections, e -> e.teryt_powiat)
            )) AS teryt_powiat
        ),
        true AS elections_ambiguous
    FROM people_pkw_merged p
    JOIN people_pkw_parts s ON p.rowid = s.person_row
    """
    )
