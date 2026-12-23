import argparse
import collections
import math
import re
import typing
from dataclasses import asdict, replace
from datetime import date, datetime
from functools import cached_property

import numpy as np
import pandas as pd

from analysis.extract import Extract, category_companies
from analysis.payloads.election import get_election_type
from analysis.payloads.pages import PagesPKW
from analysis.payloads.priority import MISSING, Pick, prioritised
from analysis.payloads.site import (
    BY_NAME_AND_DATE,
    BY_NAME_AND_JOB,
    IDENTIFIED,
    INFORMATIONAL_REASONS,
    SiteSnapshot,
    day_of,
    election_kind,
    field,
    is_live,
    register_entry,
)
from analysis.payloads.target import (
    PageTarget,
    Targeted,
    employment_krs,
    for_company,
    for_people,
    for_person,
)
from analysis.utils import as_sequence
from analysis.utils.elections import candidacy_teryt
from entities.composite import Company, Election, Person, Source
from entities.priority_groups import Declared, Group
from scrapers.koryta.download import KorytaNotes, KorytaPeople
from scrapers.krs.columns import is_public
from scrapers.pkw.affiliations import parties_of_statement, unclassified_names
from scrapers.pkw.elections import (
    OTHER_PARTY,
    parties_of_committee,
    partners_of_committee,
    party_key,
    party_sort_key,
)
from scrapers.pkw.offices import LOCAL_OFFICES
from scrapers.stores import Context, Pipeline
from util.polish import (
    adds_middle_names,
    format_person_name,
    names_agree,
    normalize_person_name,
)

#: How many unrecognised committees to name when reporting what the party
#: mapping is missing. Enough to act on, short enough to read.
UNMAPPED_COMMITTEES_REPORTED = 20


