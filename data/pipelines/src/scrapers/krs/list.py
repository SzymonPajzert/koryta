import collections
import dataclasses
import json
import re
import typing
from collections.abc import Callable, Collection, Mapping
from datetime import datetime
from functools import partial
from typing import Type

import pandas as pd
from pandas import DataFrame

from entities.company import KRS, Owner, Source, add_owner, short_name
from entities.company import Company as KrsCompany
from entities.person import KRS as KrsPerson
from entities.person import PERSON_FEED
from scrapers.krs.columns import iso_dates, padded_krs
from scrapers.krs.coverage import parse_person_connections_url
from scrapers.krs.data import (
    PUBLIC_FOUNDER,
    PUBLIC_MEMBER,
    REGON_PUBLIC_IDENTITY,
    REGON_PUBLIC_OWNERSHIP,
    TREASURY_STAKE,
    CompaniesHardcoded,
    nip_digits,
    public_name_key,
    read_treasury_list,
    regon_stem,
    treasury_owners,
    treasury_stakes,
)
from scrapers.krs.graph import PARENT_RELATION, QueryRelation
from scrapers.krs.odpis_history import (
    KrsOdpisEntries,
    KrsOdpisSeats,
    PeselKeyMissing,
)
from scrapers.krs.odpis_holdings import (
    OWNER_ROLES,
    SOLE_SHAREHOLDER,
    Holdings,
    nobody_unlisted,
    read_holdings,
)
from scrapers.krs.organs import supervision_kind
from scrapers.krs.public_bodies import body_with_a_page, public_body
from scrapers.krs.researched_owners import (
    FUND_HOLDERS,
    PUBLIC_FOUNDERS,
    PUBLIC_MEMBERS,
    RESEARCHED_OWNERS,
    ResearchedOwner,
)
from scrapers.krs.stakes import UDZIAL_LIMIT, amount, percent, register_stakes
from scrapers.map.jst import (
    AMBIGUOUS,
    SKARB_PANSTWA,
    JstIndex,
    normalise,
    rounded_up,
)
from scrapers.map.postal_codes import PostalCodes
from scrapers.map.teryt import Jst, Teryt, normalize_unit_name
from scrapers.stores import CloudStorage, Context, Pipeline, ProcessPolicy
from scrapers.stores.file import split_crawl_date

curr_date = datetime.now().strftime("%Y-%m-%d")


#: What each kind of rejestr.io connection is, as a post somebody holds in a
#: company - or None where it is not a post at all.
#:
#: The two names for a registered representative are the opposite way round from
#: how they read, which is worth checking rather than guessing: KRS 0000106310
#: lists exactly the two `KRS_PROXY` people under `prokurenci`, and KRS
#: 0000012221 has no prokurenci at all and lists its `KRS_PROCURATOR` person
#: under `pelnomocnicy`.
#:
#: The None ones are owners, beneficial owners and people a court put over the
#: company. Each is worth having - a shareholder as ownership, a receiver as
#: insolvency - and none of them is a job, which is the only thing this
#: pipeline has anywhere to put.
KRS_RELATION_ROLES: dict[str, str | None] = {
    "KRS_BOARD": "Zarząd",
    "KRS_SUPERVISION": "Rada Nadzorcza",
    "KRS_PROXY": "Prokurent",
    "KRS_PROCURATOR": "Pełnomocnik",
    "KRS_SHAREHOLDER": None,
    "KRS_ONLY_SHAREHOLDER": None,
    "BENEFICIARY": None,
    "KRS_FOUNDER": None,
    "KRS_RECEIVER": None,
    "KRS_CURATOR": None,
    "KRS_COMMISSIONER": None,
    "KRS_RESTRUCTURIZATOR": None,
}


@dataclasses.dataclass(frozen=True)
class Post:
    """One thing one person did at one company, for as long as they did it."""

    role: str
    start: str | None
    end: str | None

    @property
    def years(self) -> str:
        """How long it lasted, in years, as `employed_for` has always read."""
        if self.start is None:
            return "0.00"
        end = datetime.fromisoformat(self.end or curr_date)
        return f"{(end - datetime.fromisoformat(self.start)).days / 365:.2f}"


#: The two shapes rejestr.io gives a person. ``osoba-bez-pesel`` is one it holds
#: no PESEL for - a foreign national, or an entry old enough to predate the
#: number - and it arrives with a name and nothing else: no birth date, no sex.
#: Accepting only the first shape dropped 6,606 entries covering 3,912 people
#: and 6,227 board, supervisory and proxy seats, so `companies_without_names`
#: did not know their companies existed.
#:
#: They stop at `PeopleKRS`: `PeopleKRSMerged` keeps nobody without a birth
#: date. Where an odpis prints the date in the PESEL's place
#: (`odpis_pdf.printed_birth_date`), the person goes on from the odpis instead,
#: as somebody no rejestr.io entry names. An ``osoba-bez-pesel`` id cannot name
#: them anywhere else:
#:
#: - it is not an ``osoba`` id. rejestr.io numbers the two shapes apart: on the
#:   2026-10-09 night 96 numbers were both, never once under the same name, and
#:   the feeds bought at ``/osoby/<n>`` for three ``osoba-bez-pesel`` numbers
#:   list somebody else's companies;
#: - it does not follow a person between companies. None of the 5,343 sat at
#:   two, while 511 names sat under two ids or more.
#:
#: Nor is one worth buying a feed for: ``/osoby/<n>`` answers for the ``osoba``
#: numbered n. `ScrapeRejestrIO.people_to_scrape` reads them only to leave them
#: out - a page's name matching one buys nothing - and `companies_to_scrape`
#: takes no company off a feed bought for one before 2026-10-10.
OSOBA = "osoba"
WITHOUT_PESEL = "osoba-bez-pesel"
PERSON_TYPES = frozenset({OSOBA, WITHOUT_PESEL})


def posts_held(item: dict, unknown: typing.Counter[str] | None = None) -> list[Post]:
    """The posts one rejestr.io person entry says the person held.

    A person turns up once per company, with every connection they have ever had
    to it listed together - and those are not all the same thing, nor all at the
    same time. Krystyna Makietowicz sat on one company's board from December
    2001 to August 2003 and was its prokurent for the five years after that; 6.5%
    of entries mix kinds like this, and rather more mix dates.

    Collapsing that into a single spell, as this used to, produced a person who
    was on the board for seven years, and it produced them by taking the
    earliest start of anything and the latest end of anything. Which is why one
    row per connection: a post is what somebody held, and its dates are its own.
    """
    posts = []
    for conn in item.get("krs_powiazania_kwerendowane", []):
        assert isinstance(conn, dict)
        typ = conn.get("typ")
        if typ not in KRS_RELATION_ROLES:
            if unknown is not None:
                unknown[str(typ)] += 1
            continue
        role = KRS_RELATION_ROLES[typ]
        if role is None:
            continue
        posts.append(
            Post(role=role, start=conn.get("data_start"), end=conn.get("data_koniec"))
        )
    return posts


class PeopleKRS(Pipeline):
    filename = "person_krs"
    # `id` is rejestr.io's person id and `employed_for` a formatted number;
    # both are all digits, so a restore from the shared cache re-infers them
    # as int64 and float64 unless pinned.
    dtype = {
        "employed_krs": str,
        "id": str,
        "employed_for": str,
        "crawled_on": str,
    }

    def process(self, ctx: Context):
        return extract_people(ctx)


def extract_people(ctx: Context):
    """Everyone rejestr.io ties to a company, as the register stands now.

    Every crawl of a query is kept in the bucket under its own ``date=``, so the
    prefix holds one blob per company per crawl. Reading all of them states each
    connection once per crawl it survived - the same board seat as it stood in
    February, in May and in July - and the copies do not even agree: a seat that
    ended between two crawls is open in the earlier blob and closed in the later
    one, so the person comes out both still employed and long gone.

    Only the newest crawl of each query describes the register as it is, so that
    is the only one kept. Which crawl that is gets decided over what arrives,
    not over a listing of the bucket, and the reason is `read_many`: it serves
    this prefix from the compressed mirror, seconds against the hour the 29k
    objects take one at a time, and it hands back everything under the hostname
    in whatever order the archive holds it. Naming the newest crawl from a
    listing first would read better but breaks on a mirror built before that
    crawl was taken - the query would contribute nothing at all rather than the
    previous crawl, which is the wrong way to fail.

    The cost of that choice is that superseded blobs are still fetched. On the
    mirror path they arrive inside one archive and are free; on the fallback
    path this is the egress an earlier version of this function avoided.

    A person's own feed, ``osoby/<id>``, bought for the people the site
    follows, tells the same posts from the person's side: every company the
    person is tied to, each with the person's connections to it. Where a
    company feed was read, it is the company's word on all of its people and
    the person's posts are among them; where none was - a company only a
    person feed names, queued for a crawl or an odpis of its own - the
    person's feed is all there is, and the posts are taken from it, newest
    crawl first as everywhere here (`posts_from_person_feeds`).
    """
    unknown_relations: typing.Counter[str] = collections.Counter()
    # subject -> (crawl date, the rows that crawl produced). Keyed by the query
    # with its `date=` removed, which is what identifies the thing crawled.
    latest: dict[str, tuple[str, list[KrsPerson]]] = {}
    # The companies a company feed was read for, whatever it listed.
    covered: set[str] = set()
    # Person feeds, the same way: subject -> (crawl date, rejestr.io id, the
    # posts the feed states, each with its company).
    feeds: dict[str, tuple[str, str, list[tuple[str, Post]]]] = {}

    for blob_name, blob in ctx.io.read_many(CloudStorage(prefix="hostname=rejestr.io")):
        if "aktualnosc_" not in blob_name:
            continue
        person_feed = "/osoby/" in blob_name
        person = parse_person_connections_url(blob_name) if person_feed else None
        if person_feed and person is None:
            continue
        subject, date = split_crawl_date(blob_name)
        seen = feeds.get(subject) if person_feed else latest.get(subject)
        if seen is not None and seen[0] >= date:
            # A crawl this one supersedes. Skipped before parsing rather than
            # after, so the work is proportional to the companies, not to how
            # often they have been crawled.
            continue
        content = blob.read_string()
        if content == "":
            # A failed fetch. Nothing is recorded for it, so a crawl taken
            # before it stands - stale by one crawl beats losing the company.
            print(f"  [WARN] Crawl {blob_name} is empty, skipping")
            continue
        try:
            data = json.loads(content)
        except json.JSONDecodeError as e:
            print(f"  [ERROR] Could not process {blob_name}: {e}")
            raise e
        if person is not None:
            feeds[subject] = (
                date,
                person[0],
                posts_at_companies(data, unknown_relations),
            )
            continue
        people: list[KrsPerson] = []
        try:
            for item in data:
                if item.get("typ") in PERSON_TYPES:
                    identity = item.get("tozsamosc", {})
                    for post in posts_held(item, unknown_relations):
                        people.append(
                            KrsPerson(
                                id=item["id"],
                                first_name=identity.get("imie"),
                                last_name=identity.get("nazwisko"),
                                full_name=identity.get("imiona_i_nazwisko"),
                                birth_date=identity.get("data_urodzenia"),
                                second_names=identity.get("drugie_imiona"),
                                sex=identity.get("plec"),
                                rejestrio_type=item.get("typ"),
                                employed_krs=KRS.from_blob_name(blob_name).id,
                                employed_start=post.start,
                                employed_end=post.end,
                                employed_for=post.years,
                                employed_role=post.role,
                                crawled_on=date,
                            )
                        )
        except KeyError as e:
            print(f"  [ERROR] Could not process {blob_name}: {e}")
            continue
        latest[subject] = (date, people)
        if "org/" in blob_name:
            covered.add(KRS.from_blob_name(blob_name).id)

    outputs = [person for _, people in latest.values() for person in people]
    outputs += posts_from_person_feeds(
        [feeds[subject] for subject in sorted(feeds)], outputs, covered
    )

    if unknown_relations:
        # rejestr.io grew a kind of connection nobody has classified. Dropping
        # it is the safe reading - the alternative is publishing it as a job -
        # but it should not happen quietly.
        print(f"Unclassified rejestr.io relations: {dict(unknown_relations)}")

    return DataFrame.from_records([dataclasses.asdict(d) for d in outputs])


