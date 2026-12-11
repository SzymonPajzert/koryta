import math
import re

import pandas as pd

from analysis.people_koryta_merged import PeopleKorytaMerged
from analysis.people_krs_merged import PeopleKRSMerged
from analysis.people_pkw_merged import PeoplePKWMerged
from analysis.people_wiki_merged import PeopleWikiMerged
from analysis.utils import read_enriched
from analysis.utils.names import FirstNameFreq, NamesCountByRegion
from scrapers.koryta.download import REMOVED_COLUMNS, KorytaRemovedCandidacies
from scrapers.krs.list import CompaniesKRS
from scrapers.krs.odpis_people import print_rows
from scrapers.map.teryt import Teryt
from scrapers.stores import Context, LocalFile, Pipeline

# Not display.max_rows: a failed test's traceback would format every row.
pd.set_option("display.max_columns", None)
pd.set_option("display.width", None)


krs_file = LocalFile("people_krs.jsonl", "versioned")
wiki_file = LocalFile("people_wiki.jsonl", "versioned")
koryta_file = LocalFile("people_koryta.jsonl", "versioned")
matched_file = LocalFile("people_matched.parquet", "versioned")


SAMPLE_FILTER = ""
# SAMPLE_FILTER = "AND lower(last_name) LIKE 'alek%'"


LN_10 = math.log(10)


def unique_probability(
    p1: float, p2: float | None, second_name_match: bool, n: float
) -> float:
    """
    Calculates the probability of no accidental match.
    p1: probability of the first name.
    p2: probability of the second name (or 1.0 if no second name).
    n: number of people with the same last name in the region.
    """

    if p2 is None or math.isnan(p2) or not second_name_match:
        p2 = 1.0
    if p1 is None or math.isnan(p1):
        p1 = 1.0

    p_combined = p1 * p2
    if n is None:
        n = 50000
    n = n / 40
    if p_combined is None or p_combined == 1:
        return 0
    # Poisson approximation for (1-p)^n ~= exp(-n*p) to avoid floating point issues
    # Probability of no collision is exp(-n*p)
    # We are interested in high precision, so we're returning
    # e^(-ln 10) = 1/10, so ln 10 is the number of zeroes
    # (n * p_combined) / LN_10) should be good

    if n < 50:
        return math.pow(1 - p_combined, n)
    return math.exp(-n * p_combined)


def preferred_spelling(
    spellings: list[str] | None,
    first_name: str | None,
    second_name: str | None,
    last_name: str | None,
) -> str | None:
    """The one of a person's spellings the merge calls them by, the same every run.

    `full_name` is a `list_distinct` aggregate, which duckdb hands over in hash
    order, and `krs_name` and `pkw_name` were its first element. Of the 8,152
    KRS people spelled the same two or more ways on the nights of 2026-10-06
    and 10-07, 3,638 changed `krs_name` overnight, and with it which namesake
    `unique_krs` kept and which tests passed: Tomasz Marcin Sikora, born in
    1973, was a row one run and gone the next, whenever his name came out as
    "Tomasz Sikora" - the name of the biathlete born that year.

    Preferred, in order:
    1. a spelling with the first name and surname the row was grouped by. For a
       register id those are what `create_people_table` chose, and what PKW is
       matched against, so "Marcin Golański" rather than the copy typed
       without Polish letters;
    2. one with the row's middle name as well, which tells namesakes apart;
    3. not in capitals;
    4. the fewest words, then the alphabet, so that a tie has an answer.

    What a new page is called is `payloads.person.canonical_name`'s to decide;
    this is only the merge's name for the row.
    """
    names = [
        str(name).strip() for name in spellings or [] if name and str(name).strip()
    ]
    if not names:
        return None

    def words(text: str | None) -> set[str]:
        return set((text or "").lower().split())

    grouped_as = words(first_name) | words(last_name)
    middle = words(second_name)

    def preference(name: str):
        written = words(name)
        return (
            not grouped_as <= written,
            not (middle and middle <= written),
            name.isupper(),
            len(name.split()),
            name,
        )

    return min(names, key=preference)


def _middle_names(text: str | None) -> list[str]:
    text = re.sub(r"\(.*?\)", " ", text or "")
    return re.findall(r"[^\W\d_]+\.?", text.lower())


def _same_name(a: str, b: str) -> bool:
    a, b = a.rstrip("."), b.rstrip(".")
    return (
        a == b or (len(a) == 1 and b.startswith(a)) or (len(b) == 1 and a.startswith(b))
    )