class PeoplePayloads(Pipeline[Person]):
    # TODO save to the same file as extract
    volatile = True

    people: Extract
    pages: PagesPKW
    _snapshot: SiteSnapshot | None = None
    _prints: dict[str, frozenset[str]] | None = None

    @cached_property
    def args(self):
        parser = argparse.ArgumentParser()
        parser.add_argument(
            "--on-koryta",
            help="Emit payloads only for people who already have a page on "
            "koryta.pl, so the run restates what is stored rather than "
            "creating anybody. Pair it with --all: the filter is applied to "
            "whatever Extract selected, and a region does not contain the "
            "people whose pages need restating.",
            default=False,
            required=False,
            action=argparse.BooleanOptionalAction,
        )
        parser.add_argument(
            "--not-on-koryta",
            help="The inverse of --on-koryta: emit payloads only for the "
            "people the ingest would *create*, so a run adds the query's "
            "missing people rather than restating the ones already stored. "
            "Pair it with --all for the same reason.",
            default=False,
            required=False,
            action=argparse.BooleanOptionalAction,
        )
        parser.add_argument(
            "--only-changed",
            help="Emit only the people whose payload would write something "
            "koryta.pl does not already hold. The rest are uploads that end in "
            "no revision and no edge, which is most of them once a region has "
            "been submitted before.",
            default=False,
            required=False,
            action=argparse.BooleanOptionalAction,
        )
        parser.add_argument(
            "--koryta-date",
            help="Date (YYYY-MM-DD) of the koryta.pl export to read: who has a "
            "page for --on-koryta and --not-on-koryta, and what they hold for "
            "--only-changed. Defaults to the latest available export.",
            default=None,
            required=False,
        )
        args = parser.parse_known_args()[0]
        if args.on_koryta and args.not_on_koryta:
            # Caught here rather than left to produce an empty run: the two
            # select disjoint halves of the same query, so passing both asks
            # for nobody and a silent zero reads like the query was wrong.
            raise ValueError(
                "--on-koryta and --not-on-koryta select disjoint halves of the "
                "same query; passing both asks for nobody."
            )
        return args

    @property
    def output_class(self) -> typing.Type:
        return Person

    def process(self, ctx: Context):
        people_df = self.registered_people(ctx)
        args = self.args
        if args.on_koryta or args.not_on_koryta:
            result = self.payloads_of(ctx, people_df, self.site_snapshot(ctx))
        else:
            result = self.unscoped_payloads(ctx, people_df)
        if self.args.on_koryta:
            result = self.only_on_koryta(ctx, result)
        if self.args.not_on_koryta:
            result = self.not_on_koryta(ctx, result)
        unmapped: typing.Counter[str] = collections.Counter()
        unnamed: typing.Counter[str] = collections.Counter()
        for person in result:
            unmapped.update(unmapped_committees(person.elections))
            unnamed.update(unclassified_statement_names(person.elections))
        report_unmapped_committees(unmapped)
        report_unclassified_statements(unnamed)
        report_collapsed_people()
        if self.args.only_changed:
            result = self.only_changed(ctx, result)
        return (
            pd.DataFrame.from_records([asdict(p) for p in result])
            if result
            else pd.DataFrame(
                columns=[
                    "name",
                    "companies",
                    "elections",
                    "parties",
                    "mainParty",
                    "wikipedia_url",
                    "rejestrIo",
                    "korytaId",
                ]
            )
        )

    def registered_people(self, ctx: Context) -> pd.DataFrame:
        """The people Extract selected that the ingest can tell apart: by a
        rejestr.io entry, or by their name and full birth date
        (`identifiable`)."""
        return identifiable(self.people.read_or_process(ctx))[0]

    def unscoped_payloads(self, ctx: Context, people_df: pd.DataFrame) -> list[Person]:
        """Each row's payload, for a run given no scope: everybody selected,
        new and stored alike - with the people only an odpis names guarded as
        a scoped run guards them (`payloads_of`, `safe_by_name_and_date`).

        Such a run reads no export, and is what `submit_people.sh` pipes into
        the uploader. That was safe while every payload carried a rejestr.io
        entry, which nobody else's page can be found by. Somebody only an
        odpis names goes by their name and birth date instead, and only the
        export says where those land: on a namesake's page linking an entry
        the odpisy give another PESEL, on a page another payload of the run
        reaches too, or on the page the run is about to make for a namesake
        born that day. A plain --all over the 2026-10-10 outputs sent all
        7,001 of them; 206 are left out now - 4 for a namesake born the same
        day, and 202 the ingest would refuse anyway.

        So the export is read where the run selects anybody without an entry,
        and not otherwise: a run of linked people alone is as it was.

        `--only-changed` is no scope either: it drops the payloads that would
        write nothing, and keeps the new people with the stored. Such a run
        read the export, but put a person without an entry through
        `payloads_of` alone, and to `only_changed` a person the ingest would
        hold, and either of two namesakes born the same day, is a new person
        to send. Over the 2026-10-10 outputs `--all --only-changed` sent all
        7,001 too; it leaves out the same 206 now.
        """
        if registered(people_df).all() and not self.args.only_changed:
            return [
                self.map_person_payload(ctx, row) for _, row in people_df.iterrows()
            ]
        snapshot = self.site_snapshot(ctx)
        return safe_by_name_and_date(
            self.payloads_of(ctx, people_df, snapshot), snapshot
        )

    def payloads_of(
        self, ctx: Context, people_df: pd.DataFrame, snapshot: SiteSnapshot
    ) -> list[Person]:
        """Each row's payload, less the ones that would land on the page of
        somebody with another PESEL (`another_pesels_page`)."""
        rows = [row for _, row in people_df.iterrows()]
        payloads = [self.map_person_payload(ctx, row) for row in rows]
        report_shared_pesel(payloads, rows)
        prints = self.prints_of_register(ctx, people_df)
        another_pesel.clear()
        kept = [
            payload
            for payload, row in zip(payloads, rows)
            if not another_pesels_page(snapshot, payload, pesel_prints(row), prints)
        ]
        report_another_pesel()
        for payload in kept:
            payload.mainParty = main_party_on_page(snapshot, payload)
        return kept

    def prints_of_register(
        self, ctx: Context, selected: pd.DataFrame
    ) -> dict[str, frozenset[str]]:
        """The PESEL fingerprints known for each rejestr.io id, off every KRS
        person (`PeopleEnriched`) rather than the ones Extract `selected`: a
        page's id may be somebody Extract left out. Kept in memory, never
        written out."""
        if self._prints is None:
            enriched = getattr(self.people, "people", None)
            people = enriched.read_or_process(ctx) if enriched is not None else selected
            found: dict[str, set[str]] = collections.defaultdict(set)
            if "pesel_fingerprint" in people and "rejestrio_id" in people:
                for ids, prints in zip(
                    people["rejestrio_id"], people["pesel_fingerprint"]
                ):
                    for id in as_sequence(ids):
                        found[str(id)].update(str(p) for p in as_sequence(prints))
            self._prints = {id: frozenset(p) for id, p in found.items() if p}
        return self._prints

    def site_snapshot(self, ctx: Context) -> SiteSnapshot:
        """The export both filters read, read once.

        `--on-koryta` and `--only-changed` are usually passed together and ask
        the same snapshot two different questions, so reading it per filter
        would download the nodes and edges of the export twice.
        """
        if self._snapshot is None:
            self._snapshot = SiteSnapshot.read(ctx, self.args.koryta_date)
        return self._snapshot

    def prioritised(
        self,
        ctx: Context,
        today: date,
        recent_days: int,
        bought: typing.Container[str],
        groups: typing.Sequence[Group] = (),
        declared: Declared | None = None,
    ) -> list[Pick]:
        """Both halves of `--all` in the order a capped upload sends them.

        New hires the site lacks first, then the pages of the people whose
        rejestr.io feed was bought lately (`bought`, by their ids), then the
        pages with a note still open - data noted missing first - then the
        other people the site lacks who hold a public post now, those only an
        odpis names before those with a rejestr.io entry, then the published
        pages that would change, then the other pages that would - see
        `analysis.payloads.priority`. One build
        for what would otherwise take two runs, `--not-on-koryta` and
        `--on-koryta --only-changed`, each guarded as that run would be.

        Each says which of the priority `groups` it belongs to: a category's,
        by its companies, or a declaration group's, by who the BIP crawl found
        a declaration for (`declared`, none when not given).
        """
        people_df = self.registered_people(ctx)
        snapshot = self.site_snapshot(ctx)
        payloads = self.payloads_of(ctx, people_df, snapshot)
        report_collapsed_people()
        on_site = matching_one_page(payloads, snapshot)
        return prioritised(
            missing_from_koryta(payloads, snapshot),
            on_site + self.page_payloads(ctx, snapshot, on_site),
            snapshot,
            public_krs=self.people.public_companies(ctx),
            published_ids=self.published_people(ctx),
            bought=bought,
            noted=self.noted_pages(ctx),
            today=today,
            recent_days=recent_days,
            groups={
                group.name: self.group_companies(ctx, group)
                for group in groups
                if not group.of_declarations
            },
            declared={
                group.name: declared or Declared()
                for group in groups
                if group.of_declarations
            },
        )

    def page_payloads(
        self, ctx: Context, snapshot: SiteSnapshot, on_site: list[Person]
    ) -> list[Person]:
        """The PKW candidacies of the pages no register person stands for
        (`PagesPKW`), a payload a page, less the pages `on_site` names.

        With no parties, and no main one for a published page: it would show
        them before anybody has looked at the candidacies they come from. It
        takes a candidacy's when a reviewer approves it."""
        reached = {person.korytaId for person in on_site}
        payloads = [
            Person(
                name=row["name"],
                companies=[],
                elections=_extract_elections(row),
                sources=[],
                korytaId=row["koryta_id"],
            )
            for _, row in self.pages.read_or_process(ctx).iterrows()
            if row["koryta_id"] not in reached
        ]
        for payload in payloads:
            if not is_live(snapshot.people_by_id.get(str(payload.korytaId), {})):
                payload.mainParty = main_party_on_page(snapshot, payload)
        return matching_one_page(payloads, snapshot)

    def group_companies(self, ctx: Context, group: Group) -> frozenset[str]:
        """The KRS numbers of a priority group's companies: its category's,
        public, as the night's tiers are and as a run of --company-category
        is - a sector's codes reach private firms (`entities.priority_groups`)."""
        companies = self.people.companies.read_or_process(ctx)
        found = frozenset(
            category_companies(companies, group.name)
            & self.people.public_companies(ctx)
        )
        print(
            f"Priority group {group.name}: {len(found)} companies, {group.describe()}"
        )
        return found

    def targeted(self, ctx: Context, target: PageTarget) -> Targeted:
        """The payloads a button on one page asks for - a company's people or
        one person - or the people a list names, each guarded as the nightly
        runs are (`analysis.payloads.target`).

        Extract's own flags have already narrowed the people to the target
        (`jobs.people_import.payloads.target_argv`); the rows are narrowed
        again to the target alone before any is made a payload, since a
        person run without a register link, and a list's, reads everybody.
        """
        people_df = self.people.read_or_process(ctx)
        if people_df.empty and target.kind == "person" and target.register:
            people_df = self.everybody(ctx, target, people_df)
        if not people_df.empty:
            people_df = people_df[
                [row_is_about(row, target) for _, row in people_df.iterrows()]
            ]
        people_df, unidentifiable = identifiable(people_df)
        snapshot = self.site_snapshot(ctx)
        payloads = self.payloads_of(ctx, people_df, snapshot)
        if target.kind == "company":
            assert target.krs is not None
            result = for_company(payloads, snapshot, target.krs)
        elif target.kind == "people":
            result = for_people(payloads, snapshot, target.registers)
        else:
            result = for_person(payloads, snapshot, target)
        result.left_out += unidentifiable + len(people_df) - len(payloads)
        print(
            f"For {target.kind} {target.node_id}: {result.matched} in the data, "
            f"{len(result.new)} to create, {len(result.changed)} to change, "
            f"{result.up_to_date} up to date, {result.left_out} left out"
            + (f" ({result.reason})" if result.reason else "")
        )
        return result

    def everybody(
        self, ctx: Context, target: PageTarget, selected: pd.DataFrame
    ) -> pd.DataFrame:
        """Every person Extract reads, for a person page whose register link
        selected nobody: the page is then read as a page without a link is,
        by its id and name (`row_is_about`), and `for_person` decides as the
        ingest would - by the page's id, then the name and the birth date it
        stores.

        `--rejestrio-id` keeps the rows holding the page's entry and no others
        (`target_argv`), and a link typed in by hand can name an entry the
        pipeline never bought. Maria Iwona Kasprzycka's page links 2346874,
        which no row of the 10-29 people_enriched holds; her posts and her
        2018 sejmik run are in a row only an odpis names, with no entry at all.
        Her request said there was nobody in the data, and so did that of
        every one of the 92 live pages of the 10-30 export whose link no row
        holds.

        Extract's own input (`PeopleEnriched`), read already to select from -
        `read_or_process` keeps the frame - rather than the pipelines run again
        with `--all`, which would read every person a second time to select the
        same rows. `selected` where Extract has no such input of its own.
        """
        enriched = getattr(self.people, "people", None)
        if enriched is None:
            return selected
        print(
            f"No row holds rejestr.io {target.register}, the entry page "
            f"{target.node_id} links: reading it out of everybody, by its id "
            "and name"
        )
        return enriched.read_or_process(ctx)

    def published_people(self, ctx: Context) -> set[str]:
        """Node ids of the person pages the export shows as published.

        `stats.isApproved`, as `KorytaPeople` keeps it: the site's own reading
        of `pageIsPublic`, which can trail a publish by a recompute.
        """
        people = KorytaPeople(self.args.koryta_date).read_or_process(ctx)
        if people.empty or "is_public" not in people:
            return set()
        return set(people.loc[is_public(people["is_public"]), "id"].astype(str))

    def noted_pages(self, ctx: Context) -> dict[str, frozenset[str]]:
        """The kinds of the note entries still open on each page the export
        shows one on: "missing", "change_request", or a "source" an admin
        marked unresolved (`KorytaNotes`)."""
        notes = KorytaNotes(self.args.koryta_date).read_or_process(ctx)
        if notes.empty or "node_id" not in notes:
            return {}
        kinds: dict[str, set[str]] = collections.defaultdict(set)
        for note in notes[notes["open"].astype(bool)].itertuples():
            kinds[str(note.node_id)].add(str(note.kind))
        print(
            f"Open notes on {len(kinds)} pages, "
            f"{sum(MISSING in k for k in kinds.values())} of them saying data "
            f"is missing"
        )
        return {page: frozenset(k) for page, k in kinds.items()}

    def only_changed(self, ctx: Context, people: list[Person]) -> list[Person]:
        """The payloads that would write something, and a note of what.

        Filtering here rather than in the uploader keeps the decision next to
        the data it is made from: the snapshot is a pipeline output like any
        other, and a run that drops nine payloads in ten should say so where
        the rest of the pipeline's reporting is.
        """
        snapshot = self.site_snapshot(ctx)

        changed = []
        reasons: typing.Counter[str] = collections.Counter()
        for person in people:
            person_reasons = snapshot.changes(asdict(person))
            reasons.update(person_reasons)
            # Counted above whatever happens, so a run says what it is leaving
            # behind; only a reason that is a *write* keeps the payload.
            if not set(person_reasons) - INFORMATIONAL_REASONS:
                continue
            changed.append(person)

        print(
            f"{len(changed)} of {len(people)} payloads differ from koryta.pl; "
            f"dropping {len(people) - len(changed)} that would write nothing. "
            f"What the rest would write:"
        )
        # Listed with the rest, and marked, because it is the one line here
        # that is not about this run: a candidacy the site cannot place is a
        # region node missing or a constituency PKW never published, and no
        # number of uploads will fix either.
        for reason, count in reasons.most_common():
            note = (
                " (dropped by the ingest, not written)"
                if reason in INFORMATIONAL_REASONS
                else ""
            )
            print(f"  {count:6d}  {reason}{note}")
        return changed

    def only_on_koryta(self, ctx: Context, payloads: list[Person]) -> list[Person]:
        """The payloads for people who already have a page, and only those.

        `/api/ingest/person` creates a new node whenever `lookupPersonDoc`
        misses, so every payload it cannot resolve is a person added rather than
        restated. Of the 101,413 payloads `--all` emits, 4,383 match -
        submitting the lot would take the collection from 6,115 people to
        ~103,000.

        Asking whether the *name* is on the site, which is what this did, is a
        looser question than the one the ingest asks, and the gap is not
        academic: the lookup also requires the page's register link to agree
        with the payload's, and every one of the 105 people the 2026-09-12 run
        created was a name the site already had, on a page carrying a different
        link.
        """
        return matching_one_page(payloads, self.site_snapshot(ctx))

    def not_on_koryta(self, ctx: Context, payloads: list[Person]) -> list[Person]:
        """The payloads for people who have no page yet, and only those.

        The other half of `only_on_koryta`, off the same lookup: where that one
        keeps what `lookupPersonDoc` resolves, this keeps what it misses, which
        is precisely the set the ingest would add. It is how a query becomes an
        upload of the people it names that koryta.pl does not have - the 105 of
        the 2026-09-12 run were exactly this, submitted by accident.

        A page whose register link disagrees with the payload's is a miss, so
        somebody is "not on koryta" here even where the site has their name.
        That is the ingest's own reading: two links are two humans.
        """
        return missing_from_koryta(payloads, self.site_snapshot(ctx))

    def map_person_payload(self, ctx: Context, row: pd.Series) -> Person:
        def get_scalar(key):
            val = row.get(key)
            if isinstance(val, (list, np.ndarray)):
                if len(val) > 0:
                    return val[0]
                return None
            return val

        # The surnames of the PKW records and the Wikipedia article matched to
        # this person, which hyphenate a double surname the register spaces.
        surnames = [
            *as_sequence(row.get("pkw_last_names")),
            get_scalar("wiki_last_name"),
        ]

        def get_name(key):
            """`get_scalar`, except that a list is settled by `canonical_name`,
            and either takes the hyphen of a double surname from `surnames`."""
            val = row.get(key)
            if isinstance(val, (list, np.ndarray)):
                return canonical_name(val, surnames)
            if isinstance(val, str):
                return hyphenate_surname(val, surnames)
            return val

        name = (
            get_name("name")
            or get_name("full_name")
            or get_name("fullname")
            or get_name("krs_name")
            or get_name("base_full_name")
            or "Unknown Payload"
        )
        # Whichever column wins the fallback above is what the ingest names the
        # node, and the columns disagree on case: the PKW-merged `full_name` is
        # a shouted surname by convention and some of what the company register
        # returns is in full capitals. Five people have a page that shouts their
        # name because of it. `format_person_name` leaves a name already in the
        # capitalised form untouched, so this renames nobody else.
        if isinstance(name, str):
            name = format_person_name(name)

        companies = _extract_companies(row)
        elections = _extract_elections(row)
        # The press lists used to supply these two; nothing does now.
        sources: list[Source] = []
        content = ""
        # The committees name everybody who ever stood for one, and PKW's
        # membership and backing statements name more - less the candidacies
        # that put the person in two places at once.
        party = parties_from_candidacies(elections)
        main = main_party(elections, party)

        wiki_name = get_scalar("wiki_name")
        wikipedia_url = get_scalar("wikipedia") or get_scalar("wiki_url")
        if not wikipedia_url and wiki_name and isinstance(wiki_name, str):
            wikipedia_url = (
                f"https://pl.wikipedia.org/wiki/{wiki_name.replace(' ', '_')}"
            )

        birth_date = _iso_date(get_scalar("birth_date"))

        prints = pesel_prints(row)
        rejestr_id = one_register_entry(as_sequence(row.get("rejestrio_id")))
        if len(prints) > 1:
            two_pesels[str(name)] += 1
        # Somebody only an odpis names has none. The ingest finds them by their
        # name and birth date; the PESEL that keys them stays here.
        rejestrIo = f"https://rejestr.io/osoby/{rejestr_id}" if rejestr_id else None

        # The page this person is already on, where `people_merged` could say so
        # without guessing. It is the site's own primary key, so the ingest can
        # match on it outright instead of inferring identity from a name or even
        # from the register link - which 868 pages do not carry.
        #
        # Not for somebody with no register entry: `people_merged` found their
        # page by the name alone, and taken at its word the id would put them on
        # a namesake's page born on another day. The ingest decides by the name
        # and the birth date together (`lookupPersonDoc`).
        koryta_id = get_scalar("koryta_id") if rejestr_id else None
        if isinstance(koryta_id, float) and math.isnan(koryta_id):
            koryta_id = None
        koryta_id = str(koryta_id) if koryta_id else None

        return Person(
            name=name,
            content=content,
            companies=companies,
            elections=elections,
            sources=sources,
            parties=party,
            mainParty=main,
            wikipedia=wikipedia_url,
            rejestrIo=rejestrIo,
            korytaId=koryta_id,
            birthDate=birth_date,
        )


