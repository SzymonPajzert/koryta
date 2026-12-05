"""Draft pages for the sitting MPs and senators who have no page on koryta.pl.

Writes one person payload a line for the uploader, and a report of every MP
and senator with the page they already have, if any:

    curl -s https://api.sejm.gov.pl/sejm/term10/MP > MP.json
    uv run python -m scripts.parliament_pages --sejm-mps MP.json \\
        --export ~/.cache/koryta/firestore-export/date=<newest> \\
        --report parliament_pages.csv > parliament_pages.jsonl
    uv run koryta_uploader --type person < parliament_pages.jsonl
    uv run koryta_uploader --type person --endpoint https://koryta.pl --prod \\
        --submit < parliament_pages.jsonl

The first uploader call only prints; the second writes. The Sejm API does not
answer every network (it did not answer predator's on 2026-12-04), hence the
file.

Who sits: the Sejm API's `active` MPs, and the XI-term senators senat.gov.pl
lists without „mandat wygasł”. Each payload carries the person's birth date,
the plwiki article whose Wikidata birth date is theirs, the 2023 run from
PKW's 2023 lists (`person_pkw`), and the party their PKW statement names:
the membership they declared, else the committee's party where it is one
party alone - a joint list names no one party (decision task
decide-whether-a-joint-list-gives-both-parties).

Pages are drafts, and only people with no page are sent: decision on
2026-12-05. Somebody whose name and birth date a page stores already, or whose
name a page stores with no birth date to tell, is only listed in the report:
the ingest would update the first and hold the second.
"""

import argparse
import csv
import dataclasses
import glob
import html
import json
import re
import sys
import time
import unicodedata
from collections.abc import Iterable, Iterator
from pathlib import Path

import requests
from leveldb_export import parse_leveldb_documents  # type: ignore

from scrapers.pkw.affiliations import parties_of_statement
from scrapers.pkw.elections import parties_of_committee

USER_AGENT = "koryta-pl/0.1 (+https://koryta.pl)"
SENATE = "https://www.senat.gov.pl"
SEJM_PROFILE = "https://www.sejm.gov.pl/Sejm10.nsf/posel.xsp?id={id:03d}&type=A"
PLWIKI_API = "https://pl.wikipedia.org/w/api.php"
WIKIDATA_API = "https://www.wikidata.org/w/api.php"
#: The plwiki articles that link every member of the current terms.
WIKI_LISTS = {
    "Sejm": "Posłowie na Sejm Rzeczypospolitej Polskiej X kadencji",
    "Senat": "Senat Rzeczypospolitej Polskiej XI kadencji",
}
PKW_TYPES = {"Sejm": "sejmu", "Senat": "senatu"}
TERM = {"Sejm": "X", "Senat": "XI"}

VOIVODESHIPS = {
    "dolnośląskie": "02",
    "kujawsko-pomorskie": "04",
    "lubelskie": "06",
    "lubuskie": "08",
    "łódzkie": "10",
    "małopolskie": "12",
    "mazowieckie": "14",
    "opolskie": "16",
    "podkarpackie": "18",
    "podlaskie": "20",
    "pomorskie": "22",
    "śląskie": "24",
    "świętokrzyskie": "26",
    "warmińsko-mazurskie": "28",
    "wielkopolskie": "30",
    "zachodniopomorskie": "32",
}
MONTHS = {
    "stycznia": 1,
    "lutego": 2,
    "marca": 3,
    "kwietnia": 4,
    "maja": 5,
    "czerwca": 6,
    "lipca": 7,
    "sierpnia": 8,
    "września": 9,
    "października": 10,
    "listopada": 11,
    "grudnia": 12,
}


@dataclasses.dataclass
class Member:
    """One sitting member of either chamber, as the chamber lists them."""

    chamber: str
    roster_id: str
    first: str
    last: str
    birth_date: str | None
    profile: str
    second: str | None = None
    district: str = ""
    district_name: str = ""
    voivodeship: str | None = None
    club: str = ""
    committee: str | None = None
    wikipedia: str | None = None
    wiki_birth_date: str | None = None
    pkw: dict | None = None
    pages: list[dict] = dataclasses.field(default_factory=list)
    status: str = ""
    notes: list[str] = dataclasses.field(default_factory=list)

    @property
    def name(self) -> str:
        return " ".join(part for part in (self.first, self.second, self.last) if part)