def middle_names_confirm(ours: str | None, wiki: str | None) -> bool:
    """Whether both sides name a middle name, and a Wikipedia biography's is ours.

    The article's are whatever its lead has between the first name and the
    surname, so a qualifier ("(polityk)") or an initial ("W.") is among them
    often enough. Words in brackets name nobody, and an initial stands for any
    name it begins.
    """
    mine, theirs = _middle_names(ours), _middle_names(wiki)
    return any(_same_name(a, b) for a in mine for b in theirs)


def middle_names_agree(ours: str | None, wiki: str | None) -> bool:
    """Whether a Wikipedia biography's middle names leave room for ours: they
    confirm them, or either side is silent - silence contradicts nothing."""
    if not _middle_names(ours) or not _middle_names(wiki):
        return True
    return middle_names_confirm(ours, wiki)


class PeopleMerged(Pipeline):
    filename = "people_merged"

    people_krs: PeopleKRSMerged
    people_wiki: PeopleWikiMerged
    people_pkw: PeoplePKWMerged
    people_koryta: PeopleKorytaMerged
    names_count_by_region: NamesCountByRegion
    first_name_freq: FirstNameFreq
    removed_candidacies: KorytaRemovedCandidacies

    def process(self, ctx: Context):
        return people_merged(
            ctx,
            self.people_krs.read_or_process(ctx),
            self.people_wiki.read_or_process(ctx),
            self.people_pkw.read_or_process(ctx),
            self.people_koryta.read_or_process(ctx),
            self.names_count_by_region.read_or_process(ctx),
            self.first_name_freq.read_or_process(ctx),
            self.removed_candidacies.read_or_process(ctx),
        )