def _iso_date(value: typing.Any) -> str | None:
    """A birth date as `YYYY-MM-DD`, or None when there is not one.

    The column arrives in whatever shape the join left it: an ISO string from
    `people_krs_merged`, a `Timestamp` once pandas has parsed a frame, `NaT` or
    `NaN` for a person nobody has a date for. `pd.isna` is what recognises all
    three absences - `not value` does not, because `NaT` is truthy.

    Anything that does not parse is dropped rather than passed on. The ingest
    would reject it anyway, and a person is worth storing without a birth date.
    """
    if value is None or (not isinstance(value, (list, np.ndarray)) and pd.isna(value)):
        return None
    if isinstance(value, str):
        text = value.strip()[:10]
        try:
            return date.fromisoformat(text).isoformat()
        except ValueError:
            return None
    if isinstance(value, (datetime, date)):
        return (
            value.date().isoformat()
            if isinstance(value, datetime)
            else value.isoformat()
        )
    parsed = pd.to_datetime(value, errors="coerce")
    return None if pd.isna(parsed) else parsed.date().isoformat()


def _extract_companies(row: pd.Series) -> list[Company]:
    """The person's posts, each spell once (`one_row_per_spell`), in the same
    order every build (`post_order`).

    `employment` is a duckdb `list` aggregate with no order
    (`analysis.utils.tables.create_people_table`), and a rebuild hands its
    items over in another one. A payload listing them as they came changed
    from night to night with nothing in it changed: of the 9,208 pages both
    the 2026-10-13 and 10-14 nights planned, 3,369 differed in that alone, and
    the night took each for a payload it had not sent yet
    (`jobs.people_import.payload_hash`). Sorted before they are collapsed, so
    which row of a spell is kept does not hang on that order either.
    """
    companies = []
    company_list = row.get("companies") or row.get("employment")
    if isinstance(company_list, (list, np.ndarray)):
        for c in company_list:
            if isinstance(c, dict):
                c_krs = c.get("krs") or c.get("employed_krs")
                companies.append(
                    Company(
                        krs=c_krs,
                        role=c.get("role")
                        or c.get("function")
                        or c.get("employed_role"),
                        start=c.get("start") or c.get("employed_start"),
                        end=c.get("end") or c.get("employed_end"),
                    )
                )
    return one_row_per_spell(sorted(companies, key=post_order))