def fold(text: str) -> str:
    """Lowercased and without diacritics; ł has no decomposition, so by hand."""
    text = text.replace("ł", "l").replace("Ł", "L")
    text = unicodedata.normalize("NFKD", text)
    return "".join(c for c in text if not unicodedata.combining(c)).lower()


def name_key(name: str) -> tuple[str, str] | None:
    """First given name and surname, folded: what a page and a list share past
    any middle name one of them writes."""
    words = re.sub(r"\s*\(.*?\)\s*", " ", name).split()
    if len(words) < 2:
        return None
    return fold(words[0]), fold(words[-1])


def polish_date(text: str) -> str | None:
    """`8 grudnia 1979` as 1979-12-08, from the first such date in `text`."""
    found = re.search(r"(\d{1,2})\s+([a-ząćęłńóśźż]+)\s+(\d{4})", text)
    if not found or found.group(2) not in MONTHS:
        return None
    day, month, year = int(found.group(1)), MONTHS[found.group(2)], found.group(3)
    return f"{year}-{month:02d}-{day:02d}"


def plain_text(page: str) -> str:
    page = re.sub(r"<script.*?</script>|<style.*?</style>", "", page, flags=re.S)
    return re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", " ", page)))


# --- rosters ---------------------------------------------------------------


def sejm_members(api_list: list[dict]) -> list[Member]:
    """The Sejm API's sitting MPs."""
    return [
        Member(
            chamber="Sejm",
            roster_id=str(mp["id"]),
            first=mp["firstName"],
            second=mp.get("secondName") or None,
            last=mp["lastName"],
            birth_date=mp.get("birthDate"),
            profile=SEJM_PROFILE.format(id=int(mp["id"])),
            district=str(mp.get("districtNum") or ""),
            district_name=mp.get("districtName") or "",
            voivodeship=VOIVODESHIPS.get(mp.get("voivodeship") or ""),
            club=mp.get("club") or "",
        )
        for mp in api_list
        if mp.get("active")
    ]


SENATOR_LINK = re.compile(r'href="(/sklad/senatorowie/senator,(\d+),11,[^"]+)"')


def senate_roster(list_page: str) -> list[tuple[str, str, str]]:
    """(id, name, profile path) of the senators the list shows as sitting.

    Each senator's entry runs from their link to the next one's; a senator
    who left carries „mandat wygasł” and a date in it, one who died „zmarł”."""
    links = list(SENATOR_LINK.finditer(list_page))
    named: dict[str, tuple[str, str, str]] = {}
    left: set[str] = set()
    for index, link in enumerate(links):
        end = links[index + 1].start() if index + 1 < len(links) else len(list_page)
        entry = list_page[link.start() : end]
        if re.search(r"mandat wygas|\bzmarła?\b", plain_text(entry).lower()):
            left.add(link.group(2))
        # A photo links the profile too, with no text: the name is the other link.
        name = plain_text(entry[entry.find(">") + 1 : entry.find("</a>")]).strip()
        if name:
            named.setdefault(link.group(2), (link.group(2), name, link.group(1)))
    return [entry for senator, entry in named.items() if senator not in left]


def senator_profile(page: str) -> dict:
    """Birth date, full name, constituency and committee from a senator's
    profile, whose biography opens „Urodził się …” or „Michał Tomasz Kamiński
    urodził się …”."""
    text = plain_text(page)
    born = re.search(
        r"((?:[A-ZĄĆĘŁŃÓŚŹŻ][\w-]+ ){1,3}[A-ZĄĆĘŁŃÓŚŹŻ][\w-]+ )?"
        r"[Uu]rodził(?:a)? się ([^.]{0,60}\d{4})",
        text,
    )
    district = re.search(r"Okręg wyborczy nr\s*(\d+)", text)
    committee = re.search(
        r"((?:Koalicyjny )?Komitet Wyborczy[^|]{3,120}?)\s+Kadencje", text
    )
    return {
        "birth_date": polish_date(born.group(2)) if born else None,
        "full_name": born.group(1).strip() if born and born.group(1) else None,
        "district": district.group(1) if district else "",
        "committee": committee.group(1).strip() if committee else None,
    }