def people_merged(
    ctx: Context,
    krs_people,  # noqa: F841
    wiki_people,  # noqa: F841
    pkw_people,  # noqa: F841
    koryta_people,  # noqa: F841
    names_count_by_region_table,  # noqa: F841
    first_name_freq_table,  # noqa: F841
    removed_candidacies: pd.DataFrame | None = None,
):
    con = ctx.con
    # The candidacies taken off a page as somebody else's
    # (`KorytaRemovedCandidacies`); none where the caller has no export.
    removed_table = (
        pd.DataFrame(columns=REMOVED_COLUMNS)
        if removed_candidacies is None
        else removed_candidacies.reindex(columns=REMOVED_COLUMNS).astype(object)
    )
    # A kind read back off disk as NaN is no kind, which matches any election.
    removed_table = removed_table.where(removed_table.notna(), None)  # noqa: F841
    con.create_function(
        "unique_probability",
        unique_probability,
        null_handling="special",  # type: ignore
    )
    con.create_function(
        "preferred_spelling",
        preferred_spelling,
        null_handling="special",  # type: ignore
    )
    con.create_function(
        "middle_names_agree",
        middle_names_agree,
        null_handling="special",  # type: ignore
    )
    con.create_function(
        "middle_names_confirm",
        middle_names_confirm,
        null_handling="special",  # type: ignore
    )
    if "birth_date" not in koryta_people.columns:
        # A `PeopleKorytaMerged` from before 2026-10-10, restored from the
        # shared cache: no page's date, so no name match is refused on one.
        koryta_people = koryta_people.assign(birth_date=None)
    # A surname as the joins below compare a KRS one with PKW's and
    # Wikipedia's: a hyphen, a space, or both, are one separator. The register
    # keeps a double surname as two parts (`nazwiskoICzlon`,
    # `nazwiskoIICzlon`), which rejestr.io and the odpis both print with a
    # space between - "kosiniak kamysz" - and PKW and Wikipedia with a
    # hyphen. Compared as written, Władysław Kosiniak-Kamysz's page had none
    # of his Sejm seats and no biography, and nor had most of his kind: on
    # 2026-10-10, of the 6,000 register people with a space in the surname 52
    # had a PKW record and none an article, against 28 of the 165 written with
    # a hyphen. Folded, 1,078 people gained a PKW record and 200 an article,
    # and nobody lost one. A hyphen with spaces round it ("pakuła - błoch")
    # and the odd en dash ("okła – drewnowicz") are the same separator.
    # Nothing else is folded, and the rest of each join stands as it was.
    con.execute(
        "CREATE OR REPLACE TEMP MACRO surname_key(name) AS "
        "trim(regexp_replace(name, '[ –-]+', ' ', 'g'))"
    )
    # Where a PKW candidacy was stood and in which kind of election, as a
    # payload files it (`candidacy_teryt`, a sejmik's „XX00” as „XX”) and as
    # the site names its election (`electionKind` in shared/electionDays.ts).
    con.execute(
        "CREATE OR REPLACE TEMP MACRO pkw_place_code(code) AS "
        "CASE WHEN length(code) = 4 AND ends_with(code, '00') "
        "THEN code[1:2] ELSE code END"
    )
    con.execute(
        "CREATE OR REPLACE TEMP MACRO pkw_run_place(run) AS pkw_place_code(coalesce("
        "nullif(CAST(run.teryt_candidacy_powiat AS VARCHAR), ''), "
        "nullif(CAST(run.teryt_candidacy_wojewodztwo AS VARCHAR), ''), "
        "CAST(run.teryt_powiat[1] AS VARCHAR), "
        "CAST(run.teryt_wojewodztwo[1] AS VARCHAR)))"
    )
    con.execute(
        "CREATE OR REPLACE TEMP MACRO pkw_election_kind(kind) AS CASE "
        "WHEN lower(kind) IN ('sejmu', 'senatu', 'sejm', 'senat') THEN 'parliament' "
        "WHEN lower(kind) IN ('europarlamentu', 'parlament europejski') "
        "THEN 'european' "
        "WHEN starts_with(lower(kind), 'samorz') THEN 'local' END"
    )

    print("--- Imported table sizes ---")
    for table in [
        "krs_people",
        "wiki_people",
        "pkw_people",
        "koryta_people",
        "names_count_by_region_table",
        "first_name_freq_table",
    ]:
        print(f"{table}: {con.sql(f'SELECT COUNT(*) FROM {table}').fetchall()}")
        print_rows(con.sql(f"SELECT * FROM {table} LIMIT 10").df())
        print("\n\n")

    print("--- Running the long running query ---")

    query = """
    WITH krs_numbered AS (
        -- The join below has to reason about all of one person's candidates at
        -- once, and `rejestrio_id` is a list rather than a key, so the row
        -- itself is the identity.
        SELECT row_number() OVER () as krs_row, * FROM krs_people
    ),
    wiki_candidates AS (
        -- Every biography this KRS person could be.
        --
        -- Match on the day where the article gives one, and on the year where
        -- it does not. Without the second branch a biography that says only
        -- "ur. 1959" cannot match anybody: KRS knows every person's full date
        -- of birth, so equality always fails. With the year dropped instead of
        -- the day, it would match every namesake of any age.
        --
        -- How exact the first name has to be depends on which branch let the
        -- row through, because the two carry very different weight. A full
        -- date agreeing to the day is strong enough on its own that an
        -- approximate name costs nothing and earns its keep on KRS typos
        -- ("Józedf Jan Malec"), short forms (Alek/Aleksander) and
        -- transliteration (Gennadij/Hennadij). A year alone rules out almost
        -- nobody, so the first name is the only thing left telling two people
        -- apart and it has to be exact. Marzena Słomka was given Marek
        -- Słomka's article on the strength of a shared "mar":
        -- jaro_winkler_similarity('marzena', 'marek') is 0.8533, over the
        -- threshold by three thousandths. Nine of the ten year-only matches
        -- that leant on the threshold were somebody else; of the seven with a
        -- full date, none were.
        --
        -- For the same reason a year-only article may not name another middle
        -- name than KRS does. Ryszard Jan Piasecki was given Ryszard Tomasz
        -- Piasecki's biography, Andrzej Jan Nowak Andrzej Wojciech Nowak's -
        -- Wikipedia titles that one "Andrzej W. Nowak" because there are
        -- several. Silence on either side still matches, as it does for PKW;
        -- 7 of the 549 year-only matches on 2026-10-07 contradicted it.
        SELECT
            k.krs_row,
            w.*
        FROM krs_numbered k
        JOIN wiki_people w
            ON surname_key(k.last_name) = surname_key(w.last_name)
            AND CASE
                WHEN w.birth_date IS NOT NULL THEN
                    k.birth_date = w.birth_date
                    AND jaro_winkler_similarity(k.first_name, w.first_name) > 0.85
                ELSE
                    k.birth_year = w.birth_year
                    AND k.first_name = w.first_name
                    AND middle_names_agree(
                        CAST(k.second_name AS VARCHAR), CAST(w.second_name AS VARCHAR)
                    )
            END
    ),
    wiki_dated_first AS (
        -- An article matched to the day outranks those matched on the year
        -- alone. Two articles under two titles are two people, and only one of
        -- them was born on the day KRS gives; the other is a namesake born the
        -- same year. Robert Kwiatkowski (polityk) gives 1961-11-07, the day of
        -- the Robert Kwiatkowski KRS has on Telewizja Polska's board, and
        -- Robert Kwiatkowski (urzędnik) gives only 1961: counted as two equal
        -- candidates, the pair took the politician's article from him. Reading
        -- every biography in the dump makes it commoner - Michał Zieliński
        -- (aktor), born in 1972, would have cost Michał Zieliński (polityk)
        -- his. On 2026-10-14's articles and KRS people this gives five people
        -- their article and takes it from nobody.
        --
        -- A year-only article is then left to the namesakes no article names
        -- the day of, as it always was: the urzędnik's goes to the other
        -- Robert Kwiatkowski KRS has born in 1961.
        SELECT * FROM wiki_candidates
        QUALIFY birth_date IS NOT NULL
            OR count(birth_date) OVER (PARTITION BY krs_row) = 0
    ),
    wiki_match AS (
        -- Which of those to believe - and where more than one fits, none of
        -- them. Two articles the join cannot tell apart - both matched to the
        -- day, or both on the year alone - are two people it cannot tell
        -- apart, and there is nothing to choose between them but the score,
        -- which would hang a stranger's biography on the page. The same harm
        -- `pkw_match` refuses to risk, refused the same way.
        --
        -- And, as there, the other way round: an article two KRS people fit -
        -- a year that fits two namesakes, or a date two register entries share
        -- - is neither of theirs.
        SELECT * FROM wiki_dated_first
        QUALIFY count(*) OVER (PARTITION BY krs_row) = 1
            AND count(*) OVER (PARTITION BY source) = 1
    ),
    wiki_dated AS (
        -- The middle names of the article matched to the day, where it names
        -- any - a qualifier in brackets ("(polityk)", "(ur. 1962)") is not
        -- one. PKW is held to them below where KRS names none.
        SELECT * FROM (
            SELECT
                krs_row,
                nullif(trim(regexp_replace(
                    CAST(second_name AS VARCHAR), '[(][^)]*[)]', ' ', 'g'
                )), '') as wiki_second_name
            FROM wiki_match
            WHERE birth_date IS NOT NULL
        )
        WHERE wiki_second_name IS NOT NULL
    ),
    koryta_candidates AS (
        -- Every page this person could already be, and how it was reached.
        --
        -- The register id is an identity and a name is not, so the two are kept
        -- apart rather than or-ed into one similarity score: 170 pages shared a
        -- register id with another page and 36 had had a second person's
        -- written over them, all of it because a name was being treated as
        -- though it identified somebody.
        --
        -- From the KRS person, once each. Joined from `krs_pkw_wiki` it came
        -- once per PKW candidate, and a person PKW has twice - Andrzej
        -- Wyszyński, entry 1291534, as two silent records born 1954 and 1955 -
        -- counted as two candidates for his own page, which `koryta_match`
        -- then refused as not unique.
        SELECT
            k.krs_row,
            ko.koryta_id,
            ko.full_name as koryta_name,
            coalesce(ko.rejestrio_id, '') != ''
                AND list_contains(k.rejestrio_id, ko.rejestrio_id) as by_register
        FROM krs_numbered k
        JOIN koryta_people ko ON (
            (coalesce(ko.rejestrio_id, '') != ''
                AND list_contains(k.rejestrio_id, ko.rejestrio_id))
            OR (
                -- Only for a page carrying no register link at all - 868 of
                -- them. Where the page has one and it is somebody else's, that
                -- is a different person however alike the two are spelled, and
                -- letting the name overrule it is the mistake being undone.
                --
                -- Coalesced on both sides of the OR: an unlinked page stores
                -- NULL, and SQL answers NULL to `= ''` and to `!= ''` alike, so
                -- without this such a page satisfies neither branch and drops
                -- out of the join altogether - losing exactly the people the
                -- name fallback is here for.
                coalesce(ko.rejestrio_id, '') = ''
                AND jaro_winkler_similarity(k.first_name, ko.first_name) > 0.95
                AND (
                    jaro_winkler_similarity(k.last_name, ko.last_name) > 0.95
                    OR jaro_winkler_similarity(k.last_name, ko.tail_name) > 0.95
                )
                -- Nor where the page stores the day its person was born and
                -- the register gives this one another: a name is what
                -- namesakes share. Krzysztof Hetman's page, the PSL MEP born
                -- 1974-06-27, was the only candidate of entry 1203566, a
                -- Krzysztof Hetman born 1963-10-10, and the 2026-10-10 payload
                -- was planned to link the live page to him. A page storing
                -- only a year is held to the year; one storing no date, as
                -- 375 of the 378 unlinked pages matched that day do, still
                -- matches by the name.
                AND coalesce(
                    starts_with(
                        CAST(k.birth_date AS VARCHAR),
                        CAST(ko.birth_date AS VARCHAR)
                    ),
                    true
                )
            )
        )
    ),
    koryta_match AS (
        -- The register tier if this person reached one, the name tier
        -- otherwise, and in either case only where exactly one page fits.
        --
        -- Two pages a name cannot choose between are two pages this must not
        -- choose between: the id travels into the payload and the ingest writes
        -- to whatever it names, so a wrong one does not make a duplicate, it
        -- overwrites somebody. Same judgement, and the same shape, as
        -- `wiki_match` above - which refuses for the milder reason that it
        -- would hang the wrong biography on a page.
        --
        -- Unique BOTH ways for a name match, which one-page-per-person is not.
        -- Measured against the 2026-08-29 export: 87 pages were each the only
        -- candidate for several different people at once - six Jerzy
        -- Kaczmareks, born between 1943 and 1968, all reaching the one page of
        -- that name, and a "Tomasz Zielinski" page reaching a Tomasz Dzielinski
        -- as well. Sending the id for all six would have written six careers
        -- onto one page: not a duplicate but a collapse, and the very thing the
        -- register id was carried to stop.
        --
        -- The register tier is exempt, and has to be. Two KRS rows carrying one
        -- register id are one human whom `create_people_table` split in two, so
        -- both belong on the one page - which is the answer, not the hazard.
        SELECT * FROM koryta_candidates
        QUALIFY by_register = bool_or(by_register) OVER (PARTITION BY krs_row)
            AND count(*) OVER (PARTITION BY krs_row, by_register) = 1
            AND (by_register OR count(*) OVER (PARTITION BY koryta_id) = 1)
    ),
    pkw_candidates AS (
        -- Every PKW record this KRS person could be, with how much of the name
        -- actually agreed.
        --
        -- A middle name only one of the two sources records is not a
        -- disagreement. KRS carries what the court filing spelled out and PKW
        -- what the candidate wrote on the form, and either can be silent where
        -- the other is not: Jarosław Wieszołek is "jarosław maciej" to PKW and
        -- plain "jarosław" to KRS, and requiring the two to agree exactly cost
        -- him all three of his candidacies.
        --
        -- Where KRS is silent, the article matched to the day speaks for it.
        -- A full date and a name are the most any source here says about who
        -- somebody is, against PKW's name and a year give or take one, so the
        -- article is the primary match (Szymon, 2026-10-07): a candidacy
        -- naming another middle name than the article's is somebody else's,
        -- and one naming the same is as good as one KRS agrees with. Andrzej
        -- Pietrzyk, born 1953-08-24, is "Andrzej Bartłomiej" to his biography,
        -- and silence gave him the one 1953 "Andrzej Bolesław" PKW has, a
        -- candidate in Jaworze; five people on 2026-10-07 had a candidacy
        -- their article contradicted, and 22 gained one the article confirms
        -- that silence had left to nobody - Andrzej Sebastian Duda among them.
        -- A record silent on the middle name stays as good as before, though
        -- KRS's middle name would rank it lower: PKW often has one person as
        -- two silent records, and silence picks nobody out of two - Hanna
        -- Suchocka would lose her 1991-1997 candidacies to her 2011 one.
        -- A year-only article does not speak here: the year rules out almost
        -- nobody.
        SELECT
            row_number() OVER () as candidate_row,
            k.krs_row,
            k.birth_year as krs_birth_year,
            p.*,
            CASE
                WHEN k.second_name = p.second_name
                    OR ((k.second_name IS NULL OR k.second_name = '')
                        AND (p.second_name IS NULL OR p.second_name = ''))
                THEN 0
                WHEN (k.second_name IS NULL OR k.second_name = '')
                    AND w.wiki_second_name IS NOT NULL
                    AND middle_names_confirm(
                        CAST(p.second_name AS VARCHAR), w.wiki_second_name
                    )
                THEN 0
                ELSE 1
            END as second_name_tier
        FROM krs_numbered k
        LEFT JOIN wiki_dated w USING (krs_row)
        JOIN pkw_people p ON (
            ABS(k.birth_year - p.birth_year) <= 1 OR p.birth_year IS NULL)
            AND surname_key(k.last_name) = surname_key(p.last_name)
            AND k.first_name = p.first_name
            AND (k.second_name = p.second_name
                OR (p.second_name IS NULL OR p.second_name = '')
                OR ((k.second_name IS NULL OR k.second_name = '')
                    AND (w.wiki_second_name IS NULL
                        OR middle_names_agree(
                            CAST(p.second_name AS VARCHAR), w.wiki_second_name
                        ))))
    ),
    detached AS (
        -- Where the person's page says a record is somebody else's: a place
        -- one of its candidacies was taken off the page in, by a reviewer or
        -- by the declarations automation as a namesake's, and not as a
        -- duplicate or in a page merge (`KorytaRemovedCandidacies`). Matched
        -- on the place, the year and the kind of election, as the payload
        -- filed the run.
        SELECT c.candidate_row, list(DISTINCT pkw_run_place(c.run)) AS places
        FROM (
            SELECT candidate_row, krs_row, unnest(elections) AS run
            FROM pkw_candidates
        ) c
        JOIN koryta_match km USING (krs_row)
        JOIN removed_table r
            ON r.koryta_id = km.koryta_id
            AND r.year = CAST(c.run.election_year AS VARCHAR)
            AND r.teryt = pkw_run_place(c.run)
            AND (r.kind IS NULL OR r.kind = pkw_election_kind(c.run.election_type))
        GROUP BY c.candidate_row
    ),
    pkw_detached AS (
        -- The record without its runs in such a place, every year of them:
        -- the part of it that is one human, as `split_records_by_place`
        -- splits a record standing in two places (decision on 2026-11-22). A
        -- record of no other place goes; one that also stood where the person
        -- did keeps those runs, which PKW's undated national records pool
        -- across namesakes - Marek Szczepański's PO Sejm runs in pomorskie
        -- with a namesake's Senate run in śląskie. Only for this person:
        -- everybody else the record fits keeps all of it.
        SELECT
            c.* REPLACE (
                CASE WHEN d.places IS NULL THEN c.elections
                ELSE list_filter(
                    c.elections,
                    run -> NOT list_contains(d.places, pkw_run_place(run))
                ) END AS elections
            ),
            d.places IS NOT NULL AS was_detached
        FROM pkw_candidates c
        LEFT JOIN detached d USING (candidate_row)
    ),
    pkw_match AS (
        -- Which of those to believe: every one of them. A record nothing above
        -- says is somebody else - no middle name the person's contradicts, no
        -- birth year more than one off - goes to the person, however many
        -- other people it fits and however many records fit them. Szymon,
        -- 2026-10-07: "if we don't have any point of information to say that
        -- the two records don't match in PKW, they should be attached". PKW
        -- has one person as several records often enough - Maciej Wyszyński
        -- three times, Hanna Suchocka silent in the 1990s and named in 2011 -
        -- and taking the record whose middle name agreed threw the rest of a
        -- career away, while silence that left several records took none of
        -- them: 2,843 people on 2026-10-07, 7,199 records between them. Which
        -- candidacies are whose is the reviewers' to judge on the page, where
        -- removing one is how they say so (`pkw_detached`).
        SELECT * EXCLUDE (candidate_row, was_detached) FROM pkw_detached
        WHERE NOT was_detached OR len(elections) > 0
    ),
    pkw_attached AS (
        -- One row per person, as a page has one. The record that fits best
        -- names them - an agreeing middle name, then the nearest birth year -
        -- and the candidacies of every record they could be go with it;
        -- `pkw_records` lists those records, the way reviewers will see them,
        -- and `pkw_last_names` the surnames they write, which is where a
        -- payload takes the hyphen of a double surname from
        -- (`payloads.person.hyphenate_surname`).
        -- The parts of a record `split_records_by_place` split tie on all of
        -- that, and the one with the most candidacies wins, so the region the
        -- surname is counted in is where most of the career was, every run
        -- alike: Anna Paluch's Sejm runs in małopolskie, not a namesake's one.
        SELECT
            best.* EXCLUDE (krs_birth_year) REPLACE (every.elections AS elections),
            every.pkw_records,
            every.pkw_last_names
        FROM (
            SELECT * FROM pkw_match
            QUALIFY row_number() OVER (
                PARTITION BY krs_row
                ORDER BY second_name_tier,
                    abs(krs_birth_year - birth_year) NULLS LAST,
                    birth_year NULLS LAST,
                    list_sort(full_name),
                    len(elections) DESC,
                    list_sort(teryt_wojewodztwo)
            ) = 1
        ) best
        JOIN (
            SELECT
                krs_row,
                list_sort(list_distinct(flatten(list(elections)))) AS elections,
                list_sort(list(
                    preferred_spelling(full_name, first_name, second_name, last_name)
                    || ' '
                    || coalesce(CAST(CAST(birth_year AS INTEGER) AS VARCHAR), '?')
                )) AS pkw_records,
                list_sort(list_distinct(list(last_name))) AS pkw_last_names
            FROM pkw_match
            GROUP BY krs_row
        ) every USING (krs_row)
    ),
    krs_pkw AS (
        SELECT
            preferred_spelling(
                k.full_name, k.first_name, k.second_name, k.last_name
            ) as krs_name,
            preferred_spelling(
                p.full_name, p.first_name, p.second_name, p.last_name
            ) as pkw_name,
            k.birth_year as birth_year,
            k.first_name as base_first_name, -- Carry base names for subsequent joins
            k.last_name as base_last_name,
            k.full_name as base_full_name,
            k.birth_date as birth_date,
            k.employment,
            k.birth_year = p.birth_year as kp_same_birth_year,
            p.birth_year as pkw_birth_year,
            p.elections,
            CASE
                WHEN p.full_name IS NOT NULL THEN
                    unique_probability(
                        p_fn.p,
                        p_sn.p,
                        k.second_name = p.second_name
                            AND k.second_name IS NOT NULL AND p.second_name IS NOT NULL,
                        names_count.count
                    )
                ELSE NULL
            END as unique_chance,
            *,
        FROM krs_numbered k
        LEFT JOIN pkw_attached p USING (krs_row)
        LEFT JOIN first_name_freq_table p_fn ON k.first_name = p_fn.first_name
        LEFT JOIN first_name_freq_table p_sn ON k.second_name = p_sn.first_name
        LEFT JOIN names_count_by_region_table names_count
            ON k.last_name = names_count.last_name
            -- By the code's value, not its spelling. PKW's codes are text,
            -- and 13,343 candidates - mostly from the Sejm lists of 1991,
            -- 1993 and 1997 - have an empty one. NamesCountByRegion's codes
            -- have come back as integers from a restore, and as "2" for "02"
            -- from every later read of the file that restore wrote. Against
            -- integers DuckDB casts PKW's text and stops at the first empty
            -- code; against "2" it quietly found no surname counts in four
            -- voivodeships. TRY_CAST reads the empty code as no voivodeship,
            -- which it is.
            AND TRY_CAST(list_extract(p.teryt_wojewodztwo, 1) AS INTEGER)
                = TRY_CAST(names_count.teryt AS INTEGER)

    ),
    wiki_kept AS (
        -- A year-only article may not name another middle name than the
        -- person's candidacy, either. Only a full date makes the article the
        -- primary match; matched on a year, it is the weakest of the four
        -- sources, and already yields to KRS's middle name above. Where KRS is
        -- silent and silence gave the person both an article and a candidacy,
        -- the two naming different middle names are two different people, and
        -- the candidacy is the surer of them: PKW's middle name is what the
        -- candidate wrote on the form, the article's whatever its lead says.
        -- Andrzej Brzeziński, born 1947-01-22, on a Bydgoszcz municipal
        -- company's board, was both the Andrzej Włodzimierz born 1947 who
        -- stood for the SLD in 2010 and Andrzej Maciej, a Łódź historian
        -- "ur. 1947"; the article goes.
        SELECT w.* FROM wiki_match w
        WHERE w.birth_date IS NOT NULL
            OR NOT EXISTS (
                SELECT 1 FROM pkw_match p
                WHERE p.krs_row = w.krs_row
                    AND NOT middle_names_agree(
                        CAST(p.second_name AS VARCHAR), CAST(w.second_name AS VARCHAR)
                    )
            )
    ),
    krs_pkw_wiki AS (
        SELECT
            kp.*,
            w.full_name as wiki_name,
            -- The article's surname, for the same hyphen as `pkw_last_names`.
            w.last_name as wiki_last_name,
            w.source as wiki_url,
            w.is_polityk,
            w.wiki_score,
        FROM krs_pkw kp
        LEFT JOIN wiki_kept w USING (krs_row)
    ),
    all_sources AS (
        SELECT
            kpw.*,
            km.koryta_id,
            km.koryta_name,
        FROM krs_pkw_wiki kpw
        LEFT JOIN koryta_match km USING (krs_row)
    ),
    scored AS (
        SELECT
            (
                (CASE WHEN kp_same_birth_year THEN 2 ELSE 0 END) + 
                (CASE WHEN krs_name IS NOT NULL THEN 8 ELSE 0 END) +
                (CASE WHEN pkw_name IS NOT NULL THEN 4 ELSE 0 END) +
                (CASE WHEN koryta_name IS NOT NULL THEN 16 ELSE 0 END) +
                (CASE WHEN wiki_name IS NOT NULL THEN 2 ELSE 0 END) +
                (CASE
                    WHEN is_polityk = 'Polityk' THEN 1
                    WHEN is_polityk IS NOT NULL THEN 0.5
                    ELSE 0
                END) + COALESCE(wiki_score, 0)
            ) as overall_score,
            *,
        FROM all_sources
    ),
    max_scores AS (
        -- Per KRS person. Grouped by name and birth date, it dropped whichever
        -- of two register entries with one name and one birth date scored lower.
        SELECT
            krs_row as max_krs_row,
            base_first_name,
            base_last_name,
            birth_date,
            MAX(overall_score) as max_score
        FROM scored
        GROUP BY krs_row, base_first_name, base_last_name, birth_date
    ),
    unique_krs AS (
        SELECT
            1 / (1 - unique_chance) as mistake_odds,
            unique_chance,
            overall_score,
            koryta_name,
            krs_name,
            pkw_name,
            wiki_name,
            birth_year,
            max_scores.birth_date,
            employment,
            is_polityk,
            *
        FROM max_scores LEFT JOIN scored ON (
            max_scores.max_krs_row = scored.krs_row
            AND max_scores.max_score = scored.overall_score
        )
        -- One row per KRS person: the join above fans a person out over their
        -- PKW candidates, and this keeps the best of them. It kept one row per
        -- name and birth year, so of two register entries called the same and
        -- born the same year it dropped one - whichever the row order put
        -- second. Two entries are two people, however alike they are called.
        QUALIFY ROW_NUMBER() OVER (
            PARTITION BY krs_row
            ORDER BY overall_score DESC,
            ABS(birth_year - pkw_birth_year) ASC NULLS LAST,
            pkw_name ASC NULLS LAST,
            pkw_birth_year ASC NULLS LAST
        ) = 1
    )
    SELECT * EXCLUDE (max_krs_row) FROM unique_krs
    ORDER BY mistake_odds DESC, overall_score DESC,
        koryta_name, krs_name, pkw_name, wiki_name, birth_year
    """
    df = con.execute(query).df()
    if df.empty:
        raise Exception("No matches found with the current criteria.")
    return df