def post_order(company: Company) -> list[tuple[bool, str]]:
    """Where a post goes in a payload: by company, role, start and end, a
    missing one before any other. Compared as text, so that a None never
    meets a string in a comparison."""
    values = (company.krs, company.role, company.start, company.end)
    return [(value is not None, str(value)) for value in values]


def one_row_per_spell(companies: list[Company]) -> list[Company]:
    """The employment rows with each spell stated once.

    `EDGE_SEMANTICS` keys an employment on the company, the role and the day
    it began; the end is learned later and fills in the spell it closes. So
    two rows agreeing on those three are one spell. The ingest stores a row
    per row, though - `findEdgeOrCreate` places the n-th row of an identity on
    the n-th stored edge, so the second row is a second edge - and a payload
    that carries one spell twice writes it twice. Every people plan from
    2026-10-06 to 2026-10-10 had two such people, both on the Polskie LNG board
    (0000345690) from 2015-08-28 with an extra row ending that same day: Robert
    Marian Soszyński, who left on 2016-03-14, and Jan Chadam, on 2017-10-11.
    The 10-07 run stored Soszyński's spell twice in one request
    (`test_one_spell_of_employment_is_stored_once`).

    The rows collapse onto the first, which keeps the end that says the most:
    a closed one over an open one, since the register lists a current job with
    no end, and the later of two. Collapsed here rather than in the ingest so
    that `SiteSnapshot` predicts against the payload that is sent, and which
    stored copy a row's end lands on (`fillAnnotations`) no longer depends on
    the order the rows came in.

    Two rows with no start are one spell as well. The ingest reads them as one
    identity - a missing `start_date` is a null in `edgeIdentity` - so it would
    store the second as a second copy, which the invariant above counts as a
    duplicate. An undated row is never folded into a dated one, though:
    `employed` is not enrichable, because a missing start means nobody knows
    when the spell began. The 10-10 payloads carry no undated row.
    """
    rows: list[Company] = []
    first_of: dict[tuple, int] = {}
    for company in companies:
        spell = (company.krs, company.role or None, day_of(company.start))
        if spell not in first_of:
            first_of[spell] = len(rows)
            rows.append(company)
            continue
        kept = rows[first_of[spell]]
        rows[first_of[spell]] = replace(kept, end=later_end(kept.end, company.end))
    return rows


def later_end(one: typing.Any, other: typing.Any) -> typing.Any:
    """Of two ends of one spell, the one that says the most: an end over none,
    and the later of two (`one_row_per_spell`)."""
    first, second = day_of(one), day_of(other)
    if first is None:
        return other
    if second is None:
        return one
    return other if second > first else one


def _committee(value: typing.Any) -> str | None:
    """The electoral committee a candidacy was run under, or None.

    The column is called ``party`` in the PKW tables and holds the committee's
    full name. It was previously passed through ``str()``, which turns a missing
    one into the literal string ``"None"`` - a value that survives the
    uploader's null-stripping and would have been stored on the edge as though
    somebody had stood for a committee of that name.
    """
    if value is None or (isinstance(value, float) and math.isnan(value)):
        return None
    text = str(value).strip()
    if not text or text in {"None", "nan"}:
        return None
    return text


def _present(value: typing.Any) -> str | None:
    """A text column's value, or None where the row has none: KBW's dates and
    reasons on a candidacy, read as `_committee` reads a committee."""
    return _committee(value)


def _elected(value: typing.Any) -> bool | None:
    """Whether PKW recorded this candidacy as winning, or None if it did not say.

    Spelled out rather than left to truthiness, because every shortcut here
    fails in the same direction - towards calling somebody a winner. The merged
    column is a VARCHAR holding ``"TRUE"`` or ``"FALSE"`` (`headers.py` writes
    it through ``parse_yes_no``), and ``"FALSE"`` is a non-empty string, so
    ``if value`` reads a recorded loss as a win. A jsonl round trip through
    pandas turns a missing value into a float NaN, which is truthy too.

    A value nobody recognises is None rather than False, for the reason the
    field is tri-state at all: not knowing is not the same as losing.
    """
    if value is None or isinstance(value, float) and math.isnan(value):
        return None
    if isinstance(value, bool):
        return value
    text = str(value).strip().upper()
    if text in {"TRUE", "T", "1"}:
        return True
    if text in {"FALSE", "F", "0"}:
        return False
    return None


def _office(election: typing.Mapping) -> str | None:
    """The seat a local candidacy was for ("Rada miasta", "Wójt"...), sent in
    place of „Samorząd” wherever `person_pkw` knows it - see
    `scrapers.pkw.offices`. None for any other election, and for a local one
    whose office nothing says."""
    if str(election.get("election_type")).lower() != "samorządu":
        return None
    office = _committee(election.get("office"))
    return office if office in LOCAL_OFFICES else None


def _extract_elections(row: pd.Series) -> list[Election]:
    elections = []
    elec_list = row.get("elections")
    if isinstance(elec_list, (list, np.ndarray)):
        for e in elec_list:
            if isinstance(e, dict):
                teryt_val = candidacy_teryt(e)

                committee = _committee(e.get("party"))
                year = str(e.get("election_year")) if e.get("election_year") else None
                party_member = _committee(e.get("party_member"))
                supported_by = _committee(e.get("supported_by"))
                seat_from = _present(e.get("seat_from"))
                election_payload = Election(
                    election_type=_office(e)
                    or get_election_type(str(e.get("election_type"))),
                    committee=committee,
                    election_year=year,
                    party=party_of_candidacy(committee, year),
                    party_from_committee=bool(parties_of_committee(committee, year)),
                    # A candidate who took a seat over from the list holds it
                    # as one elected (decision on 2026-11-29).
                    elected=True if seat_from else _elected(e.get("candidacy_success")),
                    party_member=party_member,
                    member_parties=parties_of_statement(party_member) or None,
                    supported_by=supported_by,
                    backing_parties=parties_of_statement(supported_by) or None,
                    end_date=_present(e.get("mandate_end")),
                    end_reason=_present(e.get("end_reason")),
                    seat_from=seat_from,
                )
                if teryt_val:
                    if len(teryt_val) == 4 and teryt_val.endswith("00"):
                        teryt_val = teryt_val[:2]
                    election_payload.teryt = teryt_val

                elections.append(election_payload)
    return elections


def identifiable(people_df: pd.DataFrame) -> tuple[pd.DataFrame, int]:
    """The rows the ingest can tell apart, and how many were left out.

    A rejestr.io entry identifies a person outright. Somebody only an odpis
    names has none: the pipeline knows them by their PESEL
    (`analysis.people_krs_merged.person_keys`), which never leaves it, and the
    ingest finds them by their name and the full birth date the PESEL gives
    (`lookupPersonDoc`). They were left out of every payload build until the
    ingest could: 6,475 people on 2026-10-09, 2,274 of them in a current seat.

    A row with neither an entry nor a full birth date would be matched by the
    name alone, onto any namesake's page; it is still left out, and counted.
    `PeopleKRSMerged` keeps nobody without a birth date, so there should be
    none.
    """
    if people_df.empty or "rejestrio_id" not in people_df:
        return people_df, 0
    linked = registered(people_df)
    dated = (
        people_df["birth_date"].map(lambda value: _iso_date(value) is not None)
        if "birth_date" in people_df
        else pd.Series(False, index=people_df.index)
    )
    kept = linked | dated
    left_out = int((~kept).sum())
    print(
        f"{int((kept & ~linked).sum())} people only an odpis names go by "
        f"their name and birth date"
        + (
            f"; leaving out {left_out} with neither a rejestr.io entry nor a birth date"
            if left_out
            else ""
        )
    )
    return people_df[kept], left_out


def registered(people_df: pd.DataFrame) -> pd.Series:
    """Which rows carry a rejestr.io entry: the ones `map_person_payload`
    gives a `rejestrIo` (`one_register_entry`)."""
    if "rejestrio_id" not in people_df:
        return pd.Series(False, index=people_df.index, dtype=bool)
    return (
        people_df["rejestrio_id"]
        .map(lambda ids: any(str(value) for value in as_sequence(ids)))
        .astype(bool)
    )


def pesel_prints(row: pd.Series) -> frozenset[str]:
    """The PESEL fingerprints a row carries: one, none, or - two people
    collapsed into one row - several. Never written out (`identifiable`)."""
    return frozenset(
        str(value) for value in as_sequence(row.get("pesel_fingerprint")) if value
    )