def senate_members(fetch) -> list[Member]:
    members = []
    for roster_id, name, path in senate_roster(fetch(f"{SENATE}/sklad/senatorowie/")):
        profile = senator_profile(fetch(SENATE + path))
        words = name.split()
        full = (profile["full_name"] or "").split()
        if len(full) > len(words) and fold(full[-1]) == fold(words[-1]):
            words = full
        members.append(
            Member(
                chamber="Senat",
                roster_id=roster_id,
                first=words[0],
                last=words[-1],
                second=" ".join(words[1:-1]) or None,
                birth_date=profile["birth_date"],
                profile=SENATE + path,
                district=profile["district"],
                committee=profile["committee"],
            )
        )
    return members


# --- PKW -------------------------------------------------------------------


def pkw_2023(path: Path) -> dict[tuple[str, str, str], list[dict]]:
    """2023 Sejm and Senate candidacies by (chamber, first name, surname)."""
    wanted = {kind: chamber for chamber, kind in PKW_TYPES.items()}
    rows: dict[tuple[str, str, str], list[dict]] = {}
    with path.open(encoding="utf-8") as f:
        for line in f:
            if '"2023"' not in line and ": 2023" not in line:
                continue
            row = json.loads(line)
            chamber = wanted.get(row.get("election_type") or "")
            if str(row.get("election_year")) != "2023" or chamber is None:
                continue
            key = (
                chamber,
                fold(row.get("first_name") or ""),
                fold(row.get("last_name") or ""),
            )
            rows.setdefault(key, []).append(row)
    return rows


def match_pkw(
    member: Member, pkw: dict[tuple[str, str, str], list[dict]]
) -> dict | None:
    """The member's 2023 candidacy: by name, narrowed by voivodeship where the
    roster says it, and the winning row where one name ran twice.

    A double surname taken since ran under one of its parts in 2023
    (Uznańska-Wiśniewska as Wiśniewska), so the parts are tried next, the
    middle name telling namesakes apart."""
    rows = pkw.get((member.chamber, fold(member.first), fold(member.last)), [])
    if not rows and "-" in member.last:
        for part in member.last.split("-"):
            rows += pkw.get((member.chamber, fold(member.first), fold(part)), [])
        if member.second:
            same = [
                r
                for r in rows
                if fold(r.get("middle_name") or "") == fold(member.second)
            ]
            rows = same or rows
    if member.voivodeship:
        rows = [
            r for r in rows if r.get("teryt_candidacy") == member.voivodeship
        ] or rows
    won = [r for r in rows if r.get("candidacy_success") == "TRUE"]
    rows = won or rows
    return rows[0] if len(rows) == 1 else None


def page_parties(pkw_row: dict | None, committee: str | None) -> list[str]:
    """The declared membership's parties, else a one-party committee's."""
    if pkw_row:
        declared = parties_of_statement(pkw_row.get("party_member"))
        if declared:
            return declared
        committee = pkw_row.get("party") or committee
    of_committee = parties_of_committee(committee)
    return of_committee if len(of_committee) == 1 else []


def election(member: Member) -> dict | None:
    row = member.pkw
    teryt = (row or {}).get("teryt_candidacy") or member.voivodeship
    if not row or not teryt:
        return None
    committee = row.get("party")
    committee_parties = parties_of_committee(committee)
    out = {
        "election_type": member.chamber,
        "election_year": "2023",
        "teryt": teryt[:2],
        "committee": committee,
        "party": committee_parties[0] if len(committee_parties) == 1 else None,
        "party_from_committee": bool(committee_parties),
        "party_member": row.get("party_member"),
        "member_parties": parties_of_statement(row.get("party_member")),
    }
    if row.get("candidacy_success") == "TRUE":
        out["elected"] = True
    return {k: v for k, v in out.items() if v not in (None, "", [])}