def posts_at_companies(
    data: typing.Any, unknown: typing.Counter[str] | None = None
) -> list[tuple[str, Post]]:
    """The posts a person feed states, each with its company's KRS number.

    A person feed lists `organizacja` entries, one per company the person is
    tied to, and under each the person's connections to it, as a company
    feed lists the company's people (`posts_held`). An entry with no KRS
    number names no company the pipelines can hold.
    """
    posts = []
    for item in data if isinstance(data, list) else []:
        if not isinstance(item, dict) or item.get("typ") != "organizacja":
            continue
        krs = (item.get("numery") or {}).get("krs")
        if not krs:
            continue
        for post in posts_held(item, unknown):
            posts.append((str(krs).zfill(10), post))
    return posts


def posts_from_person_feeds(
    feeds: typing.Iterable[tuple[str, str, list[tuple[str, Post]]]],
    people: typing.Sequence[KrsPerson],
    covered: typing.Collection[str],
) -> list[KrsPerson]:
    """The rows the bought person feeds give, at the companies no company feed
    was read for (`covered`), each `feeds` entry being (crawl date, rejestr.io
    id, the posts with their companies).

    Only there: a company feed is the company's word on all of its people, and
    two sources for one company would state each post twice and could not
    both be the newest. Measured on the 2026-10-21 night, the feeds of the
    1,003 people bought stated 7,713 posts, and 1,248 of them were at
    companies with no company feed: rejestr.io's company feeds are no longer
    bought, so such a company waited for its odpis, and the post with it, a
    night at the least, for good if no odpis came. Replayed on that night's
    data, these rows are 1,236 posts at 1,091 companies, and 763 of them, at
    the 682 companies no odpis was on file for, reach `PeopleKRSCombined`.

    A person feed names its person by the id alone. The name, birth date and
    sex are those of the person's own rows from the company feeds, the newest
    crawl's: a feed is bought for somebody those rows already know, and an
    id they know only as an ``osoba-bez-pesel`` entry is somebody else
    (`PERSON_TYPES`). A person they do not know at all gives no rows, and the
    run says how many.

    The rows say they came from a person feed (`KrsPerson.rejestrio_feed`): an
    odpis of the company stands in for them, whatever its day, and once its
    own feed is read they are not made at all.
    """
    known: dict[str, KrsPerson] = {}
    for row in people:
        if row.rejestrio_type == WITHOUT_PESEL:
            continue
        held = known.get(row.id)
        if held is None or (row.crawled_on or "", row.employed_krs) > (
            held.crawled_on or "",
            held.employed_krs,
        ):
            known[row.id] = row

    rows: list[KrsPerson] = []
    made: set[tuple[str, str, Post]] = set()
    unknown_people: set[str] = set()
    feeds_read = 0
    for date, id, posts in feeds:
        feeds_read += 1
        uncovered = [(krs, post) for krs, post in posts if krs not in covered]
        who = known.get(id)
        if who is None:
            if uncovered:
                unknown_people.add(id)
            continue
        for krs, post in uncovered:
            if (id, krs, post) in made:
                continue
            made.add((id, krs, post))
            rows.append(
                KrsPerson(
                    id=id,
                    first_name=who.first_name,
                    last_name=who.last_name,
                    full_name=who.full_name,
                    birth_date=who.birth_date,
                    second_names=who.second_names,
                    sex=who.sex,
                    rejestrio_type=OSOBA,
                    employed_krs=krs,
                    employed_start=post.start,
                    employed_end=post.end,
                    employed_for=post.years,
                    employed_role=post.role,
                    crawled_on=date,
                    rejestrio_feed=PERSON_FEED,
                )
            )
    print(
        f"Person feeds: {feeds_read:,} read; {len(rows):,} posts at "
        f"{len({row.employed_krs for row in rows}):,} companies no company feed "
        f"was read for, of {len({row.id for row in rows}):,} people"
        + (
            f"; {len(unknown_people):,} people with such posts left out, known to "
            f"no company feed: {', '.join(sorted(unknown_people, key=int)[:20])}"
            if unknown_people
            else ""
        )
    )
    return rows


#: Which of KRS's two registers an odpis aktualny is of.
_REGISTER = re.compile(r'"rejestr"\s*:\s*"(Rej[PS])"')


def crawled(subject: str, content: str) -> str | None:
    """What a crawl is one of, for telling the newest: its query, and for an
    odpis aktualny the company and the register it is of.

    The same odpis was asked for at two addresses, without the register until
    June 2026 and with it since, and a foundation that runs a business has one
    in each register. None for "Not Found", the answer for a register the
    company is not in, or no longer is: the odpis before it stands.
    """
    if "/OdpisAktualny/" not in subject:
        return subject
    register = _REGISTER.search(content)
    return f"{subject.split('/?', maxsplit=1)[0]}/{register[1]}" if register else None


def is_owned_by_queried(item: dict, unknown: typing.Counter[str] | None = None) -> bool:
    """Whether this rejestr.io entry is a company the queried one owns.

    Every connection is looked at, not just the first. A company can be tied to
    the queried one more than once - a board seat and a shareholding, say - and
    rejestr.io lists them in no particular order, so reading only
    ``krs_powiazania_kwerendowane[0]`` dropped the ownership whenever something
    else happened to be listed first. `propagate_is_public` walks these edges,
    so a dropped one is a company that does not inherit being public.
    """
    # Not `any(...)`, which would stop at the first ownership edge and leave the
    # rest of the connections uncounted.
    children = [
        QueryRelation.from_rejestrio(conn).is_child(unknown)
        for conn in item.get("krs_powiazania_kwerendowane", [])
    ]
    return any(children)


def struck_off_after(item: dict) -> str | None:
    """The day of a struck-off company's last entry before it was struck off.

    rejestr.io describes a company the same way on every feed that lists it, and
    `stan.czy_wykreslona` says whether the register has struck it off. The last
    entry before the strike-off is where a merger strikes out the owners, if the
    strike-off itself does not. None for a company still in the register, and
    for one rejestr.io gives no dates for.
    """
    if not (item.get("stan") or {}).get("czy_wykreslona"):
        return None
    wpisy = item.get("krs_wpisy") or {}
    return wpisy.get("najnowszy_przed_wykresleniem_data") or wpisy.get("najnowszy_data")


def past_ownership(queried: str, item: dict) -> typing.Iterator[tuple[str, str, str]]:
    """`(owner, owned, ended)` for each shareholding a historical feed lists.

    The feed is `queried`'s and `item` is one company on it. Which of the two
    held the shares is read off `kierunek` as in `QueryRelation.is_child`:
    PASYWNY means the queried company did, AKTYWNY that the item did. A holding
    with no end date is not historical, and says nothing here.
    """
    krs = (item.get("numery") or {}).get("krs")
    if not krs:
        return
    for conn in item.get("krs_powiazania_kwerendowane") or []:
        ended = conn.get("data_koniec")
        if not ended or conn.get("typ") not in PARENT_RELATION:
            continue
        if conn.get("kierunek") == "PASYWNY":
            yield queried, krs, ended
        elif conn.get("kierunek") == "AKTYWNY":
            yield krs, queried, ended


#: Owners that became public only part-way through their history, with the day
#: they did, so that a company they owned and struck off before then does not
#: inherit being public from them - see `CompaniesKRS.add_owners_at_strike_off`.
#: Everything else is taken to have been public all along, which is true of the
#: state groups that hold nearly all the companies this reaches.
BECAME_PUBLIC: dict[str, str] = {
    # POLSKA PRESS: ORLEN entered as its sole wspólnik on 2021-09-15 (odpis
    # pełny); before that a German publisher held it. 21 of the 22 companies it
    # held to their strike-off were struck off before then.
    "0000002408": "2021-09-15",
    # POLIMEX MOSTOSTAL: Enea, Energa, PGE and PGNiG Technologie took up its new
    # shares on 2017-01-20. 17 of the 27 companies it held to their strike-off
    # went before that. https://media.enea.pl/pr/341921/enea-energa-pge-i-pgnig-objely-akcje-polimeksu-mostostal
    "0000022460": "2017-01-20",
}


#: The same for a holding that ended before the owner was public, which
#: `CompaniesKRS.add_former_owners` then leaves out: to a reader it would say
#: that the company was the state's. Apart from `BECAME_PUBLIC`, which also
#: decides whether a struck-off company is public.
FORMERLY_PRIVATE: dict[str, str] = {
    **BECAME_PUBLIC,
    # ENEA ELEKTROWNIA POŁANIEC, Electrabel's and then Engie's: ENEA entered as
    # its sole shareholder on that day (odpis pełny, entry 56).
    "0000053769": "2017-04-10",
    # PGE ENERGIA CIEPŁA was EDF Polska, KOGENERACJA its subsidiary and the
    # foundation its own, until PGE bought EDF's Polish companies.
    # https://www.gkpge.pl/en/for-investors/current-reports/closing-of-acquisition-of-edf-8217-s-polish-assets
    "0000013479": "2017-11-13",
    "0000001010": "2017-11-13",
    "0000204954": "2017-11-13",
    # BANK PEKAO, and its investment fund with it: UniCredit's from 1999 until
    # PZU and PFR bought 32.8%. https://pl.wikipedia.org/wiki/Bank_Pekao
    "0000014843": "2017-06-07",
    "0000041540": "2017-06-07",
    # ALIOR BANK, Carlo Tassara's until PZU's first purchase.
    # https://forsal.pl/artykuly/898800,pzu-rozliczy-transakcje-nabycia-996-akcji-alior-banku-12-pazdziernika.html
    "0000305178": "2015-10-12",
    # GÓRNOŚLĄSKI ZAKŁAD ELEKTROENERGETYCZNY, Vattenfall's until Tauron's
    # purchase. https://forsal.pl/artykuly/575348,tauron-sfinalizowal-kupno-gze.html
    "0000013196": "2011-12-13",
    # ORLEN TERMIKA, Vattenfall's Warsaw heat plants until PGNiG's purchase.
    "0000025667": "2012-01-11",
    # PKO LEASING PRO was NORDEA FINANCE POLSKA until PKO BP bought Nordea's
    # Polish companies.
    "0000038727": "2014-04-01",
    # PGE EKOSERWIS was EDF EKOSERWIS, sold with the rest of EDF's.
    "0000024592": "2017-11-13",
    # RUCH: the Treasury's until 2010, then Lurena's until Orlen's purchase.
    "0000020446": "2020-11-24",
    # WARYŃSKI is PGZ's. No source found says since when, so this is the day
    # one was looked for.
    "0000099611": "2026-12-24",
    # The rest as their odpisy pełne have it, by the day the public owner
    # entered: PHN 7, a law firm's shelf company, REFLEX, private persons', and
    # INVEST PV 40, a private fund's until KGHM's purchase.
    "0000372935": "2016-07-12",
    "0000130996": "2022-12-30",
    "0000873926": "2024-06-26",
}