def report_shared_pesel(payloads: list[Person], rows: list[pd.Series]) -> None:
    """Name the rejestr.io entries sent as people of their own that share a
    PESEL with another: rejestr.io listing somebody twice.

    Two entries are never one person to the pipeline, nor merged by it
    (rejestr-io-entry-is-one-person), so each goes under its own entry, and
    may get a page of its own. Whether those pages are one person's is for a
    reviewer, who merges them by hand. Names the entries, never the PESEL.
    """
    entries: dict[str, set[str]] = collections.defaultdict(set)
    for payload, row in zip(payloads, rows):
        entry = register_entry(payload.rejestrIo)
        if entry is not None:
            for printed in pesel_prints(row):
                entries[printed].add(entry)
    shared = sorted(
        ", ".join(sorted(ids, key=by_number))
        for ids in entries.values()
        if len(ids) > 1
    )
    if shared:
        print(
            f"{len(shared)} PESELs are two rejestr.io entries or more, each sent "
            f"as a person of its own for a reviewer to merge their pages: "
            + "; ".join(shared[:COLLAPSED_PEOPLE_REPORTED])
        )


#: Payloads left out for landing on somebody else's page, by name.
another_pesel: typing.Counter[str] = collections.Counter()


def another_pesels_page(
    snapshot: SiteSnapshot,
    payload: Person,
    prints: typing.AbstractSet[str],
    prints_of_register: typing.Mapping[str, typing.AbstractSet[str]],
) -> bool:
    """Whether the payload would land on the page of a rejestr.io entry whose
    PESEL is not this person's, and so is left out (counted in
    `another_pesel`).

    It happens by name and birth date: somebody only an odpis names, born the
    same day as a namesake whose page links an entry the odpisy give another
    PESEL. The ingest, which never sees a PESEL, would take them for one
    person; here they are two, so the payload waits for a reviewer to make a
    page by hand rather than writing onto the namesake's.
    """
    if not prints:
        return False
    page = snapshot.person_for(asdict(payload))
    if page is None:
        return False
    linked = register_entry(field(page, "rejestrIo"))
    theirs = prints_of_register.get(linked) if linked else None
    if not theirs or theirs & prints:
        return False
    another_pesel[str(payload.name)] += 1
    return True


#: The columns a person's name may be read from, in `map_person_payload`'s order.
NAME_COLUMNS = ("name", "full_name", "fullname", "krs_name", "base_full_name")


def row_is_about(row: pd.Series, target: PageTarget) -> bool:
    """Whether an Extract row may be about the page a button was pressed on,
    before it is made a payload: a post at the company; for a person, the page
    id, the register entry or the name; for a list of people, one of the
    entries it names. Loose on purpose - `for_person` decides who the page is
    about, off the payloads, as the ingest would."""
    if target.kind == "company":
        return target.krs in employment_krs(
            row.get("employment") if "employment" in row else row.get("companies")
        )
    if target.kind == "people":
        return not target.registers.isdisjoint(
            str(value) for value in _cell_values(row.get("rejestrio_id"))
        )
    koryta_id = row.get("koryta_id")
    if isinstance(koryta_id, str) and koryta_id == target.node_id:
        return True
    if target.register is not None and target.register in {
        str(value) for value in _cell_values(row.get("rejestrio_id"))
    }:
        return True
    # By the names the ingest agrees (`names_agree`, its `namesAgree`), which
    # with the birth date is what it lands a person on a page by. Compared as
    # one spelling, a row writing the page's double surname with a space, or
    # leaving out a middle name, never reached `for_person`: Michał Andrzej
    # Tuszyński-Sikora's page links an entry no row of 10-29 holds, and his
    # odpis spells him "Tuszyński Sikora", born the day the page stores.
    # `for_person` still decides, by the date.
    if not target.name.strip():
        return False
    return any(
        isinstance(value, str) and names_agree(value, target.name)
        for column in NAME_COLUMNS
        for value in _cell_values(row.get(column))
    )


def _cell_values(value: typing.Any) -> list:
    """A cell holding one value or a list of them, as a list."""
    if isinstance(value, (str, int)):
        return [value]
    return as_sequence(value)


def identified_by(snapshot: SiteSnapshot, payload: typing.Mapping) -> bool:
    """Whether `person_for` would resolve this payload by something that is an
    identity, rather than falling back to the name.

    The first three branches of `lookupPersonDoc`, in its order: the node id,
    the register link, then the name together with the full birth date. A
    name alone is not on that list - it is what 170 people are filed under two
    pages each by.
    """
    return snapshot.resolve(payload).how in IDENTIFIED


def matching_one_page(payloads: list[Person], snapshot: SiteSnapshot) -> list[Person]:
    """The payloads the ingest would land on a page rather than create.

    `SiteSnapshot.resolve` is `lookupPersonDoc` transcribed, so it is the only
    thing that can answer this: the ingest resolves by node id, then by
    register link, then by name and birth date, and only then by the name -
    and a page whose register link *disagrees* with the payload's is not a
    match at all, however the two names are spelled.

    The name fallback is the one branch that can still pool two people onto one
    page, and it only fires where neither side has a register link to go on.
    There a name has to serve as the identifier, so it is trusted only where it
    names one person in the payloads *and* one page on the site. Where it names
    several the payload is dropped rather than resolved: which of four Piotr
    Mrozińskis a page is about is not a question the payloads can answer, and a
    wrong candidacy on a real page is a worse outcome than a missing one.

    A name and a birth date pool two people only where another payload reaches
    the same page, by them or by anything else; the one that came by them is
    dropped then, for the same reason, and so is one that came by a name and a
    job the page holds (`BY_NAME_AND_JOB`). So is a payload the ingest would
    hold back. Every count is reported, because they are the part of the
    backlog a run leaves.
    """
    candidates = collections.Counter(person.name for person in payloads)
    resolved = [snapshot.resolve(asdict(person)) for person in payloads]
    # How many payloads reach each page, by whatever means.
    reaching = collections.Counter(
        str(found.page.get("id")) for found in resolved if found.page is not None
    )

    result: list[Person] = []
    created = 0
    held: typing.Counter[str] = collections.Counter()
    ambiguous: set[str] = set()
    for person, found in zip(payloads, resolved):
        if found.held:
            held[found.how] += 1
        elif found.page is None:
            created += 1
        elif found.how in (BY_NAME_AND_DATE, BY_NAME_AND_JOB):
            if reaching[str(found.page.get("id"))] == 1:
                result.append(person)
            else:
                ambiguous.add(person.name)
        elif found.how in IDENTIFIED:
            result.append(person)
        elif candidates[person.name] == 1 and snapshot.people_named[person.name] == 1:
            result.append(person)
        else:
            ambiguous.add(person.name)

    print(
        f"{len(result)} of {len(payloads)} payloads land on a page the site "
        f"already has; {created} would be created by the ingest and are "
        f"dropped, {len(ambiguous)} names left alone as several people share them"
        + "".join(f"; {count} {how}" for how, count in sorted(held.items()))
    )
    return result


def missing_from_koryta(payloads: list[Person], snapshot: SiteSnapshot) -> list[Person]:
    """The payloads the ingest would create a page for rather than land.

    `person_for` missing is the whole test - it is `lookupPersonDoc`, and a
    miss there is what makes the ingest call `createNode`. So this is exactly
    the complement of `matching_one_page`'s first branch, and the two filters
    cannot disagree about who is on the site.

    What has to be guarded is the run creating a collapsed page by itself. The
    payloads are uploaded one after another, so the second of two namesakes is
    looked up against a site that already holds the first, and there the name
    fallback fires: it lands on the page just created unless *both* sides carry
    a register link and the two disagree. A name several payloads share is
    therefore only safe where every one of them has a link; otherwise the group
    is dropped whole, because which of them the merged page would be about is
    not a question the payloads can answer.

    Namesakes the site already has separate pages for are not this case - those
    payloads resolve, so they never reach here.

    A payload with a birth date lands on a page just created only where the
    name agrees and the day is the same (`lookupByNameAndBirthDate`), so two of
    them collide only then, and only where one of the two has no register link
    for the ingest to tell them apart by - which one is left out, its linked
    namesake sent (`born_namesakes`). A payload the ingest would hold back
    is no new person either: it is left out, and counted.
    """
    unlinked_names = {
        person.name for person in payloads if field(asdict(person), "rejestrIo") is None
    }
    candidates = collections.Counter(person.name for person in payloads)
    colliding = born_namesakes(
        [person for person in payloads if person.birthDate is not None]
    )

    result: list[Person] = []
    stored_count = 0
    held: typing.Counter[str] = collections.Counter()
    ambiguous: set[str] = set()
    for person in payloads:
        found = snapshot.resolve(asdict(person))
        if found.held:
            held[found.how] += 1
        elif found.page is not None:
            stored_count += 1
        elif id(person) in colliding:
            ambiguous.add(f"{person.name} {person.birthDate}")
        elif (
            person.birthDate is None
            and candidates[person.name] > 1
            and person.name in unlinked_names
        ):
            ambiguous.add(person.name)
        else:
            result.append(person)

    print(
        f"{len(result)} of {len(payloads)} payloads name somebody the site "
        f"does not have; {stored_count} already have a page and are dropped, "
        f"{len(ambiguous)} names left alone as several payloads share them "
        f"with no register link to tell them apart"
        + "".join(f"; {count} {how}" for how, count in sorted(held.items()))
    )
    return result