# --- Wikipedia -------------------------------------------------------------


def wiki_url(title: str) -> str:
    return "https://pl.wikipedia.org/wiki/" + title.replace(" ", "_")


def list_links(get, title: str) -> list[str]:
    titles: list[str] = []
    params = {
        "action": "query",
        "titles": title,
        "prop": "links",
        "pllimit": "max",
        "plnamespace": 0,
    }
    while True:
        answer = get(PLWIKI_API, params)
        for page in answer["query"]["pages"]:
            titles += [link["title"] for link in page.get("links", [])]
        if "continue" not in answer:
            return titles
        params = {**params, **answer["continue"]}


def wikidata_items(get, titles: list[str]) -> dict[str, str]:
    """plwiki title -> Wikidata id, following redirects."""
    items: dict[str, str] = {}
    for start in range(0, len(titles), 50):
        chunk = titles[start : start + 50]
        answer = get(
            PLWIKI_API,
            {
                "action": "query",
                "titles": "|".join(chunk),
                "prop": "pageprops",
                "ppprop": "wikibase_item",
                "redirects": 1,
            },
        )
        redirected = {r["to"]: r["from"] for r in answer["query"].get("redirects", [])}
        for page in answer["query"]["pages"]:
            item = (page.get("pageprops") or {}).get("wikibase_item")
            if item:
                items[page["title"]] = item
                if page["title"] in redirected:
                    items[redirected[page["title"]]] = item
    return items


def birth_dates(get, items: Iterable[str]) -> dict[str, str]:
    """Wikidata id -> birth date, where Wikidata gives it to the day."""
    ids = sorted(set(items))
    dates: dict[str, str] = {}
    for start in range(0, len(ids), 50):
        answer = get(
            WIKIDATA_API,
            {
                "action": "wbgetentities",
                "ids": "|".join(ids[start : start + 50]),
                "props": "claims",
            },
        )
        for item, entity in answer.get("entities", {}).items():
            for claim in entity.get("claims", {}).get("P569", []):
                value = (claim.get("mainsnak", {}).get("datavalue") or {}).get(
                    "value"
                ) or {}
                if value.get("precision") == 11 and value.get("time"):
                    dates[item] = value["time"][1:11]
                    break
    return dates


def match_wikipedia(members: list[Member], get) -> None:
    """Each member's article.

    One whose Wikidata birth date is the roster's, among the titles of their
    name their chamber's list links and the name itself, with and without the
    middle name and "(polityk)". Failing that, the one article of their name
    the chamber's list links: Wikidata's date is then often a typo away from
    the chamber's (a day, a month, the two swapped), and the chamber's date
    stays the page's, with Wikidata's noted in the report."""
    by_name: dict[tuple[str, tuple[str, str]], list[str]] = {}
    for chamber, title in WIKI_LISTS.items():
        for link in list_links(get, title):
            key = name_key(link)
            if key:
                by_name.setdefault((chamber, key), []).append(link)

    def listed(m: Member) -> list[str]:
        return by_name.get((m.chamber, name_key(m.name) or ("", "")), [])

    def variants(m: Member) -> list[str]:
        names = dict.fromkeys([m.name, f"{m.first} {m.last}"])
        return [v for n in names for v in (n, f"{n} (polityk)")]

    candidates = {
        m.roster_id + m.chamber: list(dict.fromkeys(listed(m) + variants(m)))
        for m in members
    }
    titles = sorted({t for ts in candidates.values() for t in ts})
    items = wikidata_items(get, titles)
    dates = birth_dates(get, items.values())
    for m in members:
        dated = [
            (t, dates.get(items.get(t, "")))
            for t in candidates[m.roster_id + m.chamber]
            if t in items
        ]
        same_day = [t for t, d in dated if d and d == m.birth_date]
        on_list = [t for t in listed(m) if t in items]
        if same_day:
            m.wikipedia, m.wiki_birth_date = wiki_url(same_day[0]), m.birth_date
        elif len({items[t] for t in on_list}) == 1:
            m.wikipedia = wiki_url(on_list[0])
            m.wiki_birth_date = dates.get(items[on_list[0]])
            if m.birth_date is None:
                m.birth_date = m.wiki_birth_date
            elif m.wiki_birth_date:
                m.notes.append(f"Wikidata: ur. {m.wiki_birth_date}")
        elif m.birth_date is None and len({items[t] for t, _ in dated}) == 1:
            # A roster without a date (a profile that does not say it): one
            # article of the name, whose date the page then takes.
            m.wikipedia, m.wiki_birth_date = wiki_url(dated[0][0]), dated[0][1]
            m.birth_date = dated[0][1]
    for m in members:
        if not m.wikipedia:
            search_wikipedia(m, get)