#: The other way round: private in our data, but a public owner's, if only in
#: part, when they had one of its companies, which was then handed on and not
#: sold. The register can seldom say so: it lists no owners of a spółka akcyjna
#: that has several.
GROUPS_OWN: frozenset[str] = frozenset(
    {
        # WALCOWNIA METALI ŁABĘDY and the plate maker HEFRA, both KGHM's.
        "0000037044",
        "0000040919",
        # POL-MOT WARFAMA, now URSUS, POL-MOT HOLDING's.
        "0000013785",
        # ELSTAL-ŁABĘDY, HUTA ŁABĘDY's, and a fund company of PFR VENTURES.
        "0000086806",
        "0001054719",
        # COIG-4, of the state mines' computer centre, and DROBNICA-PORT
        # SZCZECIN, the port authority's until 2007, now DB PORT SZCZECIN.
        "0000101883",
        "0000029909",
        # EMC INSTYTUT MEDYCZNY: PZU's group had a stake from 2005, 28.58% in
        # 2014, and sold the last of it in March 2025 (EMC's report 8/2025).
        "0000222636",
        # WARYŃSKI: nobody dates it (`FORMERLY_PRIVATE`), so in doubt it counts
        # as public here.
        "0000099611",
        # FUNDACJA "CELWISKOZA", which took JELCHEM-POLIMERY over from JELCHEM
        # and sits at its address: nobody names its founder, so the same.
        "0000315083",
    }
)

#: How the name of an investment fund that may hold shares reads, by `normalise`.
#: The register does not say whose a fund is.
CLOSED_END_FUND = "FUNDUSZ INWESTYCYJNY ZAM"


#: Who runs an SPZOZ, as an odpis pełny titles them, and nobody else: all 1,201
#: bodies on file with a form and such an organ are SPZOZ (2026-12-23).
SPZOZ_MANAGER = r"KIEROWNIK (?:SAMODZIELNEGO )?PUBLICZNEGO\b"

#: `CompaniesKRS`'s sources that only a machine with the PESEL key builds, read
#: by `process` itself - see `CompaniesKRS.preprocess_sources`.
ODPIS_SOURCES = ("odpis_seats", "odpis_entries")


def _cell(value) -> str:
    """A seat's cell as text, or "" where pandas read it back as NaN."""
    return value if isinstance(value, str) else ""


def held_to_the_end(
    entry_removed: str, removed: str, stated_on: str, last: str
) -> bool:
    """Whether an owner an odpis pełny lists still held the company on `last`.

    `last` is the day of the company's last entry before the strike-off, as in
    `CompaniesKRS.add_owners_at_strike_off`, and the test is the one it puts to
    a holding: an owner struck out that day or later held the company to the
    end. Most were struck out by the strike-off itself - GMINA MIASTA GDAŃSKA
    from GDAŃSKIE WODOCIĄGI by entry 102 - and an owner struck out by an entry
    the document's own list gives no day for is not taken to have.

    An owner the odpis still lists counts only where the odpis speaks for a day
    no earlier than `last`: one fetched before the company's last entries
    cannot say what they changed.
    """
    if entry_removed:
        return bool(removed) and removed >= last
    return bool(stated_on) and stated_on >= last


def struck_out_by(entry_removed: str) -> float:
    """The number of the entry that struck an owner out, for comparing two.

    Infinity for an owner still listed, and for one struck out by an entry
    that does not read as a number, which is then taken to have stayed.
    """
    return float(entry_removed) if entry_removed.isdigit() else float("inf")


def outlived(name: str, entry_removed: str, owners: list[tuple[str, str]]) -> bool:
    """Whether another of a company's owners stayed listed after this one went.

    `owners` is every owner seat the odpis lists for the company, as `(name,
    entry_removed)`. A seat of the same name is the owner itself, entered
    again, and does not count.
    """
    gone = struck_out_by(entry_removed)
    return any(other != name and struck_out_by(entry) > gone for other, entry in owners)


class Listed(typing.NamedTuple):
    """One owner an odpis pełny lists, or listed, for a company."""

    name: str
    role: str
    #: The entry that listed the owner and its day, then the one that struck it
    #: out; "" while it is listed.
    entry_added: str
    added: str
    entry_removed: str
    removed: str


def owners_listed(seats: DataFrame) -> dict[str, list[Listed]]:
    """Every owner row of `KrsOdpisSeats`, by the company."""
    rows = seats.loc[seats["role"].isin(OWNER_ROLES)]
    listed: dict[str, list[Listed]] = collections.defaultdict(list)
    for krs, *cells in zip(
        padded_krs(rows["krs"]),
        rows["surname"].map(_cell),
        rows["role"].map(_cell),
        rows["entry_added"].map(_cell),
        iso_dates(rows["date_added"]),
        rows["entry_removed"].map(_cell),
        iso_dates(rows["date_removed"]),
    ):
        listed[krs].append(Listed(*cells))
    return listed


class Departure(typing.NamedTuple):
    """A public owner struck out of a company, and the entries that did it."""

    owner: Owner
    entries: set[int]

    def had_little(self, held: Holdings | None) -> bool:
        """Whether it had 10% or less when it left, so a „Udział” and no more.
        Several struck out together are told apart by their KRS numbers, and
        where the odpis prints none, the smallest stake speaks for all."""
        gone = [g for entry in self.entries for g in held.gone(entry)] if held else []
        own = [stake for number, stake in gone if number == self.owner.krs]
        stakes = [stake for stake in own or [s for _, s in gone] if stake is not None]
        return bool(stakes) and min(stakes) <= UDZIAL_LIMIT


def struck_out(same: list[Listed], owners: list[Listed]) -> Listed | None:
    """The row that says an owner left, of its rows (`same`) among all of a
    company's: the last to be struck out, where none is still listed.

    None where nobody stayed listed after it, for a sole shareholder where the
    same entry does not name the next, and where that entry lists the owner
    again, under the legal form it changed to.
    """
    if not all(row.entry_removed.isdigit() and row.removed for row in same):
        return None
    last = max(same, key=lambda row: int(row.entry_removed))
    if not outlived(
        last.name, last.entry_removed, [(r.name, r.entry_removed) for r in owners]
    ):
        return None
    if last.role == SOLE_SHAREHOLDER and not any(
        row.role == SOLE_SHAREHOLDER and row.entry_added == last.entry_removed
        for row in owners
    ):
        return None
    if any(
        row.entry_added == last.entry_removed
        and short_name(row.name) == short_name(last.name)
        for row in owners
    ):
        return None
    return last


def name_key(name: str | None) -> str:
    """A company's name with nothing two registers write differently: its legal
    form, quotes and Polish letters."""
    return normalise((short_name(name) or "").replace('"', ""))


#: How an odpis describes the entry that strikes a company off KRS altogether.
#: Not "WYKREŚLENIE Z REJESTRU PRZEDSIĘBIORCÓW": that one moves it to the
#: register of associations, where it lives on.
STRUCK_OFF_KRS = "WYKREŚLENIE Z KRAJOWEGO REJESTRU SĄDOWEGO"


class StrikeOff(typing.NamedTuple):
    """The day a company was struck off, and that of its last entry before."""

    day: str
    before: str


def struck_off_on_file(entries: DataFrame) -> dict[str, StrikeOff]:
    """KRS number to when the company was struck off, per the odpis.

    `entries` is `KrsOdpisEntries`: the list of entries that opens each odpis
    pełny on file. A company is struck off where its last entry is
    `STRUCK_OFF_KRS`. Only the last: in 15 of the odpisy on file on 2026-10-10
    entries follow such a strike-off - it was set aside - and those companies
    are live. Where the strike-off is the only entry, its own day stands in for
    the one before.
    """
    frame = DataFrame(
        {
            "krs": padded_krs(entries["krs"]),
            "number": pd.to_numeric(entries["number"], errors="coerce"),
            "day": iso_dates(entries["entry_date"]),
            "what": entries["description"].fillna("").astype(str).str.strip(),
        }
    )
    frame = frame.dropna(subset=["number"]).sort_values(["krs", "number"])
    frame["before"] = frame.groupby("krs")["day"].shift(1)
    last = frame.groupby("krs").tail(1)
    struck = last[last["what"].str.upper().str.startswith(STRUCK_OFF_KRS)]
    before = struck["before"].fillna(struck["day"])
    return dict(zip(struck["krs"], map(StrikeOff, struck["day"], before)))