def safe_by_name_and_date(
    payloads: list[Person], snapshot: SiteSnapshot
) -> list[Person]:
    """The payloads, less those of the people only an odpis names that
    `matching_one_page` and `missing_from_koryta` would both leave out.

    For a run given no scope, which sends the stored and the new together.
    Somebody without a rejestr.io entry goes by their name and birth date, so
    they wait where the ingest would hold them, where another payload reaches
    the page they would land on, or where the page is to be made in the same
    run for a namesake born that day (`born_namesakes`). A payload with an
    entry goes as it always has. Counted, by why.
    """
    resolved = [snapshot.resolve(asdict(person)) for person in payloads]
    reaching = collections.Counter(
        str(found.page.get("id")) for found in resolved if found.page is not None
    )
    colliding = born_namesakes(
        [person for person in payloads if person.birthDate is not None]
    )
    kept: list[Person] = []
    left: typing.Counter[str] = collections.Counter()
    for person, found in zip(payloads, resolved):
        if register_entry(person.rejestrIo) is not None:
            kept.append(person)
        elif found.held:
            left[found.how] += 1
        elif found.page is None and id(person) in colliding:
            left["one name and birth date with another payload"] += 1
        elif found.page is not None and reaching[str(found.page.get("id"))] > 1:
            left["a page another payload reaches"] += 1
        else:
            kept.append(person)
    unlinked = sum(register_entry(person.rejestrIo) is None for person in payloads)
    print(
        f"{unlinked - sum(left.values())} of {unlinked} people only an odpis "
        f"names go by name and birth date"
        + "".join(f"; {count} left out: {why}" for why, count in sorted(left.items()))
    )
    return kept


def born_namesakes(payloads: list[Person]) -> set[int]:
    """The payloads (by `id`) to hold back so the ingest cannot put two of them
    on one page: born the same day, under names that agree (`names_agree`),
    and not both carrying a register link - two links are two people to the
    ingest.

    Of such a pair, the one without a link is held and the one with it goes.
    The linked payload makes a page carrying its link and the date, which its
    namesake would land on by name and birth date. Held, the namesake is not
    there to; on the next run it reaches by name and date the page the other's
    link reaches, which `matching_one_page` leaves alone. Holding both, as
    this did, kept a register entry off the site for a stranger sharing its
    name and birthday: 2 of the 6 payloads it held on 2026-10-10.
    """
    groups: dict[tuple[str, str, str], list[Person]] = collections.defaultdict(list)
    for person in payloads:
        words = normalize_person_name(person.name).split()
        if words:
            groups[(words[0], words[-1], str(person.birthDate))].append(person)
    colliding: set[int] = set()
    for group in groups.values():
        for i, one in enumerate(group):
            for other in group[i + 1 :]:
                if one.rejestrIo and other.rejestrIo:
                    continue
                if names_agree(one.name, other.name):
                    colliding.update(
                        id(person) for person in (one, other) if not person.rejestrIo
                    )
    return colliding


def party_of_candidacy(committee: str | None, year: str | None = None) -> str | None:
    """The one party to put on the candidacy's own edge, or None.

    A stored `election` edge holds a single `party`, which is what the person's
    page shows next to the region they stood in. Only an unambiguous committee
    fills it: a coalition stands for both its parties, and naming one of them on
    the edge would read as a fact about which of the two the candidate belongs
    to - which is exactly what a joint list does not say. Those keep their
    `committee` and no party.

    `year` is the election's, as `parties_of_committee` reads it.
    """
    parties = parties_of_committee(committee, year)
    return parties[0] if len(parties) == 1 else None


def parties_from_candidacies(elections: list[Election]) -> list[str]:
    """Which parties a person's candidacies put them with.

    The committee a candidacy was run under was long the only party evidence
    read off PKW: before it, `parties` came entirely from two hand-copied press
    lists of a few hundred names, which is why only 864 of 6077 people had one
    and why reviewers keep leaving notes that say nothing but "PIS".

    A joint list gives the partner the person's own record names, and every
    partner only where nothing does (`list_parties`).

    PKW also records what the candidate declared about their own membership,
    and which party or organisation backed the candidacy - on a voters'
    committee's list too, whose name names no party. Both count (Szymon,
    2026-11-11: the site's parties mean affiliation in the broad sense), and
    the candidacy carries which of the three it was, for the page to tell
    apart.

    In the order the site stores them in, `party_sort_key`'s: „Inne” after the
    parties it is the remainder of.

    Not from a candidacy that shares an election with one somewhere else
    (`in_two_places`): one of the two is a namesake's, and nothing says which.
    The candidacies themselves reach the site unpublished, for a reviewer to
    judge, but `parties` does not wait for one: on a live page the ingest
    approves the union along with the update. Since `split_records_by_place`
    (2026-10-11) gives a person every part of a PKW record two people stood
    in, that would have put a namesake's party live on 12 published pages of
    the 2026-10-10 inputs - SLD on the page of Rafał Mucha of Gryfino, a PiS
    Sejm candidate, from the other Rafał Marek Mucha born 1972, who stood in
    powiat miechowski in 2010 while he stood in powiat gryfiński.
    """
    clashing = in_two_places(elections)
    counted = [
        election for index, election in enumerate(elections) if index not in clashing
    ]
    named = named_parties(counted)
    parties: set[str] = set()
    for election in counted:
        parties.update(list_parties(election, named))
        parties.update(election.member_parties or [])
        parties.update(election.backing_parties or [])
    return sorted(parties, key=party_sort_key)


def named_parties(elections: list[Election]) -> set[str]:
    """The parties a person's own record names, joint lists aside: the lists
    of one party they stood on, and PKW's statements of their membership and
    backing on any of their candidacies."""
    named: set[str] = set()
    for election in elections:
        if not partners_of_committee(election.committee, election.election_year):
            named.update(
                parties_of_committee(election.committee, election.election_year)
            )
        named.update(election.member_parties or [])
        named.update(election.backing_parties or [])
    return named


def list_parties(election: Election, named: set[str]) -> list[str]:
    """The parties a candidacy's list gives the person.

    A list of one party gives that party. A joint list gives the partner the
    candidate's own record names (decision on 2026-12-09): PKW's membership or
    backing statement on this candidacy, or else `named`, what the person's
    other lists and statements say. Only where nothing names a partner does it
    give what `parties_of_committee` reads it as, which is every partner but on
    Koalicja Obywatelska's lists, read as PO.

    So a PO councillor who stood on a 2002 PO-PiS sejmik list stays PO, and a
    PSL member on Trzecia Droga's list is not Polska 2050 as well.
    """
    year = election.election_year
    partners = partners_of_committee(election.committee, year)
    if not partners:
        return parties_of_committee(election.committee, year)
    stated = {*(election.member_parties or []), *(election.backing_parties or [])}
    for evidence in (stated, named):
        own = [party for party in partners if party in evidence]
        if own:
            return own
    return parties_of_committee(election.committee, year)