def search_wikipedia(m: Member, get) -> None:
    """The article a search for the member's name and office finds, where it
    is the one of their name born in their year.

    For who the chamber's list does not link (the Senate article links only
    some senators) and whose article Wikidata dates a few days off, or whose
    title carries a disambiguator no variant guesses."""
    word = "senator" if m.chamber == "Senat" else "poseł"
    answer = get(
        PLWIKI_API,
        {"action": "query", "list": "search", "srsearch": f"{m.first} {m.last} {word}"},
    )
    titles = [
        hit["title"]
        for hit in answer["query"]["search"]
        if name_key(hit["title"]) == name_key(m.name)
    ]
    items = wikidata_items(get, titles)
    dates = birth_dates(get, items.values())
    year = (m.birth_date or "")[:4]
    hits = {
        items[t]: (t, dates.get(items[t]))
        for t in titles
        if t in items and year and (dates.get(items[t]) or "")[:4] == year
    }
    if len(hits) != 1:
        return
    title, born = next(iter(hits.values()))
    m.wikipedia, m.wiki_birth_date = wiki_url(title), born
    if born != m.birth_date:
        m.notes.append(f"Wikidata: ur. {born}")


# --- the site --------------------------------------------------------------


def site_people(export: Path) -> dict[tuple[str, str], list[dict]]:
    """The export's live person pages by first given name and surname."""
    people: dict[tuple[str, str], list[dict]] = {}
    for shard in sorted(
        glob.glob(str(export / "all_namespaces" / "kind_nodes" / "output-*"))
    ):
        for doc in parse_leveldb_documents(shard):
            if (
                doc.get("type") != "person"
                or doc.get("deleted")
                or doc.get("merged_into")
            ):
                continue
            key = name_key(doc.get("name") or "")
            if key:
                key_doc = doc.get("_key") or {}
                people.setdefault(key, []).append(
                    {
                        "id": key_doc.get("name"),
                        "name": doc.get("name"),
                        "birthDate": doc.get("birthDate"),
                        "wikipedia": doc.get("wikipedia"),
                        "published": bool(doc.get("published")),
                    }
                )
    return people


def classify(member: Member, people: dict[tuple[str, str], list[dict]]) -> None:
    """Whether the member has a page: one with their name and birth date, or
    with their name and no birth date to tell (the ingest would hold them)."""
    pages = people.get(name_key(member.name) or ("", ""), [])
    same_day = [
        p for p in pages if member.birth_date and p["birthDate"] == member.birth_date
    ]
    by_link = [
        p for p in pages if member.wikipedia and p["wikipedia"] == member.wikipedia
    ]
    undated = [p for p in pages if not p["birthDate"]]
    if same_day or by_link:
        member.pages, member.status = same_day or by_link, "ma stronę"
    elif undated:
        member.pages, member.status = (
            undated,
            "do sprawdzenia: strona bez daty urodzenia",
        )
    elif not member.birth_date:
        member.status = "do sprawdzenia: brak daty urodzenia"
    else:
        member.status = "nowa strona"


def payload(member: Member) -> dict:
    """The person request for a new draft page (no `autoapprove`)."""
    term = TERM[member.chamber]
    where = f" z okręgu nr {member.district}" if member.district else ""
    if member.district and member.district_name:
        where += f" ({member.district_name})"
    kind = "poselski" if member.chamber == "Sejm" else "senatorski"
    out = {
        "name": member.name,
        "birthDate": member.birth_date,
        "wikipedia": member.wikipedia,
        "parties": page_parties(member.pkw, member.committee),
        "content": f"Mandat {kind} {term} kadencji{where}.",
        "sources": [s for s in (member.profile, member.wikipedia) if s],
        "companies": [],
        "elections": [e for e in (election(member),) if e],
    }
    return {k: v for k, v in out.items() if v not in (None, "")}