class CompaniesKRS(Pipeline[KrsCompany]):
    filename = "company_krs"
    # These are written as strings and have to be read back as strings. Without
    # the pin pandas types the columns as floats, so a REGON of "010053589"
    # comes back as 10053589.0 -- the leading zero gone, and a ".0" appended to
    # every identifier downstream of here.
    dtype = {
        "krs": str,
        "nip": str,
        "regon": str,
        "teryt_code": str,
        "treasury_share": str,
    }
    postal_codes: PostalCodes
    jst: Jst
    hardcoded_companies: CompaniesHardcoded
    teryt: Teryt
    odpis_seats: KrsOdpisSeats
    odpis_entries: KrsOdpisEntries

    def __init__(self) -> None:
        super().__init__()
        self.companies: dict[str, KrsCompany] = {}
        self.company_sources: dict[str, set[Source]] = {}
        self.awaiting_relations: dict[str, list[tuple[str, str]]] = {}
        self.unknown_relations: typing.Counter[str] = collections.Counter()
        #: KRS numbers whose odpis says who owns them - see `names_an_owner`.
        self.owner_on_record: set[str] = set()
        #: KRS numbers asked about in one register or the other, as every query
        #: has been since June 2026 - see `take_from_odpis`.
        self.asked_by_register: set[str] = set()
        #: Each struck-off company rejestr.io has described, with the day of its
        #: last entry before the strike-off - see `struck_off_after`.
        self.struck_off: dict[str, str] = {}
        #: The day a company was struck off itself, where its odpis is on file.
        self.struck_off_on: dict[str, str] = {}
        #: The shareholdings the historical feeds list, `(owner, owned, ended)`.
        self.past_owners: list[tuple[str, str, str]] = []
        #: KRS numbers whose listed owners hold the whole capital today - see
        #: `odpis_holdings.nobody_unlisted`.
        self.wholly_listed: set[str] = set()
        #: For `add_former_owners`: the KRS numbers of the companies of each name
        #: (`name_key`), and the last day a public owner of a company left it.
        self.named: dict[str, set[str]] = collections.defaultdict(set)
        self.public_until: dict[str, str] = {}
        #: REGON and NIP numbers of publicly owned entities - see
        #: `scrapers.krs.data.public_regons`.
        self.public_regons: frozenset[str] = frozenset()
        self.public_nips: frozenset[str] = frozenset()
        #: NIP -> the Treasury's share, and who holds it with how much - see
        #: `scrapers.krs.data.treasury_stakes` and `treasury_owners`.
        self.treasury_stakes: dict[str, str] = {}
        self.treasury_owners: dict[str, list[Owner]] = {}
        #: The same for an owner: entities outside KRS only - see
        #: `scrapers.krs.data.public_owner_regons` - and their names, for an
        #: owner the register gives no REGON (`public_owner_names`).
        self.public_owner_regons: frozenset[str] = frozenset()
        self.public_owner_names: frozenset[str] = frozenset()
        #: `(owner's REGON, owned)` for each owner an odpis names without a KRS
        #: number - see `add_owners_by_regon`.
        self.owner_regons: list[tuple[str, str]] = []

    @property
    def output_class(self) -> Type:
        return KrsCompany

    def add_company(self, company: KrsCompany):
        krs_id = company.krs
        if krs_id in self.companies:
            existing = self.companies[krs_id]
            existing.name = existing.name or company.name
            existing.city = existing.city or company.city
            existing.teryt_code = existing.teryt_code or company.teryt_code
            existing.nip = existing.nip or company.nip
            existing.regon = existing.regon or company.regon
            existing.activity = existing.activity or company.activity
            existing.is_public = existing.is_public or company.is_public
            # Only an api-krs odpis carries these two; a company first seen
            # through rejestr.io arrives with both empty, and without these
            # lines whichever blob was read first would pin them empty for
            # good.
            existing.form = existing.form or company.form
            existing.supervisory_organ = (
                existing.supervisory_organ or company.supervisory_organ
            )
            for owner in company.parents:
                add_owner(existing.parents, owner)
            self.companies[krs_id] = existing
        else:
            self.companies[company.krs] = company

        if krs_id in self.awaiting_relations:
            for parent, child in self.awaiting_relations[krs_id]:
                self.add_relation(parent, child)
            del self.awaiting_relations[krs_id]

        return company

    def add_company_source(self, company: str, uri: str):
        source = uri.removeprefix("gs://koryta-pl-crawled/hostname=")
        source = source.split("/")[0]
        source_type: typing.Literal["rejestr-io", "api-krs"] = "api-krs"
        if source == "rejestr.io":
            source_type = "rejestr-io"
        self.company_sources[company] = self.company_sources.get(company, set()) | {
            Source(source_type, source)
        }

    def add_awaiting(self, company: str, relation: tuple[str, str]):
        self.awaiting_relations[company] = self.awaiting_relations.get(company, []) + [
            relation
        ]

    def add_relation(self, parent: str, child: str):
        if parent == child:
            # rejestr.io repeats an odpis that names a company as its own
            # owner; see `owner_krs`.
            return
        if parent in self.companies and child in self.companies:
            self.companies[parent].children.append(child)
            add_owner(self.companies[child].parents, Owner(krs=parent, teryt=None))
        elif child not in self.companies:
            self.add_awaiting(child, (parent, child))
        elif parent not in self.companies:
            self.add_awaiting(parent, (parent, child))

    def iterate_blobs(self, ctx: Context, hostname: str):
        """Every crawled object under ``hostname``, as it was crawled last.

        `add_company` merges each blob into what it already knows field by
        field, keeping the first non-empty value, so re-reading a company's
        older crawls is not harmful the way it is for people - but it is not
        free either, and the ownership edges it replays are the *old* ones. The
        newest crawl is the answer to "who owns this company", so read that.

        Read through `read_many`, as `extract_people` is and for the same
        reason: a listing read one object at a time is ~3 objects a second on
        a fresh runner, and the nightly spent its whole two hours here. So the
        newest crawl is picked from what arrives rather than from a listing,
        and the choice has to be complete before anything is yielded - unlike
        `extract_people`, `add_company` merges, so a crawl yielded cannot be
        taken back when a newer one turns up. What is held until then is the
        newest crawl of each query (`crawled`), ~180 MB for rejestr.io.
        """
        newest: dict[str, tuple[str, str, str]] = {}
        # Where a listing first meets each query: the smallest name among its
        # crawls that are not empty. Yielding in that order is yielding in the
        # order this used to, when it walked a listing, and the order matters -
        # `add_company` keeps the first non-empty value of each field, so it
        # decides between two crawls that disagree. Arrival order will not do,
        # it moves with the mirror's age; nor will the newest crawl's own name,
        # as the `date=` segment has moved within the path (see
        # `split_crawl_date`) and a query crawled under both layouts sorts
        # under each in a different place.
        listed_at: dict[str, str] = {}
        for url, blob in ctx.io.read_many(CloudStorage(prefix=f"hostname={hostname}")):
            query, date = split_crawl_date(url)
            content = blob.read_string()
            subject = crawled(query, content)
            if content == "" or subject is None:
                # A crawl that failed is stored as a zero-byte object. Nothing
                # is recorded for it, so the crawl before it stands: the newest
                # crawl of a company may be the failed one, and taking it and
                # then skipping it loses the company altogether.
                continue
            seen = newest.get(subject)
            # Same day under both layouts: the one a listing meets first wins.
            if seen is None or (date, seen[1]) > (seen[0], url):
                newest[subject] = (date, url, content)
            listed_at[subject] = min(listed_at.get(subject, url), url)
        for subject in sorted(newest, key=listed_at.__getitem__):
            _, url, content = newest[subject]
            yield url, json.loads(content)

    def process_rejestrio_blob(
        self, blob_name: str, data, postal_codes: DataFrame
    ) -> None:
        if "aktualnosc_" in blob_name:
            parent: KRS | None = None
            if "/org" in blob_name:
                parent = KRS.from_blob_name(blob_name)
                self.add_company_source(parent.id, blob_name)

            for item in data:
                if item.get("typ") != "organizacja":
                    continue
                c = self.add_company(company_from_rejestrio(item, postal_codes))
                self.add_company_source(c.krs, blob_name)
                self.note_struck_off(c.krs, item)

                if "aktualnosc_aktualne" in blob_name:
                    if parent is not None and is_owned_by_queried(
                        item, self.unknown_relations
                    ):
                        self.add_relation(parent.id, c.krs)
                elif "aktualnosc_historyczne" in blob_name and parent is not None:
                    self.past_owners.extend(past_ownership(parent.id, item))

        elif "/org" in blob_name:
            c = company_from_rejestrio(data, postal_codes)
            self.add_company(c)
            self.add_company_source(c.krs, blob_name)
            self.note_struck_off(c.krs, data)

    def note_struck_off(self, krs: str, item: dict) -> None:
        """Remember `krs` as struck off, if rejestr.io says it is."""
        last = struck_off_after(item)
        if last is not None:
            self.struck_off[krs] = max(last, self.struck_off.get(krs, last))

    def note_struck_off_on_file(self, entries: DataFrame) -> int:
        """Remember as struck off each known company its odpis pełny says is.

        rejestr.io says it only as of its own crawl, and a company struck off
        since reads as live there: MAZOWIECKI REGIONALNY FUNDUSZ POŻYCZKOWY
        (0000224180) was struck off on 2026-09-10, and rejestr.io's feeds of
        09-28 still had it in the register. The odpis fetched on 10-02 ends
        with the strike-off. Returns how many companies only the odpis said it
        of.
        """
        noted = 0
        for krs, (day, last) in struck_off_on_file(entries).items():
            self.struck_off_on[krs] = day
            if krs not in self.companies:
                continue
            noted += krs not in self.struck_off
            self.struck_off[krs] = max(last, self.struck_off.get(krs, last))
        return noted

    def add_owners_at_strike_off(self) -> int:
        """Give each struck-off company the owners it had when it was struck off.

        Ownership is read off the current-connections feeds only, and a company
        struck off has none: a subsidiary merged into its parent, or an entry
        closed by a change of legal form, ends with nobody owning it. api-krs has
        no current extract of it either - it answers 204 - so nothing said who
        owned it, and a company the state held all its life read as private.
        PGNiG SERWIS (0000373975), Orlen's until it was merged in 2025, is one;
        LOTOS OIL and WĘGLOKOKS KRAJ are others. People on the site worked
        there while it was public, which is what the flag is for.

        The historical feeds still list those holdings, with the day each ended,
        from both sides: the parent's feed has the child as PASYWNY, the child's
        own has the parent as AKTYWNY. An owner whose holding ended no earlier
        than the company's last entry before the strike-off held it to the end;
        one whose holding ended before that had sold it. Checked against the
        odpis pełny of 65 struck-off companies this reaches: the owner it picks
        is among the owners the register strikes out last, every time.

        Only companies already known are joined, so a holding never waits on a
        company nothing else describes (`check_awaiting` would end the run).
        The feeds list companies alone; an owner that is a government or a
        public body is read off the odpis, by `add_public_owners_on_file`.
        """
        added = 0
        for owner, owned, ended in self.past_owners:
            last = self.struck_off.get(owned)
            if last is None or ended < last:
                continue
            if last < BECAME_PUBLIC.get(owner, last):
                continue
            if owner not in self.companies or owned not in self.companies:
                continue
            if any(p.krs == owner for p in self.companies[owned].parents):
                continue
            self.add_relation(owner, owned)
            added += 1
        return added

    def preprocess_sources(self, ctx: Context, policy: ProcessPolicy) -> bool:
        """Read every source but the odpisy on file, which `process` reads.

        `run_pipeline` reads each declared source before `process`, and the
        seats raise PeselKeyMissing there on a machine with no PESEL key and
        no copy to restore - the CI nightly, which runs `--no-backup` and holds
        no key - so `seats_on_file` never had the chance to fall back to the
        feeds, and CompaniesKRS failed with the 22 pipelines that read it. The
        entries wait for the seats in `process`, for the reason given there.
        """
        refreshed = False
        for name, dep in self.dependencies.items():
            if name in ODPIS_SOURCES:
                continue
            dep.read_or_process(ctx)
            refreshed = refreshed or dep._refreshed_execution
        return refreshed

    def seats_on_file(self, ctx: Context) -> DataFrame | None:
        """`KrsOdpisSeats`, or None where it can be neither built nor restored.

        The seats are fingerprinted with the PESEL key, so without it and with
        no copy to restore - a CI runner - there are none, and the run says so
        rather than failing: the struck-off companies are then left to the
        historical feeds, as `PeopleKRSCombined` leaves the people to
        rejestr.io.
        """
        try:
            return self.odpis_seats.read_or_process(ctx)
        except PeselKeyMissing as missing:
            print(f"  [WARN] {missing} No struck-off company gets an owner off it.")
            return None

    def add_public_owners_on_file(self, seats: DataFrame) -> int:
        """Mark public each struck-off company its odpis names a public owner of.

        `add_owners_at_strike_off` reads the owners off rejestr.io's historical
        feeds, and those list companies with a KRS number and nothing else. So a
        company a gmina, the Treasury or a state agency held until it was struck
        off had no owner at all, and read as private: GDAŃSKIE WODOCIĄGI
        (0000006553, GMINA MIASTA GDAŃSKA's until 2025), POZNAŃSKIE ZAKŁADY
        GRAFICZNE (0000020197, the Treasury's until 2018), TDM "ARRTRANS"
        (0000065042, KOWR's until 2025).

        The odpis pełny on file still names them: it keeps every owner the
        register ever listed, with the entries that added and struck out each
        (`KrsOdpisSeats`, under `OWNER_ROLES`). An owner that held the company
        to the end (`held_to_the_end`) is read as `company_from_api_krs` reads a
        current one: a gmina, a powiat, a województwo or the Treasury becomes a
        `teryt` owner, a name two units share makes the company public with no
        edge, and `public_body` names the rest. An owner with a KRS number is
        left to the feeds, as the seats do not carry the number.

        An owner struck out while another of the company's owners stayed listed
        had passed its stake on, though by the day it passes the test
        (`outlived`). POLSKIE KOLEJE LINOWE (0000079964) is one: entry 27 of
        2008-08-19, its last before the strike-off, struck out the Treasury
        and entered PKP S.A., which held it until entry 28 struck the company
        off. So is ZAKŁAD NAPRAW INFRASTRUKTURY RADOM (0000039491), where the
        one that stayed was there before: PKP S.A. held a stake beside the
        Treasury from entry 16, entry 20 of 2006-12-01 struck the Treasury out
        and entered nobody, and PKP S.A. stayed until entry 21, the strike-off.
        In the odpisy on file on 2026-10-30 that end in a strike-off, 8 owners
        that read as public went by the entry before it, and another owner
        outlived every one of them: 5 a newcomer took over from, and 3 the
        Treasury left to PKP S.A., which was there already.

        Returns how many companies it found a public owner for.
        """
        found: set[str] = set()
        owners = seats.loc[seats["role"].isin(OWNER_ROLES)]
        krss = padded_krs(owners["krs"])
        names = owners["surname"].map(_cell)
        removed_by = owners["entry_removed"].map(_cell)
        seats_of: dict[str, list[tuple[str, str]]] = collections.defaultdict(list)
        for krs, name, entry in zip(krss, names, removed_by):
            seats_of[krs].append((name, entry))
        for krs, name, entry_removed, removed, stated_on in zip(
            krss,
            names,
            removed_by,
            iso_dates(owners["date_removed"]),
            iso_dates(owners["stated_on"]),
        ):
            last = self.struck_off.get(krs)
            company = self.companies.get(krs)
            if last is None or company is None or not name:
                continue
            if not held_to_the_end(entry_removed, removed, stated_on, last):
                continue
            if entry_removed and outlived(name, entry_removed, seats_of[krs]):
                continue
            if self.mark_public_owner(company, name):
                found.add(krs)
        return len(found)

    def add_hospitals_on_file(self, seats: DataFrame) -> int:
        """Mark public each SPZOZ that only its odpis pełny on file tells for one.

        Only a public body can set one up (art. 6 ustawy o działalności
        leczniczej), so the form alone makes it public. A struck-off one has no
        form: the odpis aktualny gives it, and there is none. The odpis pełny
        still names the two organs only an SPZOZ has, its manager
        (`SPZOZ_MANAGER`) and its rada społeczna. The hospital's own name is no
        guide: SZPITAL WOJEWÓDZKI WE WŁOCŁAWKU does not say what it was.

        The council goes in `supervisory_organ`, which is what makes its seats
        unpaid (`entities.company_bodies`). Public alone would turn each of them
        into a paid public post. Returns how many it marked.
        """
        council = set(padded_krs(seats.loc[seats["organ"] == "rada_spoleczna", "krs"]))
        manager = seats["organ_name"].map(_cell).str.match(SPZOZ_MANAGER)
        marked = 0
        for krs in council | set(padded_krs(seats.loc[manager, "krs"])):
            company = self.companies.get(krs)
            if company is None or company.form:
                continue
            company.is_public = True
            if krs in council:
                company.supervisory_organ = "rada_spoleczna"
            marked += 1
        return marked

    def mark_public_owner(self, company: KrsCompany, name: str) -> bool:
        """Make `company` public if `name` is a public owner; whether it was one.

        The reading `company_from_api_krs` gives an owner without a KRS number,
        and the edge it draws (`owner_outside_krs`).
        """
        resolved = self.owner_outside_krs(name, company)
        if resolved and resolved != AMBIGUOUS:
            add_owner(company.parents, Owner(krs=None, teryt=resolved))
        elif not resolved and not public_body(name):
            return False
        company.is_public = True
        return True

    def owner_outside_krs(self, name: str, company: KrsCompany) -> str | None:
        """What `Owner.teryt` holds for an owner of `company` named `name`.

        A government's TERYT code, the Treasury's sentinel, or KOWR's or KZN's;
        `AMBIGUOUS` for a name two units share, where the company's own
        województwo does not settle it; None for anybody else.
        """
        seat = (company.teryt_code or "")[:2] or None
        index = self.jst_index
        resolved = index.resolve(name, seat) if index is not None else None
        return resolved or body_with_a_page(name)

    def add_former_owners(
        self,
        seats: DataFrame,
        read: Callable[[Collection[str]], Mapping[str, Holdings]],
    ) -> tuple[int, int]:
        """Give each private company the public owners that sold it, and when.

        A company sold since shows its former owner with the year, and stays
        private in every count (decision on 2026-12-23), so these go in
        `former_parents` and never among the `parents`. Run last, once it is
        settled who is public.

        The register strikes an owner out for falling under 10% as for selling,
        so the shares and the capital on the odpis have to show a sale
        (`Holdings.sold`; `read` gives them for the companies asked about).
        Where they do not read, the owners listed today have to hold the whole.
        No night takes back a former owner it wrote, so in doubt there is none:
        a company gets one only where it left public hands with the last of them
        (`kept_some`, `handed_on`).

        Returns how many companies it gave one, and how many struck-out owners
        it left out.
        """
        listed = owners_listed(seats)
        departures = self.departures(listed)
        holdings = read(departures)
        for company in self.companies.values():
            self.named[name_key(company.name)].add(company.krs)
        for krs, gone in departures.items():
            self.public_until[krs] = max(d.owner.until or "" for d in gone)
        for owner, owned, ended in self.past_owners:
            if self.public_on(owner, ended):
                known = self.public_until.get(owned, ended)
                self.public_until[owned] = max(ended, known)

        given = left_out = 0
        for krs, gone in departures.items():
            owners, held = listed[krs], holdings.get(krs)
            if held:
                gone = gone + self.departures_by_number(gone, owners, held)
                gone.sort(key=lambda d: d.owner.until or "")
            sold = [
                d
                for d in gone
                if self.sold(d, krs, owners, held) and not d.had_little(held)
            ]
            if sold and (
                self.kept_some(krs, gone, owners, held)
                or self.handed_on(krs, sold, owners, held)
            ):
                sold = []
            self.companies[krs].former_parents = [
                self.gone_by_then(d.owner) for d in sold
            ]
            given += bool(sold)
            left_out += len(gone) - len(sold)
        return given, left_out

    def gone_by_then(self, owner: Owner) -> Owner:
        """A former owner that was struck off itself has left on that day at the
        latest. The register strikes it out of a company it had only once that
        company asks: PPKS OSTROWIEC (0000015011) a year later."""
        if owner.krs is None or owner.until is None:
            return owner
        ended = self.struck_off_on.get(owner.krs, owner.until)
        return dataclasses.replace(owner, until=min(owner.until, ended))

    def public_on(self, krs: str, day: str) -> bool:
        """Whether a company that is public today was so on `day` already."""
        company = self.companies.get(krs)
        since = FORMERLY_PRIVATE.get(krs, day)
        return company is not None and company.is_public and day >= since

    def departures_by_number(
        self, known: list[Departure], owners: list[Listed], held: Holdings
    ) -> list[Departure]:
        """The public companies struck out that the feeds miss, by the KRS number
        the odpis prints; where an entry struck out more than one owner, it does
        not say which of them had which."""
        found: dict[str, Departure] = {}
        for row in sorted(owners, key=lambda row: struck_out_by(row.entry_removed)):
            if not struck_out([row], owners):
                continue
            entry = int(row.entry_removed)
            gone = held.gone(entry)
            number = gone[0][0] if len(gone) == 1 else None
            if number and self.public_on(number, row.removed):
                owner = Owner(number, None, until=row.removed)
                found[number] = Departure(owner, {entry})
        return [d for d in found.values() if d.owner not in {k.owner for k in known}]

    def kept_some(
        self,
        krs: str,
        gone: list[Departure],
        owners: list[Listed],
        held: Holdings | None,
    ) -> bool:
        """Whether a public owner was struck out with no sale shown, so that it
        may be there still: under 10% the register lists nobody. SPÓŁKA
        RESTRUKTURYZACJI KOPALŃ has had 4.9% of GRABINEX (0000060824) since 2004.
        A government or a public body is told by its name, as in `handed_on`.
        """
        if held is None:
            return False
        entries = {entry for d in gone for entry in d.entries}
        entries |= {
            int(row.entry_removed)
            for row in owners
            if row.entry_removed.isdigit()
            and (
                self.owner_outside_krs(row.name, self.companies[krs])
                or public_body(row.name)
            )
        }
        return any(held.sold(entry) is False for entry in entries)

    def handed_on(
        self,
        krs: str,
        sold: list[Departure],
        owners: list[Listed],
        held: Holdings | None,
    ) -> bool:
        """Whether a public holder had a company after the last of those that
        `sold` it: it only passed to another then, and left later.

        WROCŁAWSKI FUNDUSZ PORĘCZEŃ KREDYTOWYCH (0000120112) went from the city
        to the voivodeship's fund, which held it to its strike-off. A government
        or a public body is told by its name, a company by the KRS numbers the
        odpis prints of it, or, where it prints none, by its name.
        """
        last = max(entry for d in sold for entry in d.entries)
        since = max(d.owner.until or "" for d in sold)
        days = {row.entry_added: row.added for row in owners}
        days |= {row.entry_removed: row.removed for row in owners}
        company = self.companies[krs]
        for row in owners:
            if struck_out_by(row.entry_removed) <= last:
                continue
            if self.owner_outside_krs(row.name, company) or public_body(row.name):
                return True
            entries = struck_out_by(row.entry_added), struck_out_by(row.entry_removed)
            numbers = held.numbers(*entries) if held else {}
            came = {n: days.get(str(entry), "") for n, entry in numbers.items()}
            came = came or dict.fromkeys(self.named[name_key(row.name)], row.added)
            if any(
                n in GROUPS_OWN or self.public_between(n, max(since, day), row.removed)
                for n, day in came.items()
                if n != krs
            ):
                return True
        return False

    def public_between(self, krs: str, since: str, until: str) -> bool:
        """Whether a company was public at some time between two days, `until`
        "" for today, by what the feeds and the odpisy on file say of it."""
        company = self.companies.get(krs)
        if company is not None and company.is_public:
            return not until or self.public_on(krs, until)
        return self.public_until.get(krs, "") > since

    def sold(
        self,
        departure: Departure,
        krs: str,
        owners: list[Listed],
        held: Holdings | None,
    ) -> bool:
        """Whether the odpis shows that an owner struck out had sold.

        Not where an investment fund came in its place, which may be its own:
        PKO BP's NEPTUN took over BANKOWE TOWARZYSTWO KAPITAŁOWE.
        """
        entries = {str(entry) for entry in departure.entries}
        if any(
            row.entry_added in entries and CLOSED_END_FUND in normalise(row.name)
            for row in owners
        ):
            return False
        verdicts = {held.sold(e) if held else None for e in departure.entries}
        if False in verdicts:
            return False
        return None not in verdicts or krs in self.wholly_listed

    def departures(
        self, listed: Mapping[str, list[Listed]]
    ) -> dict[str, list[Departure]]:
        """The public owners the register struck out of each private company,
        the first to go first, each with the day (`Owner.until`).

        A government is read off its name on the odpis pełny; one resolved only
        to its powiat is left out (`rounded_up`). A company is taken off the
        historical feeds, which give its number, where the odpis struck an owner
        out on the very day the feed gives, or entered the next sole
        shareholder: a merger renames the owner in its row (UNIMOT TERMINALE:
        Grupa Lotos, then ORLEN).
        """
        holdings: dict[str, dict[str, str]] = collections.defaultdict(dict)
        for owner, owned, ended in self.past_owners:
            holdings[owned][owner] = max(ended, holdings[owned].get(owner, ended))

        departures: dict[str, list[Departure]] = {}
        for krs, owners in listed.items():
            company = self.companies.get(krs)
            if company is None or company.is_public:
                continue
            outside_krs: dict[str, list[Listed]] = collections.defaultdict(list)
            for row in owners:
                resolved = self.owner_outside_krs(row.name, company)
                if (
                    resolved
                    and resolved != AMBIGUOUS
                    and not rounded_up(row.name, resolved)
                ):
                    outside_krs[resolved].append(row)
            gone = [
                Departure(
                    Owner(None, resolved, until=last.removed), {int(last.entry_removed)}
                )
                for resolved, same in outside_krs.items()
                if (last := struck_out(same, owners))
            ]
            days: dict[str, set[int]] = collections.defaultdict(set)
            for row in owners:
                if struck_out([row], owners):
                    days[row.removed].add(int(row.entry_removed))
                if row.role == SOLE_SHAREHOLDER and row.entry_added.isdigit():
                    days[row.added].add(int(row.entry_added))
            for number, ended in holdings.get(krs, {}).items():
                if ended in days and self.public_on(number, ended):
                    former = Owner(number, None, until=ended)
                    gone.append(Departure(former, days[ended]))
            gone = [d for d in gone if d.owner not in company.parents]
            if gone:
                departures[krs] = sorted(
                    gone,
                    key=lambda d: (
                        d.owner.until or "",
                        d.owner.krs or d.owner.teryt or "",
                    ),
                )
        return departures

    def add_owners_by_regon(self) -> int:
        """Join a company to an owner the register names by REGON, not KRS.

        The register writes some company owners without their KRS number,
        and gives their REGON instead: "WĘGLOKOKS" S.A. holding 59% of Biuro
        Centrum, Huta Łabędy all of ZEM Łabędy. Where that REGON is one
        company's here, the owner is that company, and an edge to it carries
        the flag down as any other: 25 such pairs on 2026-10-14, one of them
        joined already, every one the same entity, three renamed since. A REGON
        two companies share - a company and the successor its identifiers
        passed to - is the one of them not struck off, and draws nothing if
        that leaves two.

        `FUND_HOLDERS` answers for the investment funds a public company holds,
        which are in no register this reads. Returns how many it joined; only
        companies already known are joined, as in `add_owners_at_strike_off`.
        """
        owners = krs_by_regon(
            ((c.regon, c.krs) for c in self.companies.values()), self.struck_off
        )
        added = 0
        for regon, owned in self.owner_regons:
            owner = owners.get(regon)
            if owner is None or owner == owned:
                continue
            if owner not in self.companies or owned not in self.companies:
                continue
            if Owner(krs=owner, teryt=None) in self.companies[owned].parents:
                continue
            self.add_relation(owner, owned)
            added += 1
        return added

    def add_researched_owners(self) -> int:
        """Mark public the companies `RESEARCHED_OWNERS` names, with their owners.

        A company by its KRS number is joined like an owner the register names,
        so it carries the flag down to whatever the company owns; a gmina,
        powiat, województwo, the Treasury, KOWR or KZN becomes a `teryt` owner,
        as `company_from_api_krs` makes one. The stake is the table's where the
        register gives none. A company the crawl does not describe is left out
        rather than waited on. Returns how many it marked.
        """
        marked = 0
        for krs, researched in RESEARCHED_OWNERS.items():
            company = self.companies.get(krs)
            if company is None:
                continue
            company.is_public = True
            marked += 1
            for owner in researched.owners:
                share = percent(owner.share)
                if owner.krs is not None:
                    if owner.krs not in self.companies:
                        continue
                    if Owner(owner.krs, None) not in company.parents:
                        self.add_relation(owner.krs, krs)
                    add_owner(company.parents, Owner(owner.krs, None, share=share))
                    continue
                # The company's own województwo settles a name two units share,
                # as it does for an odpis: Powiat Świdnicki is in two of them.
                resolved = self.owner_outside_krs(owner.name, company)
                if resolved is None or resolved == AMBIGUOUS:
                    continue
                if rounded_up(owner.name, resolved):
                    share = None
                add_owner(company.parents, Owner(None, resolved, share=share))
        return marked

    def add_public_founders(self) -> int:
        """Mark public the foundations and associations a public body set up.

        `PUBLIC_FOUNDERS` names the founders, which the register never does. A
        founder is not a shareholder, so it goes in `founded_by` rather than
        `parents`: no ownership edge is drawn in this graph, and the body is
        marked public itself, carrying the flag down to what it owns. A body the
        crawl does not describe is left out. Returns how many it marked.

        A founder is resolved the way `add_researched_owners` resolves an owner:
        a company by its KRS number, whether or not the crawl describes it (the
        site may, and the ingest skips one it does not hold), and a gmina or the
        Treasury by name with `JstIndex`. A university or the Polish Academy of
        Sciences is neither, so it stays on record in `PUBLIC_FOUNDERS` only.
        """
        marked = 0
        for krs, founded in PUBLIC_FOUNDERS.items():
            company = self.companies.get(krs)
            if company is None:
                continue
            if not company.is_public:
                self.company_sources[krs] = self.company_sources.get(krs, set()) | {
                    Source("hardcoded", reason=PUBLIC_FOUNDER)
                }
            company.is_public = True
            marked += 1
            for founder in founded.founders:
                resolved = self.resolve_founder(founder, company)
                if resolved is not None and resolved not in company.founded_by:
                    company.founded_by.append(resolved)
        return marked

    def add_public_members(self) -> int:
        """Mark public the associations with a public body among their voting members.

        `PUBLIC_MEMBERS` names them; the register never lists an association's
        members. No member is drawn, as owner or founder: a union of gminas has
        dozens, and none of them owns it. The body is marked public itself,
        which carries the flag down to what it owns. A body the crawl does not
        describe is left out. Returns how many it marked.
        """
        marked = 0
        for krs in PUBLIC_MEMBERS:
            company = self.companies.get(krs)
            if company is None:
                continue
            if not company.is_public:
                self.company_sources[krs] = self.company_sources.get(krs, set()) | {
                    Source("hardcoded", reason=PUBLIC_MEMBER)
                }
            company.is_public = True
            marked += 1
        return marked

    def resolve_founder(
        self, founder: ResearchedOwner, company: KrsCompany
    ) -> Owner | None:
        """A founder as an `Owner`, or None where it cannot be placed."""
        if founder.krs is not None:
            return Owner(krs=founder.krs, teryt=None)
        if self.jst_index is None:
            return None
        # The body's own województwo settles a name two units share, as it does
        # for an owner in `add_researched_owners`.
        seat = (company.teryt_code or "")[:2] or None
        resolved = self.jst_index.resolve(founder.name, seat)
        if resolved is None or resolved == AMBIGUOUS:
            return None
        return Owner(krs=None, teryt=resolved)

    def process_api_krs_blob(
        self, blob_name: str, data, postal_codes: DataFrame
    ) -> None:
        if "Biuletyn" in blob_name:
            return
        c = company_from_api_krs(
            postal_codes,
            self.teryt,
            data,
            self.jst_index,
            self.public_owner_regons,
            self.public_owner_names,
        )
        self.take_from_odpis(blob_name, c)
        if c is None:
            return
        self.add_company(c)
        self.add_company_source(c.krs, blob_name)
        if names_an_owner(data, self.jst_index):
            self.owner_on_record.add(c.krs)
        if nobody_unlisted(data):
            self.wholly_listed.add(c.krs)
        self.owner_regons.extend((regon, c.krs) for regon in unplaced_owners(data))

    def take_from_odpis(self, blob_name: str, c: KrsCompany | None) -> None:
        """Give a company rejestr.io described the name, town and seat of its odpis.

        `add_company` keeps the first answer, and rejestr.io's feeds are read
        first. Their copy of the register is as old as the feed, and misspells
        some of it: "Łoszczowa" for Włoszczowa, "BIELSKU- BIAŁEJ". Their code of
        the place is their own, and put Bank Pekao (0000014843) in Olsztyn.

        No query named the register until June 2026. An answer to one of those,
        `<krs>/date=`, is read after `<krs>/?rejestr=` and has no say where the
        company was asked about since: it is the older of two, or about a
        company the register no longer holds.
        """
        if "?rejestr=" in blob_name:
            krs = blob_name.split("OdpisAktualny/", 1)[1].split("/", 1)[0]
            self.asked_by_register.add(krs)
        elif c is not None and c.krs in self.asked_by_register:
            return
        if c is not None and (known := self.companies.get(c.krs)) is not None:
            known.name = c.name or known.name
            known.city = c.city or known.city
            # A seat that names no gmina there is now says less than the feed's.
            if len(c.teryt_code or "") >= GMINA_CODE_LENGTH:
                known.teryt_code = c.teryt_code

    def compute_public_krss(self, hardcoded) -> set[str]:
        """Base case: companies explicitly public or hardcoded as public.

        REGON's ownership code is the one source consulted only when the
        register has nothing to say, which is what `owner_on_record` tracks. It
        is a code a company files once and seldom revisits. Where KRS does name
        an owner, the two agree on 2,054 of the 2,129 companies REGON calls
        public. Of the 75 they disagree on, the register shows 19 owned by
        people alone and 54 by another company. So an owner in the register
        outranks the code, and a register that names nobody does not.
        """
        public_krss = set()
        for company in self.companies.values():
            nip = nip_digits(company.nip)
            if nip is not None and nip in self.treasury_stakes:
                # Prokuratoria's own list of the Treasury's stakes. No gate:
                # an owner the odpis names does not contradict a stake the
                # register leaves out. The share files it under Skarb
                # Państwa too (`entities.company_categories`).
                company.treasury_share = self.treasury_stakes[nip]
                company.treasury_owners = self.treasury_owners.get(nip, [])
                if not company.is_public:
                    self.company_sources[company.krs] = self.company_sources.get(
                        company.krs, set()
                    ) | {Source("hardcoded", reason=TREASURY_STAKE)}
                company.is_public = True
            if company.is_public:
                public_krss.add(company.krs)
            hc = hardcoded.get(company.krs)
            if hc and any(
                src
                in [
                    "MINISTERSTWO_KULTURY_DZIEDZICTWA_NARODOWEGO_KRSs",
                    "SPOLKI_SKARBU_PANSTWA",
                ]
                for src in hc.sources
            ):
                public_krss.add(company.krs)
                company.is_public = True
            if (
                hc
                and REGON_PUBLIC_OWNERSHIP in hc.sources
                and company.krs not in self.owner_on_record
            ):
                public_krss.add(company.krs)
                company.is_public = True
            elif (
                not company.is_public
                and company.krs not in self.owner_on_record
                and not company.parents
                and self.public_by_identity(company)
            ):
                public_krss.add(company.krs)
                company.is_public = True
                self.company_sources[company.krs] = self.company_sources.get(
                    company.krs, set()
                ) | {Source("hardcoded", reason=REGON_PUBLIC_IDENTITY)}
        return public_krss

    def public_by_identity(self, company: KrsCompany) -> bool:
        """Whether REGON files the company itself as publicly owned.

        By its own REGON or NIP, where `REGON_PUBLIC_OWNERSHIP` goes by the
        catalogue's KRS column. Measured over the 10-14 companies_merged it
        adds 42 companies, every one checked: 40 struck off, each an SPZOZ
        turned into a spółka, a state enterprise or research unit
        commercialised, an institute moved into the Łukasiewicz network, or a
        public sp. z o.o. become an SA - the identifiers passed to the
        successor, and the catalogue row carries the successor's KRS. The other
        two are alive and named nowhere else: Fundacja Rozwoju Systemu
        Edukacji, the education ministry's, and Sudeckie Stowarzyszenie
        Inicjatyw Gospodarczych, which a powiat and five gminas founded.

        Read only for a company nothing else names an owner of - neither its
        odpis nor a feed, as none of the 42 has - since a code a company filed
        once outranks no owner on record.
        """
        return (
            regon_stem(company.regon) in self.public_regons
            or nip_digits(company.nip) in self.public_nips
        )

    def build_parent_to_children(self) -> dict[str, list[str]]:
        parent_to_children: dict[str, list[str]] = {}
        for company in self.companies.values():
            for child in company.children:
                parent_to_children.setdefault(company.krs, []).append(child)
            for owner in company.parents:
                if owner.krs:
                    parent_to_children.setdefault(owner.krs, []).append(company.krs)

        for relations in self.awaiting_relations.values():
            for p_id, child_id in relations:
                parent_to_children.setdefault(p_id, []).append(child_id)

        return parent_to_children

    def propagate_is_public(
        self, public_krss: set[str], parent_to_children: dict[str, list[str]]
    ) -> None:
        queue = list(public_krss)
        while queue:
            curr = queue.pop(0)
            for child in parent_to_children.get(curr, []):
                if child in self.companies and not self.companies[child].is_public:
                    self.companies[child].is_public = True
                    queue.append(child)

    def build_output(self, hardcoded) -> list[KrsCompany]:
        output = []
        for company in self.companies.values():
            company_sources = self.company_sources.get(company.krs, set())
            hc = hardcoded.get(company.krs)
            if hc:
                for src in hc.sources:
                    company_sources.add(Source(source="hardcoded", reason=src))

            output.append(
                dataclasses.replace(
                    company, sources=sorted(company_sources, key=Source.sort_key)
                )
            )
        return output

    def process(self, ctx: Context):
        """
        Iterates through GCS files from rejestr.io, parses them,
        and extracts information about companies.
        """
        postal_codes = self.postal_codes.read_or_process(ctx)
        self.jst.read_or_process(ctx)
        self.jst_index = getattr(self.jst, "index", None)
        self.hardcoded_companies.process(ctx)
        hardcoded = self.hardcoded_companies.all_companies_krs
        self.public_regons = self.hardcoded_companies.public_regons
        self.public_nips = self.hardcoded_companies.public_nips
        wykaz = read_treasury_list(ctx)
        self.treasury_stakes = treasury_stakes(wykaz)
        self.treasury_owners = treasury_owners(wykaz)
        self.public_owner_regons = self.hardcoded_companies.public_owner_regons
        self.public_owner_names = self.hardcoded_companies.public_owner_names

        for blob_name, data in self.iterate_blobs(ctx, "rejestr.io"):
            self.process_rejestrio_blob(blob_name, data, postal_codes)

        if self.unknown_relations:
            # A kind of connection between two companies that neither
            # PARENT_RELATION nor IGNORED_PARENT knows. It is read as "not
            # ownership", which is the safe reading, but if it turns out to be
            # one it is a company that will not inherit being public.
            print(f"Unclassified rejestr.io relations: {dict(self.unknown_relations)}")

        for blob_name, data in self.iterate_blobs(ctx, "api-krs.ms.gov.pl"):
            self.process_api_krs_blob(blob_name, data, postal_codes)

        seats = self.seats_on_file(ctx)
        if seats is not None:
            # Only with the seats: the entries are built from every odpis on
            # file, which a CI runner without the PESEL key never reads.
            noted = self.note_struck_off_on_file(
                self.odpis_entries.read_or_process(ctx)
            )
            print(f"Struck off by the odpis on file alone: {noted} companies")
        added = self.add_owners_at_strike_off()
        print(
            f"Owners at strike-off: {added} holdings joined, over "
            f"{len(self.struck_off)} struck-off companies"
        )
        if seats is not None:
            found = self.add_public_owners_on_file(seats)
            print(f"Public owners at strike-off on file: {found} companies")
            hospitals = self.add_hospitals_on_file(seats)
            print(f"SPZOZ by the odpis on file alone: {hospitals} bodies")
        joined = self.add_owners_by_regon()
        print(f"Owners by REGON: {joined} holdings joined")
        marked = self.add_researched_owners()
        print(f"Researched owners: {marked} of {len(RESEARCHED_OWNERS)} companies")
        founded = self.add_public_founders()
        print(f"Public founders: {founded} of {len(PUBLIC_FOUNDERS)} bodies")
        joined_by = self.add_public_members()
        print(f"Public members: {joined_by} of {len(PUBLIC_MEMBERS)} associations")

        public_krss = self.compute_public_krss(hardcoded)
        parent_to_children = self.build_parent_to_children()
        self.propagate_is_public(public_krss, parent_to_children)
        if seats is not None:
            sold, left_out = self.add_former_owners(seats, partial(read_holdings, ctx))
            print(
                f"Former public owners: {sold} private companies; {left_out} "
                "owners struck out with no sale the register shows"
            )
        output = self.build_output(hardcoded)

        self.check_awaiting()
        return self.frame(output)

    def frame(self, output: list[KrsCompany]) -> DataFrame:
        """The companies as written, with whether each is struck off.

        `struck_off` is a column rather than a field of `Company`, which every
        company pipeline shares: it is for what reads this output, as
        `krs_odpis` does to ask for a live company's odpis before a struck-off
        one's. True where rejestr.io says the register has struck the company
        off (`struck_off_after`), or the odpis pełny on file does
        (`struck_off_on_file`); `Companies` reads rows into `Company` and
        drops it.
        """
        frame = DataFrame.from_records([dataclasses.asdict(c) for c in output])
        frame["struck_off"] = [c.krs in self.struck_off for c in output]
        return frame

    def check_awaiting(self):
        for k, vs in self.awaiting_relations.items():
            for v in vs:
                if v[0] == k:
                    continue

                raise ValueError(f"Awaiting relations not empty: {k} {v}")