def main_party(elections: list[Election], parties: list[str]) -> str | None:
    """Which of the person's parties the site counts them under, where they
    hold two or more (decision on 2026-11-28): their newest candidacy's.

    Years are read newest first. A candidacy names the party its candidate
    declared, or failing that its list's. The first year whose candidacies
    name exactly one of the person's parties decides. A joint list names the
    partner it gives (`list_parties`), or one the person still holds where they
    no longer hold that. Where that is two, Trzecia Droga's PSL and Polska
    2050, it narrows the choice to those for the older years, so a PiS run of
    2018 cannot decide it. Backings are read the same way, last.

    None where the person holds one named party or none, which the site reads
    off the list itself (`mainPartyOf` in frontend/shared/mainParty.ts), and
    where nothing settles it: two single-party lists in one year, or a joint
    list and nothing older between its parties. A person chooses then.

    Not from a candidacy in two places at once, which `parties_from_candidacies`
    leaves out too.
    """
    named = sorted(party for party in parties if party != OTHER_PARTY)
    keys = {party_key(party) for party in named}
    if len(keys) < 2:
        return None

    clashing = in_two_places(elections)
    counted = [
        election for index, election in enumerate(elections) if index not in clashing
    ]
    on_record = named_parties(counted)
    by_year: dict[str, list[Election]] = collections.defaultdict(list)
    for election in counted:
        if election.election_year:
            by_year[election.election_year].append(election)

    def first_naming(statements: list[set[str]], choice: set[str]) -> set[str]:
        """What the first statement naming any of `choice` names of it."""
        for statement in statements:
            found = {party_key(party) for party in statement} & choice
            if found:
                return found
        return set()

    def narrowed(
        choice: set[str], says: typing.Callable[[Election], list[set[str]]]
    ) -> set[str]:
        """`choice` as the candidacies narrow it, newest year first; empty
        where one year names two of it apart."""
        for year in sorted(by_year, reverse=True):
            named_then = [
                found
                for election in by_year[year]
                if (found := first_naming(says(election), choice))
            ]
            if not named_then:
                continue
            singles = {next(iter(found)) for found in named_then if len(found) == 1}
            if singles:
                return singles if len(singles) == 1 else set()
            choice = set().union(*named_then)
        return choice

    choice = narrowed(
        keys,
        lambda election: [
            set(election.member_parties or []),
            set(list_parties(election, on_record)),
            set(parties_of_committee(election.committee, election.election_year)),
        ],
    )
    if len(choice) > 1:
        choice = narrowed(
            choice, lambda election: [set(election.backing_parties or [])]
        )
    if len(choice) != 1:
        return None
    (key,) = choice
    return next(party for party in named if party_key(party) == key)


def main_party_on_page(snapshot: SiteSnapshot, payload: Person) -> str | None:
    """`main_party` among the parties the page will hold: the ones a person
    set there, or the stored ones beside the payload's. A press list gave
    some pages a party no candidacy names, and a reviewer took Polska 2050
    off some Trzecia Droga candidates' pages, which settles them."""
    stored = snapshot.person_for(asdict(payload))
    if stored is None:
        return payload.mainParty
    held = [
        party for party in as_sequence(stored.get("parties")) if isinstance(party, str)
    ]
    if stored.get("partiesSource") != "manual":
        held = [*held, *(payload.parties or [])]
    return main_party(payload.elections, sorted(set(held), key=party_sort_key))


def in_two_places(elections: list[Election]) -> set[int]:
    """The candidacies that share an election with one in another place.

    By their position in `elections`. One place per election: somebody who
    stands in two places in one election is two people, the rule
    `test_nobody_stands_in_two_places_at_once` counts on the site. A code
    another one starts with is not a second place - a sejmik candidacy and a
    council one in the same województwo - and a candidacy with no code, as on
    the European lists, is in none.

    An election is a year and the kind of election the office is filled in
    (`election_kind`), which is how that test groups the site's candidacies
    (`election_stood_in` reads a named office the same way, and a payload's
    candidacy always names one): the Sejm and the Senat of one year are one
    parliamentary election, and every local office of one year, „Samorząd”
    included, is one local election. Until 2026-10-30 this keyed by the office,
    as `_extract_elections` names it, so a Warsaw namesake's 2024 Rada
    dzielnicy run never met Kamil Klimek's Rada miasta run in Suwałki, and its
    Trzecia Droga list gave his page PSL and Polska 2050. On the 2026-10-30
    people_enriched the office key missed a clash in 5,955 rows, and the
    payloads of 37 published pages carried a party only such a clash names.

    A Sejm and a Senat run of one year in one województwo are one place here,
    as they are to that test, though nobody stands for both chambers:
    `test_a_person_stands_once_in_a_national_election` counts such a pair
    once both are published. `split_records_by_place` compares PKW's election
    types, so a Sejm run beside a Senat one does not split a record there.
    Splitting on it would change no payload: on the 2026-10-24 person_pkw it
    splits 21 undated records, and each part keeps the record's name and birth
    year, so it attaches to everyone the record did. The clash is caught here.
    """
    by_election: dict[tuple, list[tuple[int, str]]] = collections.defaultdict(list)
    for index, election in enumerate(elections):
        if election.teryt:
            key = (election.election_year, election_kind(election.election_type))
            by_election[key].append((index, election.teryt))
    clashing: set[int] = set()
    for placed in by_election.values():
        for n, (one, here) in enumerate(placed):
            for other, there in placed[n + 1 :]:
                if not (here.startswith(there) or there.startswith(here)):
                    clashing.update((one, other))
    return clashing


def unmapped_committees(elections: list[Election]) -> list[str]:
    """Committees on a person's candidacies that no party is known for."""
    return [
        election.committee
        for election in elections
        if election.committee
        and not parties_of_committee(election.committee, election.election_year)
    ]


#: What a PKW record or a Wikipedia article may join the parts of a double
#: surname with: a hyphen, an en dash now and then, spaces round either or not.
#: "pakuła - błoch" and "okła – drewnowicz" are hyphens typed loosely, as
#: `surname_key` in `people_merged` already reads them.
SURNAME_SEPARATOR = re.compile(r"[\s–-]+")


def hyphenate_surname(name: str, surnames: typing.Iterable) -> str:
    """The name with its double surname joined by the hyphen its PKW record or
    Wikipedia article writes, where one does.

    The register keeps a double surname as two fields, `nazwiskoICzlon` and
    `nazwiskoIICzlon`, and rejestr.io and the odpis print them with a space
    between, so a page made from them is "Władysław Kosiniak Kamysz": of the
    145,874 people `PeopleKRSMerged` gave on 2026-10-11, 165 had a hyphen in
    the surname and 5,998 a space only. PKW and Wikipedia write the hyphen,
    and a page should carry it too (Szymon, 2026-10-11). 1,187 payloads of
    that day take it, 99 existing pages' titles with them.

    `surnames` are the surnames of the records `people_merged` matched to the
    person (`pkw_last_names`, `wiki_last_name`). Each names the same words as
    the register's surname - the join compares them with every separator
    folded - so where one ends the name, word for word with case aside, the
    gaps between those words that it writes with a dash are written with a
    hyphen. Only the separator changes: the words, their case and their order
    are the register's.

    Where two sources disagree - one PKW record "nowak-rudnik", another
    "nowak rudnik" - a hyphen from any of them wins, whatever order they come
    in. A space is what a source writes when it lost the hyphen, the register
    always, and not a claim against one: 30,943 of PKW's records write a
    surname with a hyphen against 1,296 with a space only, most of those a
    particle ("von essen") no source hyphenates at all. 31 people of
    2026-10-11 had PKW records both ways, Andrzej Żmuda Trzebiatowski among
    them, and two had PKW's space against Wikipedia's hyphen.
    """
    words = name.split()
    joined: set[int] = set()
    for surname in surnames:
        if not isinstance(surname, str):
            continue
        core = re.sub(r"^[\s–-]+|[\s–-]+$", "", surname)
        parts = SURNAME_SEPARATOR.split(core)
        gaps = SURNAME_SEPARATOR.findall(core)
        start = len(words) - len(parts)
        if len(parts) < 2 or start < 1:
            continue
        if [w.casefold() for w in words[start:]] != [p.casefold() for p in parts]:
            continue
        joined.update(
            start + gap
            for gap, between in enumerate(gaps)
            if re.search("[–-]", between)
        )
    if not joined:
        return name
    return words[0] + "".join(
        ("-" if gap in joined else " ") + word for gap, word in enumerate(words[1:])
    )