# --- running ---------------------------------------------------------------


class Web:
    """Polite GETs: one at a time, with a pause, as koryta.pl."""

    def __init__(self, pause: float = 1.0):
        self.session = requests.Session()
        self.session.headers["User-Agent"] = USER_AGENT
        self.pause = pause

    def text(self, url: str) -> str:
        time.sleep(self.pause)
        answer = self.session.get(url, timeout=60)
        answer.raise_for_status()
        return answer.text

    def json(self, url: str, params: dict) -> dict:
        time.sleep(self.pause / 4)
        answer = self.session.get(
            url, params={**params, "format": "json", "formatversion": "2"}, timeout=60
        )
        answer.raise_for_status()
        return answer.json()


def report_rows(members: list[Member]) -> Iterator[dict]:
    for m in members:
        yield {
            "izba": m.chamber,
            "id": m.roster_id,
            "imie_nazwisko": m.name,
            "data_urodzenia": m.birth_date or "",
            "klub": m.club,
            "okreg": f"{m.district} {m.district_name}".strip(),
            "status": m.status,
            "koryta": " | ".join(
                f"https://autopush.koryta.pl/osoba/{p['id']}" for p in m.pages
            ),
            "koryta_opublikowana": " | ".join(
                "tak" if p["published"] else "nie" for p in m.pages
            ),
            "wikipedia": m.wikipedia or "",
            "pkw_2023": " | ".join(
                str(m.pkw.get(k) or "")
                for k in ("party", "party_member", "candidacy_success")
            )
            if m.pkw
            else "",
            "partie": ", ".join(page_parties(m.pkw, m.committee)),
            "profil": m.profile,
            "uwagi": "; ".join(m.notes),
        }


def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument(
        "--sejm-mps",
        type=Path,
        required=True,
        help="the Sejm API's /sejm/term10/MP list",
    )
    parser.add_argument(
        "--export",
        type=Path,
        required=True,
        help="a local Firestore export directory (date=...)",
    )
    parser.add_argument(
        "--person-pkw", type=Path, default=Path("versioned/person_pkw/person_pkw.jsonl")
    )
    parser.add_argument(
        "--report", type=Path, required=True, help="CSV of every member and their page"
    )
    args = parser.parse_args(argv)

    web = Web()
    members = sejm_members(json.loads(args.sejm_mps.read_text(encoding="utf-8")))
    members += senate_members(web.text)
    print(f"{len(members)} sitting members", file=sys.stderr)

    pkw = pkw_2023(args.person_pkw)
    for m in members:
        m.pkw = match_pkw(m, pkw)
        if m.pkw and m.chamber == "Senat":
            m.voivodeship = m.pkw.get("teryt_candidacy")
        if m.pkw and not m.second and m.pkw.get("middle_name"):
            m.second = m.pkw["middle_name"]
    match_wikipedia(members, web.json)
    people = site_people(args.export)
    for m in members:
        classify(m, people)

    with args.report.open("w", newline="", encoding="utf-8") as f:
        rows = list(report_rows(members))
        writer = csv.DictWriter(f, fieldnames=list(rows[0]))
        writer.writeheader()
        writer.writerows(rows)
    sent = 0
    for m in members:
        if m.status == "nowa strona":
            print(json.dumps(payload(m), ensure_ascii=False))
            sent += 1
    counts: dict[str, int] = {}
    for m in members:
        counts[m.status] = counts.get(m.status, 0) + 1
    wiki = sum(1 for m in members if m.wikipedia)
    run = sum(1 for m in members if m.pkw)
    print(
        f"payloads {sent}; {counts}; with Wikipedia {wiki}; with a 2023 PKW run {run}",
        file=sys.stderr,
    )


if __name__ == "__main__":
    main()