def company_from_rejestrio(data: dict, pcs: DataFrame | None = None) -> KrsCompany:
    krs = data["numery"]["krs"]
    # The full name, shortened by `short_name` rather than taken as rejestr.io
    # shortens it: its `skrocona` drops whatever legal form the name ends with
    # and the status after it, so OPOLSKA IZBA GOSPODARCZA was "OPOLSKA".
    nazwy = data["nazwy"]
    legal_form = (data.get("stan") or {}).get("forma_prawna")
    name = short_name(nazwy.get("pelna"), legal_form) or nazwy.get("skrocona")
    adres = data.get("adres") or {}
    city = adres.get("miejscowosc") or ""
    # Prefer powiat (4 digits) if available
    codes = adres.get("teryt") or {}
    teryt_code = codes.get("powiat") or codes.get("wojewodztwo") or ""

    if pcs is not None:
        # rejestr.io calls it `kod`; `kodPocztowy` is what api-krs calls it.
        postal_code = adres.get("kod") or adres.get("kodPocztowy")
        # The address is the register's and the code rejestr.io's own: it files
        # Warszawa's 00-1xx and 01-0xx under Olsztyn. Within a województwo the
        # code stands: the table has 25-558 Kielce in Kazimierza Wielka.
        place = gmina_at(pcs, city, postal_code)
        if place and (len(teryt_code) < 4 or place[:2] != teryt_code[:2]):
            teryt_code = place
        teryt_code = teryt_code or get_teryt(pcs, city, postal_code)

    nip = data.get("numery", {}).get("nip")
    regon = data.get("numery", {}).get("regon")

    return KrsCompany(
        krs=krs, name=name, city=city, teryt_code=teryt_code, nip=nip, regon=regon
    )


