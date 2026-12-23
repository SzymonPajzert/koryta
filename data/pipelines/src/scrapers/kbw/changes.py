"""KbwMandateChanges: whose council seat ended early, and who took it over.

    koryta KbwMandateChanges [--kbw-ocr-max 200]

One row per PeoplePKW candidacy whose seat changed hands during the terms
read (`scrapers.kbw.delegatury.TERMS`), from every delegatura that publishes
its changes: who left and why, dated as precisely as a decision or a table
says it, and who came in from the list. A by-election's winner is not here:
that is a run of its own, PKW's (`scrapers.pkw.term_elections`).

What is missing: six delegatury (Kraków, Poznań, Ciechanów, Częstochowa,
Ostrołęka, Zamość) publish no changes for 2024-2029, Kraków and Poznań none
for 2018-2024 either; the changes of a council the voivodeship's Dziennik
Urzędowy alone prints are not read yet, nor are town heads' own ends, which
the delegatury publish apart from the councils' changes. The few of these that
somebody read by hand are in `scrapers.kbw.researched_ends`.
"""

import pandas as pd

from entities.kbw import MandateChange
from scrapers.bip.units import terc_index
from scrapers.kbw.crawl import crawl
from scrapers.kbw.events import decision_events, merge, row_events
from scrapers.kbw.match import ELECTION_DAYS, Candidacy, Places, Pool, boilerplate
from scrapers.kbw.tables import table_rows
from scrapers.map.teryt import read_terc
from scrapers.pkw.process import PeoplePKW
from scrapers.stores import Context, Pipeline

COLUMNS = [
    "pkw_name",
    "election_year",
    "teryt_candidacy",
    "office",
    "party",
    "role",
    "day",
    "day_kind",
    "reason",
    "sources",
]


def candidacies(pkw: pd.DataFrame) -> list[Candidacy]:
    """PeoplePKW's local candidacies of the elections that began the terms read."""
    years = {str(year) for year in ELECTION_DAYS}
    rows = pkw[
        (pkw["election_year"].astype(str).isin(years))
        & (pkw["election_type"] == "samorządu")
    ]
    out = []
    for row in rows.itertuples(index=False):
        if not isinstance(row.office, str) or not isinstance(row.last_name, str):
            continue
        success = str(row.candidacy_success).upper()
        out.append(
            Candidacy(
                pkw_name=str(row.pkw_name),
                first_name=row.first_name if isinstance(row.first_name, str) else "",
                last_name=row.last_name,
                election_year=int(str(row.election_year)),
                teryt=str(row.teryt_candidacy).split(".")[0].zfill(6),
                office=row.office,
                won=True
                if success == "TRUE"
                else False
                if success == "FALSE"
                else None,
                committee=row.party if isinstance(row.party, str) else None,
            )
        )
    return out


class KbwMandateChanges(Pipeline[MandateChange]):
    filename = "kbw_mandate_changes"
    dtype = {"teryt_candidacy": str}

    pkw: PeoplePKW

    @property
    def output_class(self):
        return MandateChange

    def process(self, ctx: Context) -> pd.DataFrame:
        terc = terc_index(read_terc(ctx))
        places = Places(terc.gmina_names, terc.powiat_names, terc.woj_names)
        pool = Pool(candidacies(self.pkw.read_or_process(ctx)))
        sections = crawl(ctx)
        common = boilerplate(
            (text for section in sections for text in section.documents.values()),
            pool.names,
            pool.given,
        )
        events = []
        for section in sections:
            for page in section.pages:
                for row in table_rows(page.content, page.title):
                    events += row_events(
                        row, page.url, section.woj, section.year, pool, places, common
                    )
            for url, text in section.documents.items():
                events += decision_events(
                    text, url, section.woj, section.year, pool, places, common
                )
        failed = sum(len(section.failed) for section in sections)
        print(
            f"KBW: {sum(len(s.pages) for s in sections)} pages, "
            f"{sum(len(s.documents) for s in sections)} decisions, "
            f"{failed} left for a later run"
        )
        rows = [
            {
                "pkw_name": change.candidacy.pkw_name,
                "election_year": change.candidacy.election_year,
                "teryt_candidacy": change.candidacy.teryt,
                "office": change.candidacy.office,
                "party": change.candidacy.committee,
                "role": change.role,
                "day": change.day.isoformat() if change.day else None,
                "day_kind": change.day_kind,
                "reason": change.reason,
                "sources": list(change.sources),
            }
            for change in merge(events)
        ]
        return pd.DataFrame(rows, columns=COLUMNS)