def canonical_name(
    values: typing.Iterable, surnames: typing.Iterable = ()
) -> str | None:
    """One name for a person whose sources spell them several ways.

    `full_name` is a `list_distinct` aggregate, so a person the register wrote
    down twice arrives with both spellings and duckdb hands them over in hash
    order - which changes when a crawl is added. Taking the first of that was
    how one man became "Andrzej Golimont" one run and "Andrzej Marcin Golimont"
    the next, and so how he became two pages. 7,026 register ids carry two
    spellings differing by exactly that middle name.

    The spellings alone decide, never their order:

    1. the short form, to start from: the fewest words, then not in capitals -
       the register shouts about 14 of these ("GRZEGORZ GWOZDZ"), and a bare
       sort would prefer them because capitals sort first - then the alphabet;
    2. then the fullest spelling that only writes given names into it
       (`adds_middle_names`, case aside): "Andrzej Marcin Golimont" over
       "Andrzej Golimont", and the most of them where there are several.

    The page carries the whole name wherever the register knows it. Where there
    is no room for it - a label on the graph - the site shortens it as it draws
    (`shortPersonName` in `frontend/shared/names.ts`), and a search finds a
    person past their middle name. This used to stop at step 1, so a page
    made from the short form never learned the middle name, the one thing
    that tells two namesakes apart: 5,519 of the 138,693 payloads of
    2026-10-09 come out fuller by step 2.

    Starting from the short form keeps the rest of the choice where it was: a
    spelling with another surname - a maiden name, a typo - is never taken for
    being longer, so step 2 changes no surname and no first name.

    The spelling chosen then takes the hyphen of a double surname from the PKW
    records and the Wikipedia article matched to the person (`surnames`,
    `hyphenate_surname`): "Anna Maria Nowak Rudnik" is "Anna Maria
    Nowak-Rudnik". The steps count and sort the register's spellings, not the
    hyphenated ones. A spelling whose surname the record does not end -
    another surname, a typo, a copy without Polish letters - keeps its space,
    and so a word more than a spelling that took the hyphen; counted after
    hyphenating, "Anna Zawada Rudnik" and "Anna Rudnik", matched to PKW's
    "zawada-rudnik", came out "Anna Rudnik", the first half of her surname
    gone. Only step 2 looks at the hyphenated spellings too, so that one the
    hyphen ends like the short form counts as fuller: "Anna Maria Nowak
    Rudnik" over a short form the register already wrote "Anna
    Nowak-Rudnik", which without PKW's hyphen ended in another word. Past
    that middle name, the hyphen changes nothing but the separator.

    An existing page is renamed by an upload only to write a middle name or a
    surname's hyphen into it (`updatedPerson`, `learns_name`), so this decides
    what a new page is called and what an existing one can grow into, the same
    way every run.
    """
    surnames = list(surnames)
    names = [str(value).strip() for value in values if str(value).strip()]
    if not names:
        return None
    hyphenated = {name: hyphenate_surname(name, surnames) for name in names}
    short = min(names, key=lambda name: (len(name.split()), name.isupper(), name))

    def is_fuller(name: str) -> bool:
        return adds_middle_names(name.casefold(), short.casefold()) or (
            adds_middle_names(hyphenated[name].casefold(), hyphenated[short].casefold())
        )

    return hyphenated[
        min(
            (name for name in names if is_fuller(name)),
            key=lambda name: (-len(name.split()), name.isupper(), name),
            default=short,
        )
    ]


#: How many collapsed rows to name in the run report.
COLLAPSED_PEOPLE_REPORTED = 20

#: Rows whose `rejestrio_id` held more than one entry, by the ids it held.
#: Module level because `map_person_payload` is called per row and the report is
#: for the run: a count only means something next to the size of the run that
#: produced it.
collapsed_people: typing.Counter[str] = collections.Counter()


#: Rows carrying two PESEL fingerprints - two people in one row - by name.
two_pesels: typing.Counter[str] = collections.Counter()


def by_number(entry: str) -> tuple[int, int | str]:
    """Register entries in numeric order where they are numbers, so 1956879
    does not sort before 383093, and the rest after them as text."""
    return (0, int(entry)) if entry.isdigit() else (1, entry)


def one_register_entry(rejestr_ids: typing.Sequence) -> str | None:
    """The register entry to file this row under, of the ones it carries, or
    None for somebody only an odpis names, who has none.

    A row carrying two is two people. Where one PESEL matched both, that is
    rejestr.io listing somebody twice, and `PeopleKRSMerged` keeps the two
    entries two rows (`person_keys`), so it never reaches here. KRS people
    used to be grouped by name and birth *year*, years within one of each
    other smoothed together, so two strangers who shared a name and were born
    a year apart came out as one row holding both their register entries: 913
    rows on 2026-10-07. They are grouped by the register entry now, one row
    each, and this should not see a second entry - the site still holds what
    earlier uploads did, though (`KNOWN_CONTRADICTIONS` in
    `tests/pipelines/test_invariants.py`).

    Nothing here can undo that, and taking one entry is still better than
    inventing a third: what it costs is the second person's identity, which is
    then separated on the site by hand through `/api/nodes/split`.

    **Sorted, which is the part that matters.** The list comes out of duckdb's
    `list_distinct`, whose order is a hash and is neither the input order nor
    stable across runs: adding one crawl reorders it. Taking `[0]` of that meant
    the same collapsed row could be filed under entry A one run and entry B the
    next - and now that `/api/ingest/person` identifies a person by their
    register entry, an id that moves is an id that opens a second page. Numeric
    where the ids are numeric, so 1956879 does not sort before 383093.

    Reported rather than dropped, because the row is still most of a real
    person: `report_collapsed_people` names them at the end of the run so the
    split queue has somewhere to start.
    """
    ids = [str(value) for value in rejestr_ids if str(value)]
    if not ids:
        return None
    ids.sort(key=by_number)
    if len(ids) > 1:
        collapsed_people[", ".join(ids)] += 1
    return ids[0]


def report_collapsed_people() -> None:
    """Name the rows that are two people, so somebody can take them apart.

    Every one of these is a page on the site that will hold both of their posts
    and both of their candidacies, under whichever of the two names the run
    picked. There is no way to tell them apart from here - the register entries
    are the only evidence, and only one of them survives into the payload.
    """
    if two_pesels:
        print(
            f"{sum(two_pesels.values())} payloads carry two PESELs, two people "
            f"in one row: " + ", ".join(sorted(two_pesels))
        )
    if not collapsed_people:
        return
    total = sum(collapsed_people.values())
    print(
        f"{total} payloads merge two or more rejestr.io entries into one "
        f"person; each is a page that will hold two people's careers. "
        f"Filed under the lowest entry of each set. The sets:"
    )
    for entries, count in collapsed_people.most_common(COLLAPSED_PEOPLE_REPORTED):
        print(f"  {count:6d}  {entries}")


def report_another_pesel() -> None:
    """Name the people left out for landing on a page of another PESEL."""
    if not another_pesel:
        return
    print(
        f"Leaving out {sum(another_pesel.values())} people who would land by "
        f"name and birth date on the page of a rejestr.io entry with another "
        f"PESEL: " + ", ".join(sorted(another_pesel)[:COLLAPSED_PEOPLE_REPORTED])
    )


def unclassified_statement_names(elections: list[Election]) -> list[str]:
    """Names in the candidacies' membership and backing statements that
    `scrapers.pkw.affiliations.party_names` does not know."""
    return [
        name
        for election in elections
        for text in (election.party_member, election.supported_by)
        for name in unclassified_names(text)
    ]


def report_unclassified_statements(unnamed: typing.Counter[str]) -> None:
    """Name the parties and organisations in PKW's membership and backing
    statements that no site party is known for, most common first. Most are
    local associations and unions, which stand for no party; the ones that do
    belong in `party_names`."""
    if not unnamed:
        return
    print(
        f"{sum(unnamed.values())} membership or backing statements name one of "
        f"{len(unnamed)} bodies no party is known for. The most common:"
    )
    for name, count in unnamed.most_common(UNMAPPED_COMMITTEES_REPORTED):
        print(f"  {count:6d}  {name}")


def report_unmapped_committees(unmapped: typing.Counter[str]) -> None:
    """Name the committees whose absence from the map costs the most people.

    Most of the tail is genuinely local - a KWW put together for one gmina
    stands for no national party and never will. But the tail is where a
    misspelt or newly-worded national committee hides too, and the only way to
    tell is to look at the ones that come up often.
    """
    if not unmapped:
        return
    total = sum(unmapped.values())
    print(
        f"{total} candidacies ran under {len(unmapped)} committees no party is "
        f"known for. The most common:"
    )
    for committee, count in unmapped.most_common(UNMAPPED_COMMITTEES_REPORTED):
        print(f"  {count:6d}  {committee}")