#: The register is inconsistent about the hyphen in "Kudowa-Zdrój" and
#: "Kędzierzyn-Koźle"; GeoNames is not.
_SPACED_HYPHEN = re.compile(r"\s*-\s*")
_SPA_SUFFIX = re.compile(r"\s+(zdrój|zdroj)$")


def normalize_city(city: str) -> str:
    """A city name in the form the postal code table spells it.

    The same "M. NOWY SĄCZ" prefix TERYT names never carry, plus the hyphen: a
    company whose city no table matches is a company with no region at all, and
    every rewrite here was one of those.
    """
    city = _SPACED_HYPHEN.sub("-", normalize_unit_name(city))
    return _SPA_SUFFIX.sub(r"-\1", city)


def _dominant(candidates: DataFrame) -> str | None:
    """The TERYT code of these rows, if they are near enough unanimous.

    Near enough and not exactly, because one stray row - a hamlet sharing a
    name or a postal code with a town - should not disqualify the town.
    """
    if candidates.empty:
        return None
    counts = candidates["teryt"].value_counts()
    if counts.empty:
        return None
    if counts.iloc[0] / len(candidates) > 0.9:
        return counts.index[0]
    return None


#: How long a TERYT code that names a gmina is.
GMINA_CODE_LENGTH = 6