def remove_duplicates(ctx: Context, df):
    dupes = df[df.duplicated(subset=["krs_name"], keep=False)]
    if not dupes.empty:
        # Filter out duplicates where birth years differ by more than 1
        def has_conflicting_birth_years(group):
            years = group["birth_year"].dropna().unique()
            if len(years) <= 1:
                return False
            return (years.max() - years.min()) > 1

        # Let's do it more explicitly
        conflicting_names = (
            dupes.groupby("krs_name")
            .filter(has_conflicting_birth_years)["krs_name"]
            .unique()
        )
        dupes = dupes[~dupes["krs_name"].isin(conflicting_names)]

        if not dupes.empty:
            # smaller = dupes[
            #     [
            #         "krs_name",
            #         "pkw_name",
            #         "wiki_name",
            #         "overall_score",
            #         "mistake_odds",
            #         "birth_year",
            #         "elections",
            #     ]
            # ].sort_values("krs_name")
            print(f"Found {len(dupes)} duplicates")
            # write_dataframe(ctx, smaller, "people_duplicated.jsonl", "jsonl")

    return df


class PeopleEnriched(Pipeline):
    filename = "people_enriched"

    people_merged: PeopleMerged
    companies_krs: CompaniesKRS
    teryt: Teryt

    def process(self, ctx):
        df = self.people_merged.read_or_process(ctx)
        companies_df = self.companies_krs.read_or_process(ctx)

        # Initialize the object no matter what.
        self.teryt.process(ctx)

        df = remove_duplicates(ctx, df)
        return read_enriched(ctx, df, companies_df, self.teryt)