def _spellings(city: str) -> list[str]:
    """A town as given and as the postal code table would spell it."""
    return [n for n in dict.fromkeys([city.lower(), normalize_city(city)]) if n]


def gmina_at(pcs: DataFrame, city: str, code: str | None) -> str | None:
    """The gmina of the row a town and its postal code name together, if any."""
    rows = pcs[pcs["postal_code"] == (code or "").replace(" ", "")]
    for name in _spellings(city):
        exact = rows[rows["city"] == name]
        if not exact.empty:
            return exact.iloc[0]["teryt"]
    return None


def get_teryt(pcs: DataFrame, city: str, code: str | None, seat: str = ""):
    """Where a company sits, as a TERYT code: `seat`, what the register's
    „siedziba” says (`Teryt.parse_siedziba`), and its address for the rest.

    A seat that names a gmina is the answer. One that stops above it is where
    the address is looked for, and nowhere else: a town the table lacks may be
    a village's name far away, as Czarnków is near Legnica. Tried in order of
    how much each answer is worth: the whole address agreeing on one row, then
    the two keys that only guess - the city name, and the postal code, which
    places the addresses no name in the table matches.
    """
    if len(seat) >= GMINA_CODE_LENGTH:
        return seat
    if seat:
        pcs = pcs[pcs["teryt"].str.startswith(seat)]
    code = (code or "").replace(" ", "")

    exact = gmina_at(pcs, city, code)
    if exact is not None:
        return exact

    for name in _spellings(city):
        by_city = _dominant(pcs[pcs["city"] == name])
        if by_city is not None:
            return by_city

    # "Warszawa-Włochy" is a district, and in no table keyed on city names;
    # 04-128 is in every one.
    if code:
        by_code = _dominant(pcs[pcs["postal_code"] == code])
        if by_code is not None:
            return by_code

    if seat:
        # A powiat or a województwo, which every consumer reads as a prefix of
        # the code it wanted, and which beats having no region at all.
        return seat

    if (city, code) not in _UNPLACED:
        # Once per address: the same few towns came back 67 times a run.
        _UNPLACED.add((city, code))
        print(f"Failing to find teryt code for: '{city}' '{code}'")
    return ""


#: The addresses `get_teryt` has said it cannot place, so it says each once.
_UNPLACED: set[tuple[str, str]] = set()


def company_from_api_krs(  # noqa: PLR0915
    pcs: DataFrame,
    teryt: Teryt,
    data: dict,
    jst: "JstIndex | None" = None,
    public_owner_regons: typing.Collection[str] = frozenset(),
    public_owner_names: typing.Collection[str] = frozenset(),
) -> KrsCompany | None:
    """The company an OdpisAktualny describes, or None for a 404.

    `public_owner_regons` are the REGON numbers of entities outside KRS that
    REGON files as publicly owned (`scrapers.krs.data.public_owner_regons`);
    an owner named without a KRS number is public if its REGON is one of them,
    or, named with no REGON either, if its name is one of
    `public_owner_names`.
    """
    try:
        if data.get("title") == "Not Found":
            return None

        odpis = data["odpis"]
        krs = odpis.get("naglowekA").get("numerKRS")
        dane = odpis.get("dane", {})
        dzial1 = dane.get("dzial1", {})
        nazwa = dzial1.get("danePodmiotu", {}).get("nazwa")
        siedziba_i_adres = dzial1.get("siedzibaIAdres", {})
        adres = siedziba_i_adres.get("adres", {})
        siedziba = siedziba_i_adres.get("siedziba", {})
        miejscowosc = adres.get("miejscowosc", "").lower()
        postal_code = adres.get("kodPocztowy")

        activity = []
        if odpis["naglowekA"]["rejestr"] == "RejP":
            activity = parse_activity_from_api_krs(dane.get("dzial3", {}))

        is_public = "organPodmiotZalozycielskiMinisterNadzorujacy" in dzial1

        form = dzial1.get("danePodmiotu", {}).get("formaPrawna")
        # Which organ the register itself names, as opposed to the one the
        # legal form implies. See `scrapers.krs.organs`: it is the finer
        # answer, and the one /eksploruj/szpitale reports, but it is not the
        # one anything decides pay on - "brak" is the register listing no
        # organ, which for an SPZOZ is the usual case rather than evidence of
        # a paid board. `entities.company_bodies` still rules on that, off
        # `form`.
        supervisory_organ = supervision_kind(dane.get("dzial2", {}))

        # `siedziba` is the register's own answer to which województwo,
        # powiat, gmina and locality this company is in - names rather than a
        # code, but names the postal code table seldom has to be asked about.
        teryt_code = get_teryt(
            pcs,
            miejscowosc,
            postal_code,
            seat=teryt.parse_siedziba(
                siedziba.get("wojewodztwo", ""),
                siedziba.get("powiat", ""),
                siedziba.get("gmina", ""),
                siedziba.get("miejscowosc", ""),
            ),
        )
        owners: list[Owner] = []

        # Which wojewodztwo the company itself sits in, used only to break a tie
        # between two units of the same name. Read off the register's own
        # `siedziba` rather than the postal-code lookup: those names are clean
        # uppercase nominatives and only 6 of 7,835 crawls have a malformed one.
        seat_wojewodztwo = None
        if jst is not None:
            siedziba = (dzial1.get("siedzibaIAdres") or {}).get("siedziba") or {}
            seat_wojewodztwo = jst.wojewodztwo_code(siedziba.get("wojewodztwo"))

        # Who is listed as wspolnik or jedyny akcjonariusz. A government owner
        # is named and nothing more - the register carries no TERYT code - so
        # the name has to be resolved. This used to take the *company's own*
        # seat and truncate it to the length the prefix implied, which is right
        # only when the owner happens to be the local government where the
        # company sits: Gmina Miasta Gdansk, holding 10.7% of a Gdynia-seated
        # PKP SKM, came out as Gdynia. It also collapsed every co-owner onto one
        # value, so the sixteen gminy that own KRS 0000094136 were one.
        wspolnicy = dzial1.get("wspolnicySpzoo", []) + dzial1.get(
            "jedynyAkcjonariusz", []
        )
        kapital = (dzial1.get("kapital") or {}).get("wysokoscKapitaluZakladowego")
        stakes = register_stakes(wspolnicy, amount((kapital or {}).get("wartosc")))
        for w, share in zip(wspolnicy, stakes):
            if "nazwa" not in w:
                continue

            resolved = jst.resolve(w["nazwa"], seat_wojewodztwo) if jst else None
            if resolved == SKARB_PANSTWA:
                # The Treasury owns 110 of the companies here, and the site has
                # a place node for it. It is carried as an owner like any other,
                # but through `teryt` holding the sentinel rather than a code -
                # the Treasury is not a territory and must never be given a
                # TERYT, or it would compete with real regions for a company's
                # seat.
                #
                # `CompaniesPayloads` and `uploader.submit_company` split it out
                # of `owner_teryts` into `owner_skarb_panstwa`, and the ingest
                # resolves that to the node. It deliberately does not travel as
                # a KRS number: `findCompanyByKRS` 404s on a sentinel, and one
                # 404 used to abort the whole upload.
                add_owner(owners, Owner(None, SKARB_PANSTWA, share=share))
                is_public = True
                continue
            if resolved == AMBIGUOUS:
                # Two units of the same name in different powiaty and nothing to
                # choose between them. The company is still public - the owner is
                # certainly *a* gmina - but no edge can be drawn to one.
                is_public = True
                continue
            resolved = resolved or body_with_a_page(w["nazwa"])
            if resolved:
                if rounded_up(w["nazwa"], resolved):
                    # A gmina's stake is not its powiat's.
                    share = None
                add_owner(owners, Owner(None, resolved, share=share))
                is_public = True
                continue

            parent_krs = owner_krs(w, krs)
            if parent_krs:
                add_owner(owners, Owner(parent_krs, None, share=share))
                continue

            if public_body(w["nazwa"]):
                # A union of gminas, the metropolis, or a state agency, fund or
                # bank: public, with neither a region, a KRS number nor a page
                # to draw an edge to. Wodociągi Kieleckie (a union of gminas)
                # reads as private without it.
                is_public = True
            elif owner_regon(w) in public_owner_regons:
                # Any other owner with no KRS number, which the register names
                # by its REGON instead, and REGON's own ownership code puts in
                # the public sector: ZGIERSKA SPÓŁKA WODNA, 92.5% of Wodociągi i
                # Kanalizacja-Zgierz, a water association REGON files under 133;
                # a public university's spin-offs; a gmina the register
                # misspells, "GMINA I MIASTRO WYSZOGRÓD". Public, and nothing to
                # draw an edge to. Only for an entity outside KRS: a company
                # has its own odpis, whose owners outrank the code, and is
                # joined by `CompaniesKRS.add_owners_by_regon` instead.
                is_public = True
            elif (
                not owner_regon(w) and public_name_key(w["nazwa"]) in public_owner_names
            ):
                # Named with neither a KRS number nor a REGON, by a name the
                # catalogue files as public: Uniwersytet Medyczny im. Karola
                # Marcinkowskiego, owner of Uniwersyteckie Centrum Transferu
                # Technologii Medycznych (0000369095).
                is_public = True

        identyfikatory = dzial1.get("danePodmiotu", {}).get("identyfikatory", {})
        nip = identyfikatory.get("nip")
        regon = identyfikatory.get("regon")

        return KrsCompany(
            krs=krs,
            name=short_name(nazwa, form),
            city=miejscowosc,
            teryt_code=teryt_code,
            nip=nip,
            regon=regon,
            parents=owners,
            activity=activity,
            form=form,
            is_public=is_public,
            supervisory_organ=supervisory_organ,
        )
    except KeyError as e:
        raise ValueError(
            f"Failed to extract company data from API KRS response: {e}, data: {data}"
        ) from e
    except TypeError as e:
        print(data)
        raise ValueError(f"Wrong data: {data}") from e


def owner_krs(wspolnik: dict, company: str) -> str | None:
    """The KRS number an odpis of `company` gives an owner, or None.

    None for the register's blank, ten zeros, and for the company's own number,
    which is no owner's. It stands beside the company's own shares, as the ones
    BEST LEASING (0000091137) bought back to redeem, or by mistake beside
    somebody else, as KOWR, the owner of all of VITRA TRADE (0000465110), who
    is then read by name and REGON like any owner without a number.
    """
    krs = (wspolnik.get("krs") or {}).get("krs")
    return krs if krs and krs not in ("0000000000", company) else None


def owner_regon(wspolnik: dict) -> str | None:
    """The 9-digit REGON an odpis gives an owner, or None."""
    return regon_stem((wspolnik.get("identyfikator") or {}).get("regon"))


def krs_by_regon(
    companies: typing.Iterable[tuple[str | None, str]],
    struck_off: typing.Collection[str] = frozenset(),
) -> dict[str, str]:
    """The KRS number each REGON among `(regon, krs)` stands for.

    A REGON two KRS numbers share is a company and the successor its
    identifiers passed to, and stands for the one of them not in `struck_off`
    - the one an owner's shares are with now. Where that leaves more than one,
    it answers nothing. `FUND_HOLDERS` answers for the funds, which carry no
    KRS number of their own.
    """
    seen: dict[str, set[str]] = {}
    for regon, krs in companies:
        stem = regon_stem(regon)
        if stem:
            seen.setdefault(stem, set()).add(krs)
    found = {}
    for stem, krss in seen.items():
        live = krss - set(struck_off) if len(krss) > 1 else krss
        if len(live) == 1:
            found[stem] = next(iter(live))
    for stem, fund in FUND_HOLDERS.items():
        if fund.holder.krs:
            found[stem] = fund.holder.krs
    return found


def unplaced_owners(data: dict) -> list[str]:
    """The REGON of each owner an odpis names without a KRS number."""
    odpis = data.get("odpis") or {}
    company = odpis.get("naglowekA", {}).get("numerKRS")
    dzial1 = odpis.get("dane", {}).get("dzial1", {})
    regons = []
    for w in dzial1.get("wspolnicySpzoo", []) + dzial1.get("jedynyAkcjonariusz", []):
        if "nazwa" not in w:
            continue
        regon = owner_regon(w)
        if not owner_krs(w, company) and regon:
            regons.append(regon)
    return regons


def names_an_owner(data: dict, jst: "JstIndex | None" = None) -> bool:
    """Whether the odpis says who owns the company, in terms this module reads.

    True when dzial 1 lists a natural person, a company by its KRS number, or a
    government the name resolves to - an answer, whichever way it points. False
    when it lists nobody: the register publishes the shareholders of a spolka
    akcyjna only when there is exactly one, so that is every SA with several,
    and every association and foundation too. Also False when all it lists are
    names nothing here can place: a public university, a state agency, a
    zwiazek gmin, a city's holding company written without its KRS number - or
    a foreign company. REGON then answers for all of them alike. Going by the owners'
    names that is right for 74 of the 76 such companies it calls public; the
    other two belong to a GmbH and to an economists' society.

    Karkonoska Agencja Rozwoju Regionalnego is the first kind. Its odpis has no
    shareholder section at all, so it was published as private, although REGON
    records it as owned by local government and a correction proposed on the
    site said the same.
    """
    odpis = data.get("odpis") or {}
    company = odpis.get("naglowekA", {}).get("numerKRS")
    dzial1 = odpis.get("dane", {}).get("dzial1", {})
    siedziba = (dzial1.get("siedzibaIAdres") or {}).get("siedziba") or {}
    seat_wojewodztwo = (
        jst.wojewodztwo_code(siedziba.get("wojewodztwo")) if jst else None
    )
    for w in dzial1.get("wspolnicySpzoo", []) + dzial1.get("jedynyAkcjonariusz", []):
        # A person comes masked, as a surname and first names, never a `nazwa`
        if "nazwisko" in w or "imiona" in w:
            return True
        if "nazwa" not in w:
            continue
        if owner_krs(w, company):
            return True
        if jst is not None and jst.resolve(w["nazwa"], seat_wojewodztwo):
            return True
    return False


def parse_activity_from_api_krs(dzial3: dict) -> list[str]:
    """
    Extracts the list of activities (PKD codes) from the API KRS response.
    """

    def parse_entry(entry: dict) -> str:
        kod_dzial = entry.get("kodDzial", "")
        kod_klasa = entry.get("kodKlasa", "")
        kod_podklasa = entry.get("kodPodklasa", "")
        return f"{kod_dzial}.{kod_klasa}.{kod_podklasa}"

    activities = []
    if "celDzialaniaOrganizacji" in dzial3:
        # We don't handle Stowarzyszenia yet
        # TODO support them
        return []

    pkd_entry = dzial3.get("przedmiotDzialalnosci", [])
    for entry in pkd_entry["przedmiotPrzewazajacejDzialalnosci"]:
        activities.append(parse_entry(entry))
    for entry in pkd_entry.get("przedmiotPozostalejDzialalnosci", []):
        activities.append(parse_entry(entry))
    return activities
