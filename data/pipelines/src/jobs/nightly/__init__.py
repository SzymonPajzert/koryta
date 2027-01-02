"""The whole night on the koryta-nightly VM, one step after another.

    koryta_nightly                    # what data/nightly/night.sh runs at 02:30
    koryta_nightly --dry-run          # every step's command; runs nothing
    koryta_nightly --only people      # one step; repeatable
    koryta_nightly --skip krs_odpis   # all but this one; repeatable
    koryta_nightly --max-uploads 300  # more people, once the first nights look right
    koryta_nightly --max-published 50 # fewer changes to published pages a night
    koryta_nightly --paid-max-calls 0 # buy nothing from rejestr.io tonight
    koryta_nightly --priority-group skarb-panstwa:100:new=50
                                      # the Treasury's companies' people
                                      # first, out of 100 of their own
    koryta_nightly --priority-group oswiadczenia-szkice:200
                                      # drafts with no birth date whose
                                      # oświadczenie the BIP crawl downloaded
    koryta_nightly --register-backlog 2000
                                      # the register's backlog too, not only
                                      # the day's new registrations
    koryta_nightly --company-dry-run  # count the companies' changes; send none

The steps, in order (`STEPS`):

    compress    the compressed mirror of rejestr.io and api-krs.ms.gov.pl
    export      wait for tonight's 02:00 Firestore export to finish; the people
                are compared with it, so it has to be tonight's - for a night
                run by hand, this morning's
    krs_free    koryta_scrape_krs_free: the bulletin, then api-krs
    krs_register
                koryta_krs_register_owners --new-registrations: api-krs's odpis
                of every company the bulletin says was registered since the
                register's log began, for who owns it - so that one a gmina or
                a powiat sets up reaches the crawl - and --register-backlog
                reads of the rest (0: predator reads the backlog at 23:00)
    krs_odpis   koryta_krs_odpis for the companies the bulletin named since
                yesterday, then 20 that earlier nights owe an answer, then
                those the paid queue owes rejestr.io for, then the public
                companies with no odpis on file - --odpis-max in all
    krs_paid    koryta_scrape_krs_paid --scope fallback: rejestr.io for what the
                free sources cannot give - the people somebody marked
                interesting, by rejestr.io's own count of their connections,
                and the companies whose odpis did not come - at most
                --paid-max-calls a day, out of the queue krs_free built;
                before the reprocess, so what it buys
                reaches tonight's people, who send those pages first
    rebuild_held
                `koryta <Name> --refresh <Name>`, one at a time, for each
                pipeline the reprocess holds whose code has changed since
                this machine last built it (`REBUILT_ON_CHANGE`); one that
                fails leaves the copy on disk as it was
    reprocess   every pipeline rebuilt, as the CI nightly does, less the ones
                whose sources change with a dump or an election rather than
                overnight (`HELD`), the ones whose copy no step reads
                (`EXCLUDED`) and, six nights of seven, CompaniesLikelyPublic
                (`WEEKLY`); each output backed up to the shared cache
                under USERNAME, which on the VM is `main`
    tests       the pipeline tests over those outputs (src/tests/pipelines);
                the next two run beside them, one at a time, where the memory
                has room for two (`jobs.nightly.room`)
    outputs     the outputs against their baseline (src/tests/e2e)
    invariants  the database invariants over tonight's export
    companies   koryta_people_import as the people step runs it, with
                --companies-only: the companies the people it is about to
                send name that tonight's export has no page for, created
                first, so that every job goes up with its person
    people      koryta_people_import --scope priority --max-uploads 100: new
                hires first, then the pages of the people rejestr.io was paid
                for this week, then the pages with an open note, then the
                people of each --priority-group, out of a budget of its own,
                then at most --max-odpis-only-current (10) people only an
                odpis names in a public post that is not new and
                --max-rejestrio-current (50) with a rejestr.io entry in one,
                then published pages, then the rest; of all those pages at
                most --max-published (10) that are published, whichever tier
                sends them; and with --fill-rejestrio-current, more of the
                people with a rejestr.io entry when that comes to fewer than
                --max-uploads
    company_updates
                koryta_company_import: what tonight's data changes on the
                pages of the companies the export has - sectors, register
                fields, owners and founders, whether the public owns one -
                at most --max-company-uploads (200), those turning public
                first; never a public company made private, and the names
                the site shows kept, but --max-company-renames (0)
    scores      koryta_score_import: every scoring model rebuilt over the
                day's newest export and the pages the people step has just
                created, and its votes reconciled with the site's
    declarations
                koryta_bip_declarations send-facts: the newest facts part
                predator wrote after a crawl chunk, a cut or an upload, with
                tonight's list, to the site, which counts the declarations in
                people from them
    compute_nodes
                koryta_uploader --type computeNodes on autopush.koryta.pl:
                the site recounts every page's stats - what the lists filter
                and sort by, and the line the search box draws under a
                person - over everything the night sent
    tidy        old export shards and day-named outputs off the disk

Every step but `export` and `tidy` is a process of its own - the jobs and the
pipelines exactly as they run by hand - with a time limit, its output in the
night's log, a timestamp on each line. A step that fails does not end the
night; only the steps that depend on it are held:

- `invariants` needs the export, `tests` and `outputs` the reprocess;
- `people` needs all of that: tonight's export, or it would compare the
  payloads with yesterday's site - and it is told which one the export step
  took (`--export`), so that it never refuses the export the night has
  accepted; a reprocess that succeeded; and checks with
  nothing new failing - a test that passed last night and fails tonight, most
  likely after last night's upload, holds the upload until somebody looks. The
  18 invariants failing on 2026-10-03 (budgets drifted past their measured
  values) fail every night and do not hold it. Nor does an invariant that
  grows by a page or two: it passes up to ten past its budget and warns
  (`within_budget` in src/tests/pipelines/conftest.py), and the night reports
  the warnings - `warnings` in its summary and on its run - and sends. An
  invariant that counts fewer than its budget passes too, and the night lists
  it as a budget to lower - `slack` in its summary and one line in its log,
  not on its run: it holds nothing and is not a warning. A lag allowance
  (`allowance=True`) is never listed.
- `scores` needs the export, the reprocess and `tests` and `outputs` with
  nothing new failing. Not `invariants`, which check the site's own documents
  (decision on 2026-12-23): the models read its pages, votes and facts too,
  but a score only orders the queue and is written again the next night. Nor
  the people: their outcome only decides which new pages there are to rate.
- `companies` writes to the site too, so it runs only when the people may go
  up - skipped, not held, when they may not, so that a held night still names
  the people as what it held - and holds nothing back itself: the people go
  up whatever it did, and the uploader still creates on the way a company it
  could not. `company_updates` the same: after the people, which it neither
  waits for nor holds, as nothing it sends is anything they read.

`declarations` holds nothing back, and nothing holds it: the facts are
predator's, the list is the newest there is, and the site counts with its pages
as they are, so a held night still moves the count. No part yet, or no answer
from the site - a 404 included, before the site has the endpoint - is partial
(75), and the next night sends again. A refusal, or the site's own error (500)
again after a wait, fails it: a bug in the count shows on the night.

`compute_nodes` holds nothing back, and nothing holds it: the site recounts
what it holds, so a held night still brings the counts and the search lines up
to the day's edits. It asks autopush and never koryta.pl, which share the
database (decision on 2026-11-18): autopush runs main's code on 4000 MiB,
koryta.pl older code on 1 GiB, whose recount writes `stats` without the search
line and so takes it off every person. The robot signs in as for its uploads:
the site lets the datascience group recount as well as an admin. A refusal,
or no answer within the 300 s the site gives a request, fails the step, and
the counts stay as the last recount left them.

`companies` plans tonight's people as the people step plans them - one argv
for both (`people_argv`), the same outputs on disk, nothing sent in between -
and creates, before they go, the companies they name that the export has no
page for. Until it, the people step found each one missing only when the site
took a person without the job there, and created it then and sent the person
again: 27 companies on 2026-10-13, 16 on 10-14.

`krs_register` holds nothing back, and nothing holds it. A company it finds
the public owns comes into the crawl's queue with the next night's `krs_free`
(`CompaniesPublicByRegister`, the `public_owner` door of `ScrapeRejestrIO`),
which fetches its odpis aktualny; that puts it in `CompaniesKRS`, and the
night after, `krs_odpis` asks for its odpis pełny as a public company with
none on file. The step stops itself `REGISTER_MARGIN`
minutes inside its time limit, so a backlog bigger than a night is left to the
next one rather than cut off mid-read.

`krs_odpis` asks first for the graph's companies the bulletin named since
yesterday - 57-70 a night from 2026-10-06 to 10-09 - then for 20
(`ODPIS_OVERDUE`) it named earlier whose odpis did not come then, the longest
waiting first: the service gave no answer or cut the run short, or the bulletin
came late, as on 2026-10-17 and 11-21 - then for the companies
whose rejestr.io connections the paid queue owes, the public ones first, as
`krs_free` left the queue (`--queue`; `--no-odpis-queue` leaves them out), and
with what is left of `--odpis-max` for the public ones that have no odpis
pełny on file at all, the live ones before those struck off. A company that
came into the graph after its last register entry is not named by the
bulletin until its next one, so `--changed-since` alone does not ask for it;
and `krs_paid` buys a company only once its free odpis was asked for and did
not come, so one in the queue that nothing asks for is neither fetched nor
bought - 960 of the queue's 1,024 on 2026-10-15, 493 of them private. Then
come the companies the site has a page for and the pipeline calls private,
most likely public first (`--odpis-missing site`): nothing else reads them,
and a public owner only their odpis names stays hidden - 529 had no odpis of
any kind on 2026-11-19. The rest of the private ones wait behind
`--odpis-missing all`. The service
slows down after about 1,000 documents a run; `--odpis-max` caps the step,
queue, gap and all.

`krs_paid` holds nothing back, and nothing holds it: the people go up with or
without what it bought. It needs the rejestr.io key - REJESTR_KEY, else the
Secret Manager secret rejestr-io-key (KORYTA_REJESTR_SECRET names another) -
which the step reads itself and gives the paid job alone, and is skipped
without it.

`rebuild_held` holds nothing back either. The reprocess keeps `HELD` at what
is on disk, as their sources change with a dump or an election; but their code
changes too, and until 2026-10 nothing noticed: PeoplePKW sat at an 08-28 build
through eight commits to scrapers/pkw, and test_person_pkw failed every night
for it. File times cannot tell - a restored backup's file is dated 1970, the
tar member's time, and a restore on 10-05 of an 08-28 build would look newer
than September's code anyway. So for each held pipeline the VM can rebuild in
minutes the step asks git for the hashes of the paths it is built from
(`git rev-parse HEAD:<path>`; the VM has a full clone), and rebuilds it on its
own when they differ from the ones recorded in the state dir after its last
build here - or when none are, so the first night after a pipeline joins the
table rebuilds it once. The reprocess still holds it, and reads what the
rebuild wrote. A rebuild that fails or runs out of time puts the copy back that
was on disk before it, records nothing - so the next night tries again - and
leaves the night's state alone: the step is partial, the people go up.

A night run by hand takes this morning's export, as the upload jobs do on
their own (`export_refusal`), rather than wait for tomorrow's. One that needs
a few collections as they are now names a hand export of them
(data/nightly/hand-export.sh, KORYTA_EXPORT_PREFIX): the export step and every
reader of a day's export take the newest one there, and the invariants, which
read every collection, are held. Never the site's scheduled export forced by
hand: it reads every document, 608,019 on 2026-11-19.

The night starts at 02:30 Warsaw, after the export and after midnight UTC, so
the compressor - which archives up to yesterday in UTC - takes the whole
previous day even as the first step (`data/compressor`).

The night writes its summary to gs://koryta-pl-sharedcache/jobs/nightly/runs/,
its log to .../jobs/nightly/logs/, and reports on koryta.pl/admin/procesy as
`nightly`; the jobs it runs report as themselves. Exit codes: 0 every step that
ran succeeded, 75 something was held or stopped short, 1 a step failed.
"""

import argparse
import json
import os
import re
import shutil
import signal
import subprocess
import sys
import threading
import time
import xml.etree.ElementTree as ET
from collections.abc import Callable, Sequence
from dataclasses import asdict, dataclass, field
from datetime import UTC, date, datetime, timedelta

from uuid_extensions import uuid7str  # type: ignore

from entities.priority_groups import parse_group, repeated
from jobs.nightly import room
from stores.config import (
    DOWNLOADED_DIR,
    HAND_EXPORT_PREFIX,
    PROJECT_ROOT,
    SITE_EXPORT_PREFIX,
    VERSIONED_DIR,
    export_prefix,
    reads_hand_export,
)
from stores.job_runs import FinalState, JobRun
from stores.storage import CRAWLED_BUCKET, SHARED_BUCKET, Client, warsaw_tz

JOB = "nightly"
UNIT = "kroków"
RUNS_PREFIX = "jobs/nightly/runs/"
LOGS_PREFIX = "jobs/nightly/logs/"

EXIT_TRY_LATER = 75
EXIT_FAILED = 1

#: Out of `--all-pipelines`, as in CI's full tier (.github/workflows/pipelines.yml):
#: the article branch needs the crawl queue's Postgres and its url store, and
#: ProcessWikiNer the ml group's spaCy, which the VM does not install.
#: KorytaDiffer writes nothing - it prints how one export differs from another
#: - and reads every export ever taken to do it: on the VM's first night it
#: spent 65 minutes on the people alone and the kernel killed the run at 16 GB.
#: DomainToRegion is the article branch's own input, copied from a gitignored
#: files/domain_to_region.json the VM does not hold; only ArticlePersonMentions
#: reads it. PeopleScoreCoverage reads every export since August, one more each
#: day, for a question asked by hand; nothing in the night reads it.
#: BipUrlsClassified and BipDocumentsParsed read the BIP crawl's queue, a
#: Postgres of its own the VM does not run either. The crawl left the night on
#: 2026-10-23 and runs by hand, so there is nothing new here for them to read.
#: On 2026-10-24 they failed the reprocess and held the people and scores.
#: The people scoring models are the scores step's: it rebuilds them all in one
#: tree. Built here, each builds the payloads again for an output nothing reads
#: in between - 30 of the reprocess's 115 minutes on 2026-12-10.
EXCLUDED = (
    "KorytaDiffer",
    "PeopleScoreCoverage",
    "DomainToRegion",
    "ProcessWikiNer",
    "ArticleDoneUrls",
    "ArticleParsed",
    "ArticleDomainSelectors",
    "ArticleAnalyzed",
    "ArticlePersonMentions",
    "ArticleExtractedFacts",
    "ArticleFactsVerified",
    "ArticleKoryciarskiScores",
    "PeopleAffairTags",
    "BipUrlsClassified",
    "BipDocumentsParsed",
    "PeopleScores",
    "PeopleScoresCapture",
    "PeopleScoresCoappointment",
    "PeopleScoresFacts",
    "PeopleScoresLocality",
    "PeopleScoresPageRank",
    "PeopleScoresPublishable",
    "PeopleScoresSuccession",
    "PeopleScoresTurnover",
    # No step reads the reprocess's copy of the rest, tonight or tomorrow: a KRS
    # step builds the ones it reads or finds them as an earlier KRS step left
    # them, the scores step builds its own, and the last three are never stored,
    # so whoever needs one builds it. One that a kept pipeline has for a source
    # is built for it all the same. A step that reads one off the disk as the
    # reprocess left it has to take it out of here.
    "CompaniesPublicByRegister",
    "KRSAlreadyScraped",
    "KRSCensoredPeople",
    "KRSNeedsRefresh",
    "KRSRegisterEntries",
    "KRSRegisterQueue",
    "KRSUpdates",
    "KrsOdpisAttempts",
    "PersonFeedCoverage",
    "RejestrIOCoverage",
    "RejestrIOPersonCounts",
    "CompanyScores",
    "CompaniesPayloads",
    "PeoplePayloads",
    "Statistics",
)

#: Rebuilt once a week, by output: `krs_odpis` takes the order of its last
#: questions from CompaniesLikelyPublic - 0 to 8 companies a night in December
#: 2026 - and building it took 8 to 11 minutes of every reprocess.
WEEKLY = {"CompaniesLikelyPublic": "companies_likely_public"}

#: Held at what is on disk, or restored from the shared cache when nothing is:
#: their sources change with a Wikipedia dump, an election, a GUS release, a
#: hand-made copy of the CRU database or a scrape of KMGP's map taken by hand,
#: not overnight. And rebuilt they would cost the night what it has not got -
#: ProcessWiki parses a 3 GB dump for 40 minutes, CruDump needs a Postgres or
#: a dump file the VM does not hold - or time it gains nothing by: PeopleKMGP
#: spent 6 to 10 minutes of each reprocess from 2026-10-13 to 15 matching the
#: same 1,556 people of the 2026-05-17 scrape again, for an output nothing the
#: night builds or checks reads. CompaniesKMGP is that scrape's companies, held
#: rather than left out because the output checks read it: held, it is always
#: there to find. Both are rebuilt by hand, after a new scrape or a change to
#: their code. (Teryt is not here: it is never stored, so there is nothing to
#: hold.) The ones in `REBUILT_ON_CHANGE` are rebuilt before the reprocess when
#: their code changes, and held in it all the same.
HELD = (
    "ProcessWiki",
    "PeoplePKW",
    "Regions",
    "PostalCodes",
    "NamesCountByRegion",
    "FirstNameFreq",
    "CruDump",
    "CruUmowy",
    "PeopleKMGP",
    "CompaniesKMGP",
)


@dataclass(frozen=True)
class Rebuildable:
    """A held pipeline the night rebuilds when its code changes."""

    #: Its output, versioned/<filename>/<filename>.jsonl.
    filename: str
    #: The paths in the repository its rows are computed from: its own module
    #: and what decides what goes in them, not the framework that writes them.
    sources: tuple[str, ...]


#: The held pipelines the VM can rebuild in minutes, cheapest first, so that a
#: slow one does not leave the rest to another night. Not ProcessWiki - 40
#: minutes and a 2.9 GB dump, rebuilt by hand - nor PeopleKMGP, rebuilt by hand
#: too, after the scrape by hand that changes it; and never CruDump, which needs
#: the CRU Postgres. The times are rebuilds on predator on 2026-10-10, from
#: downloads on disk; every one the shared cache keeps a copy of came out the
#: same as that copy, row for row.
REBUILT_ON_CHANGE: dict[str, Rebuildable] = {
    # 1 s: the 4,348 units of the TERC file Teryt downloads anyway.
    "Regions": Rebuildable("regions", ("data/pipelines/src/scrapers/map/teryt.py",)),
    # 1 s: a 6.8 MB table of postal codes from GitHub.
    "PostalCodes": Rebuildable(
        "postal_codes", ("data/pipelines/src/scrapers/map/postal_codes.py",)
    ),
    # 3 s and 1 s: PESEL's counts of surnames (34 MB) and first names (1.5 MB)
    # from dane.gov.pl, a DuckDB query over each.
    "NamesCountByRegion": Rebuildable(
        "names_count_by_region", ("data/pipelines/src/analysis/utils/names.py",)
    ),
    "FirstNameFreq": Rebuildable(
        "first_name_freq", ("data/pipelines/src/analysis/utils/names.py",)
    ),
    # 71 s and 1.2 GB: the 807,179 contracts of CruDump's artifact (226 MB,
    # from the shared cache; the VM never makes a new one) into 1.7 GB. Kept
    # on this disk only (backup_to_shared_cache is off), so is its rebuild;
    # no pipeline reads it, but the outputs check does (test_cru_live).
    "CruUmowy": Rebuildable(
        "cru_umowy",
        ("data/pipelines/src/scrapers/cru", "data/pipelines/src/entities/cru.py"),
    ),
    # 173 s and 6.2 GB, once PKW's 121 files (773 MB) are downloaded. TERYT
    # resolves its codes, parse_name splits its names, the PKW entity is its
    # row, and stores/file.py reads the files: a workbook read wrong there
    # loses candidates.
    "PeoplePKW": Rebuildable(
        "person_pkw",
        (
            "data/pipelines/src/scrapers/pkw",
            "data/pipelines/src/scrapers/map/teryt.py",
            "data/pipelines/src/util/polish.py",
            "data/pipelines/src/entities/person.py",
            "data/pipelines/src/stores/file.py",
        ),
    ),
}

#: In the state dir: for each pipeline in `REBUILT_ON_CHANGE`, the hashes of
#: its sources when the night last built it, and the commit it built.
BUILT_FROM = "held-built-from.json"
#: night.sh's state dir, when systemd has not named it (STATE_DIRECTORY).
VM_STATE = "/var/lib/koryta-nightly"
#: The copy a rebuild has moved aside, put back should it fail.
ASIDE = ".held"

#: Read again by the scores step, whatever the reprocess built from them: the
#: site's people, their votes and facts, and the company scores made of those.
#: They are named by the day, so an export taken by hand later that day - to
#: rate the pages a run by hand created - is read only if they are rebuilt; on
#: a night with one export they read the same again, in about a minute.
SCORES_REFRESH = ("KorytaPeople", "KorytaVotes", "KorytaFacts", "CompanyScores")

#: `--odpis-missing`: which companies with no odpis pełny on file the odpis
#: step asks about after the bulletin's - the graph's public ones, then the
#: site's private ones (site, the default), then all the graph's, or none.
ODPIS_MISSING_NONE = "none"
ODPIS_MISSING = ("public", "site", "all", ODPIS_MISSING_NONE)

#: How many of the companies earlier nights owe an answer the odpis step asks
#: about a night, after the bulletin's (`overdue` in jobs.krs_odpis.plan).
ODPIS_OVERDUE = 20

#: Minutes the register step leaves itself inside its time limit: it stops
#: asking, writes what it read and reports, rather than be stopped mid-read -
#: a read that keeps failing takes up to three 30 s tries in each register.
REGISTER_MARGIN = 5

#: The secret the paid step reads its rejestr.io key from, unless
#: KORYTA_REJESTR_SECRET names another; an empty one switches the step off.
REJESTR_SECRET = "rejestr-io-key"

#: Where the recount step asks: main's code, with the memory it needs, never
#: koryta.pl (see the module doc).
RECOUNT_ENDPOINT = "https://autopush.koryta.pl"

COMPRESSED_HOSTS = ("rejestr.io", "api-krs.ms.gov.pl")
COMPRESSED_BUCKET = "koryta-pl-compressed"

#: An export folder: `date=` and a UTC timestamp. The site's page captures
#: share its prefix under a bare day (`date=2026-10-03/`), which is not one.
EXPORT_FOLDER = re.compile(r"date=(\d{4}-\d{2}-\d{2}T[^/]+)/$")
#: Day-named pipeline outputs (`scrapers.koryta.download`): one per day, so
#: the disk keeps every day's unless something takes the old ones away.
DAY_NAMED = re.compile(
    r"^(person_koryta|person_votes|person_facts|company_koryta|koryta_nodes"
    r"|koryta_edges)_(\d{4}-\d{2}-\d{2})$"
)
#: An export shard in the download cache - the site's or a hand export's -
#: the blob name with "/" as ".".
CACHED_EXPORT = re.compile(
    rf"^(?:{re.escape(SITE_EXPORT_PREFIX)}|{re.escape(HAND_EXPORT_PREFIX)})"
    r"\.date=(\d{4}-\d{2}-\d{2})T"
)
#: The hour, Warsaw time, of the site's daily export (`scheduledFirestoreExport`
#: in frontend/functions/src/index.ts). Each one from 2026-09-29 to 10-10 is
#: stamped within the minute after it, and was done two to four minutes after
#: its stamp: 10-09's, the slowest, 4 min 10 s after the hour.
EXPORT_HOUR = 2

#: Said once when the export step starts waiting. The site's scheduled export
#: forced by hand reads every document: 608,019 on 2026-11-19.
NO_FORCED_EXPORT = (
    "an older export counts with --export-max-age <hours>; never force "
    "scheduledFirestoreExport for a newer one - data/nightly/README.md says "
    "what a run by hand reads instead"
)

# Step states, as the summary and the log say them.
SUCCEEDED = "succeeded"
PARTIAL = "partial"
FAILED = "failed"
SKIPPED = "skipped"
HELD_BACK = "held"


def warsaw_now() -> datetime:
    return datetime.now(warsaw_tz)


def utc_now() -> datetime:
    return datetime.now(UTC)


@dataclass
class StepResult:
    name: str
    state: str
    reason: str = ""
    started: str = ""
    finished: str = ""
    minutes: float = 0.0
    #: The most memory one process of the step held (`peak_gb`).
    peak_gb: float | None = None
    exit_code: int | None = None


@dataclass
class OverBudget:
    """A test that counted more than its budget and passed, inside the buffer
    `within_budget` gives every budget (src/tests/pipelines/conftest.py)."""

    test: str
    count: int
    #: The count the test's budget names, and the one past which it fails.
    known: int
    limit: int

    def said(self) -> str:
        """One line for the run on /admin/procesy, the test named by its
        module - test_invariants::test_x - which is all of the path that tells
        two apart, and a phone has room for."""
        module, _, name = self.test.partition("::")
        return (
            f"{module.rsplit('.', 1)[-1]}::{name}: {self.count} przy znanych "
            f"{self.known}, nie przejdzie powyżej {self.limit}"
        )


@dataclass
class Slack:
    """A test that counted fewer than its budget: the budget can come down to
    the count, and until it does it lets that many new cases in unnoticed."""

    test: str
    count: int
    known: int

    def said(self) -> str:
        """For the night's log, the test named by its module as
        `OverBudget.said` names it."""
        module, _, name = self.test.partition("::")
        return f"{module.rsplit('.', 1)[-1]}::{name} {self.count} of {self.known}"


@dataclass
class NightSummary:
    """What one night did, kept in the shared cache."""

    run: str
    started: str
    finished: str = ""
    host: str = ""
    version: str = ""
    #: The export the night compared against, and whether it was tonight's.
    export: str = ""
    export_fresh: bool = False
    steps: list[StepResult] = field(default_factory=list)
    #: Failing test ids, by check - the next night's baseline.
    failures: dict[str, list[str]] = field(default_factory=dict)
    #: Tests failing tonight that passed on the last night that ran them.
    new_failures: list[str] = field(default_factory=list)
    #: Tests past their budget and inside its buffer, by check: they pass,
    #: and hold nothing, until the buffer runs out.
    warnings: dict[str, list[OverBudget]] = field(default_factory=dict)
    #: Tests under their budget, by check: budgets to lower to the count. They
    #: hold nothing and are not warnings.
    slack: dict[str, list[Slack]] = field(default_factory=dict)
    #: Held pipelines rebuilt before the reprocess, and why each was due.
    rebuilt: dict[str, str] = field(default_factory=dict)
    #: Held pipelines due a rebuild that did not get one, and why; the next
    #: night tries again.
    not_rebuilt: dict[str, str] = field(default_factory=dict)
    log: str = ""
    exit_code: int | None = None


@dataclass(frozen=True)
class Step:
    name: str
    #: What /admin/procesy shows as the phase, in the page's language.
    phase: str
    #: Minutes the step may take, at most.
    minutes: float
    #: Runs whatever the time, past --stop-by too: it is short, and leaving it
    #: out would cost the next night (`compress`, `tidy`).
    always: bool = False


STEPS = (
    Step("compress", "lustro", 20, always=True),
    Step("export", "kopia bazy", 90),
    Step("krs_free", "KRS", 75),
    # A night's new registrations are 2-3 minutes; the first night after the
    # register's log began, 2,286 of them, about twenty.
    Step("krs_register", "rejestr KRS", 30),
    Step("krs_odpis", "odpisy", 45),
    Step("krs_paid", "rejestr.io", 30),
    # Nothing to do on most nights, a few git calls. The first night after it
    # landed rebuilds all six, PeoplePKW perhaps after downloading PKW's files.
    Step("rebuild_held", "stałe potoki", 30),
    # 68 to 100 minutes on most nights. Re-parsing every stored odpis, after
    # any change to the code `parser_version` reads, adds about 70 (decision on
    # 2026-11-23).
    Step("reprocess", "potoki", 210),
    Step("tests", "testy", 45),
    Step("outputs", "wyniki", 20),
    Step("invariants", "niezmienniki", 30),
    # The people's plan, a minute and a half on 2026-10-14, and a request per
    # company: 16 that night.
    Step("companies", "firmy", 20),
    Step("people", "osoby", 60),
    # Two minutes to build and compare on predator over the 2026-11-11 export,
    # and the hand uploads' pace: 290 companies in 3 minutes on 2026-10-29.
    Step("company_updates", "zmiany firm", 30),
    Step("scores", "oceny", 30),
    # The list, PESEL's tables and one request, which the site answers once it
    # has counted: two tries at most, which end inside this limit
    # (`jobs.bip_declarations.FACTS_BACKOFF_S`).
    Step("declarations", "oświadczenia", 15),
    # One request, which the site cuts off at 300 s.
    Step("compute_nodes", "statystyki", 10),
    Step("tidy", "porządki", 5, always=True),
)
STEP_NAMES = tuple(step.name for step in STEPS)
#: The checks whose failures the night compares, each with the last run that
#: ran it.
CHECKS = ("tests", "outputs", "invariants")
#: The ones the scores wait for: the checks of the pipelines' outputs, with the
#: two of `tests` that hold the site's pages against them (test_people_pages).
SCORE_CHECKS = ("tests", "outputs")


def bin_path(name: str) -> str:
    """An entry point of this environment, the one this process runs from."""
    return os.path.join(os.path.dirname(sys.executable), name)


def read_secret(name: str) -> tuple[str | None, str]:
    """A Secret Manager secret's latest version, read with the machine's own
    gcloud and account; or None, and why - gcloud's first line, which never
    holds the value."""
    argv = ["gcloud", "secrets", "versions", "access", "latest"]
    try:
        done = subprocess.run(
            [*argv, f"--secret={name}", "--quiet"],
            capture_output=True,
            text=True,
            timeout=60,
            check=False,
        )
    except (OSError, subprocess.TimeoutExpired) as e:
        return None, f"{name}: {type(e).__name__}"
    value = done.stdout.strip()
    if done.returncode == 0 and value:
        return value, ""
    said = (done.stderr or "").strip().splitlines()
    return None, f"{name}: " + (said[0][:200] if said else f"gcloud {done.returncode}")


def rejestr_key() -> tuple[str | None, str]:
    """The key the paid step buys with - REJESTR_KEY, else the secret - or
    None, and why.

    Read here, by the step, not by night.sh with the other secrets. night.sh
    runs from a copy of the version checked out before the night fetched its
    code, so a key it had just learned to read would come a night late. And
    this way no other step is given it.
    """
    key = os.environ.get("REJESTR_KEY")
    if key:
        return key, ""
    secret = os.environ.get("KORYTA_REJESTR_SECRET", REJESTR_SECRET)
    if not secret:
        return None, "KORYTA_REJESTR_SECRET is empty"
    return read_secret(secret)


def built_this_week(filename: str, today: date) -> bool:
    """Whether the output on disk was written on `today` or one of the six days
    before. With none on disk, or one dated ahead of the clock, it is due."""
    try:
        written = os.path.getmtime(held_output(filename))
    except OSError:
        return False
    built = datetime.fromtimestamp(written, warsaw_tz).date()
    return timedelta(0) <= today - built < timedelta(days=7)


def reprocess_argv() -> list[str]:
    argv = [bin_path("koryta"), "--all-pipelines"]
    today = warsaw_now().date()
    not_due = [name for name, file in WEEKLY.items() if built_this_week(file, today)]
    for name in [*EXCLUDED, *not_due]:
        argv += ["--exclude", name]
    argv += ["--refresh", "all"]
    for name in HELD:
        argv += ["--refresh", f":{name}"]
    # --keep-going builds every pipeline it can and names the broken ones at
    # the end - the step still fails, so nothing is sent - rather than stop at
    # the first: the first night found them one 1.5-hour run at a time.
    # --assume-yes answers ProcessWiki's "runs long?" should it be missing
    # everywhere; --all is Extract's, which refuses to run without a scope.
    return [*argv, "--keep-going", "--assume-yes", "--all"]


def rebuild_argv(name: str) -> list[str]:
    """One held pipeline rebuilt on its own, the rest held as the reprocess
    holds them, so that none is rebuilt along with it."""
    argv = [bin_path("koryta"), name, "--refresh", name]
    for other in HELD:
        if other != name:
            argv += ["--refresh", f":{other}"]
    return argv


def state_dir(access: int = os.W_OK) -> str:
    """Where the night keeps what it needs from one night to the next: on the
    VM /var/lib/koryta-nightly, which systemd names in STATE_DIRECTORY for the
    service and for a hand run given --property=StateDirectory, and which
    night.sh falls back to; elsewhere, or without `access` to the VM's, a
    directory beside the logs."""
    named = os.environ.get("STATE_DIRECTORY", "").split(":")[0]
    if named:
        return named
    if os.access(VM_STATE, access):
        return VM_STATE
    return os.path.join(PROJECT_ROOT, "nightly-state")


def held_output(filename: str) -> str:
    return os.path.join(VERSIONED_DIR, filename, f"{filename}.jsonl")


def source_trees(
    paths: Sequence[str], root: str = PROJECT_ROOT
) -> tuple[dict[str, str] | None, str]:
    """The hash git gives each path in the checked-out commit - a tree's for a
    directory, a blob's for a file - or None, and why not: no git, no clone, a
    path the commit does not have. The paths are the repository's, from its
    top, whichever of its directories `root` is.

    The commit's, not the working tree's: on the VM they are one, night.sh
    checks out KORYTA_REF with --force.
    """
    try:
        done = subprocess.run(
            ["git", "-C", root, "rev-parse", *(f"HEAD:{path}" for path in paths)],
            capture_output=True,
            text=True,
            timeout=60,
            check=False,
        )
    except (OSError, subprocess.TimeoutExpired) as e:
        return None, type(e).__name__
    hashes = done.stdout.split()
    if done.returncode != 0 or len(hashes) != len(paths):
        said = (done.stderr or "").strip().splitlines()
        return None, said[0][:200] if said else f"git {done.returncode}"
    return dict(zip(paths, hashes)), ""


def read_built_from(path: str) -> dict[str, dict]:
    """What each held pipeline was last built from, by name; empty when there
    is no record, or none that reads - every pipeline is then due once."""
    try:
        with open(path, encoding="utf-8") as f:
            record = json.load(f)
    except (OSError, ValueError):
        return {}
    if not isinstance(record, dict):
        return {}
    # Nor is an entry somebody's edit has made into something else - the
    # README has them take one out to force a rebuild. That pipeline is due
    # once, rather than the step failing on it and leaving the rest unchecked.
    return {
        name: built
        for name, built in record.items()
        if isinstance(built, dict) and isinstance(built.get("sources"), dict)
    }


def write_built_from(path: str, record: dict[str, dict]) -> None:
    """Written aside and renamed, so a night stopped mid-write leaves the
    last record whole."""
    os.makedirs(os.path.dirname(path), exist_ok=True)
    partial = f"{path}.part"
    with open(partial, "w", encoding="utf-8") as f:
        json.dump(record, f, ensure_ascii=False, indent=1, sort_keys=True)
    os.replace(partial, path)


def why_rebuild(built: dict | None, trees: dict[str, str]) -> str:
    """Why a held pipeline is due a rebuild, from what its last build here was
    made from and what its sources are now; "" when it is not."""
    if not built:
        return "pierwsza przebudowa tutaj"
    before = built.get("sources") or {}
    changed = [path for path, tree in trees.items() if before.get(path) != tree]
    return "zmiana w " + ", ".join(changed) if changed else ""


def put_back_aside(output: str) -> bool:
    """Put back the copy a rebuild moved aside, if one was left; whether one
    was. Only a night killed mid-rebuild leaves one: whatever stands in its
    place is that rebuild's, half-written perhaps."""
    aside = output + ASIDE
    if not os.path.exists(aside):
        return False
    os.replace(aside, output)
    return True


def undo_rebuild(output: str, held: bool) -> None:
    """Leave the output as it was before a rebuild that did not come through:
    the copy it moved aside put back, or, when there was none, whatever it
    left taken away. A pipeline writes its output in place, so a run stopped
    or failed mid-write leaves part of it; and the reprocess, which holds the
    pipeline, reads any file standing there as up to date - it restores the
    pipeline from the shared cache, or builds it, only when there is none."""
    if held:
        os.replace(output + ASIDE, output)
    elif os.path.exists(output):
        os.remove(output)


def pytest_argv(*args: str, report: str) -> list[str]:
    return [
        sys.executable,
        "-m",
        "pytest",
        *args,
        "-q",
        "-p",
        "no:cacheprovider",
        f"--junitxml={report}",
    ]


def failed_tests(report: str) -> list[str] | None:
    """The ids of the tests a junit report says failed or errored; None when
    there is no report to read - the run never got as far as writing one."""
    try:
        root = ET.parse(report).getroot()
    except (OSError, ET.ParseError):
        return None
    failed = []
    for case in root.iter("testcase"):
        if case.find("failure") is not None or case.find("error") is not None:
            failed.append(f"{case.get('classname')}::{case.get('name')}")
    return sorted(failed)


def case_properties(report: str) -> list[tuple[str, dict[str, str]]]:
    """Each test in a junit report with the properties recorded on it; none
    without a report."""
    try:
        root = ET.parse(report).getroot()
    except (OSError, ET.ParseError):
        return []
    return [
        (
            f"{case.get('classname')}::{case.get('name')}",
            {
                prop.get("name", ""): prop.get("value", "")
                for prop in case.iter("property")
            },
        )
        for case in root.iter("testcase")
    ]


def budget_warnings(report: str) -> list[OverBudget]:
    """The tests a junit report says passed past their budget, from the
    properties `within_budget` records on each; none without a report."""
    warned = [
        OverBudget(
            test=test,
            count=int(said["budget_count"]),
            known=int(said["budget_known"]),
            limit=int(said["budget_limit"]),
        )
        for test, said in case_properties(report)
        if {"budget_count", "budget_known", "budget_limit"} <= said.keys()
    ]
    return sorted(warned, key=lambda over: over.test)


def budget_slack(report: str) -> list[Slack]:
    """The tests a junit report says counted fewer than their budget, from the
    properties `within_budget` records on each; none without a report."""
    slack = [
        Slack(
            test=test,
            count=int(said["budget_slack_count"]),
            known=int(said["budget_slack_known"]),
        )
        for test, said in case_properties(report)
        if {"budget_slack_count", "budget_slack_known"} <= said.keys()
    ]
    return sorted(slack, key=lambda under: under.test)


def stream(
    argv: Sequence[str],
    env: dict[str, str],
    timeout: float,
    log: Callable[[str], None],
    on_start: Callable[[subprocess.Popen], None] = lambda proc: None,
) -> tuple[int | None, bool]:
    """Run a command with its output going to `log` line by line; its exit
    code, and whether it ran out of time (then it was stopped: SIGTERM to its
    process group, a minute's grace, SIGKILL)."""
    proc = subprocess.Popen(
        list(argv),
        cwd=PROJECT_ROOT,
        env=env,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
        errors="replace",
        start_new_session=True,
    )
    on_start(proc)

    def pump():
        assert proc.stdout is not None
        for line in proc.stdout:
            log(line.rstrip("\n"))

    reader = threading.Thread(target=pump, daemon=True)
    reader.start()
    timed_out = False
    try:
        proc.wait(timeout=timeout)
    except subprocess.TimeoutExpired:
        timed_out = True
        log(f"Out of time after {timeout / 60:.0f} min; stopping it")
        stop(proc)
    reader.join(timeout=10)
    return proc.returncode, timed_out


def peak_gb(pid: int) -> float | None:
    """The most memory the process has held so far, in GB: the mark the kernel
    keeps of it, so nothing between two looks is missed. None once it is over,
    when the mark goes with it."""
    try:
        with open(f"/proc/{pid}/status", encoding="utf-8", errors="replace") as f:
            for line in f:
                if line.startswith("VmHWM:"):
                    return int(line.split()[1]) / (1 << 20)
    except OSError:
        pass
    return None


def stop(proc: subprocess.Popen, grace: float = 60) -> None:
    """SIGTERM to the process and its children, then SIGKILL after `grace`."""
    for sig in (signal.SIGTERM, signal.SIGKILL):
        try:
            os.killpg(proc.pid, sig)
        except ProcessLookupError:
            return
        try:
            proc.wait(timeout=grace)
            return
        except subprocess.TimeoutExpired:
            continue


def minutes_until(stop_by: str, now: datetime) -> float:
    """Minutes from `now` to the next `stop_by` (HH:MM, `now`'s zone) - or
    since it, negative, when it passed less than twelve hours ago."""
    hour, minute = (int(part) for part in stop_by.split(":"))
    stop_at = now.replace(hour=hour, minute=minute, second=0, microsecond=0)
    if stop_at < now - timedelta(hours=12):
        stop_at += timedelta(days=1)
    return (stop_at - now).total_seconds() / 60


def newest_export(client: Client, lookback: int = 5) -> str | None:
    """The newest export that has finished writing: its timestamp, or None.

    Lists the folders under the export prefix - the site's, or the hand
    exports' for a run that names them (`export_prefix`) - one level deep, and
    asks each of the newest few for the marker Firestore writes last
    (`snapshot.is_complete` asks the same thing through a pipeline context).
    """
    root = f"{export_prefix()}/"
    bucket = client.storage_client.bucket(CRAWLED_BUCKET)
    listing = bucket.list_blobs(prefix=root, delimiter="/")
    for _ in listing:  # The prefixes are filled in as the pages are read.
        pass
    stamps = sorted(
        match.group(1)
        for prefix in listing.prefixes
        if (match := EXPORT_FOLDER.search(prefix.removeprefix(root)))
    )
    for stamp in reversed(stamps[-lookback:]):
        if bucket.blob(export_marker(stamp)).exists():
            return stamp
    return None


def export_marker(stamp: str) -> str:
    """The blob Firestore writes last into the export taken at `stamp`."""
    return f"{export_prefix()}/date={stamp}/date={stamp}.overall_export_metadata"


def export_finished(client: Client, stamp: str) -> datetime | None:
    """When the export taken at `stamp` finished writing - when its marker
    was written, two to four minutes after the stamp - or None without one."""
    blob = client.storage_client.bucket(CRAWLED_BUCKET).get_blob(export_marker(stamp))
    return blob.updated if blob is not None else None


def export_time(stamp: str) -> datetime:
    return datetime.fromisoformat(stamp.replace("Z", "+00:00"))


def todays_export(at: datetime) -> datetime:
    """When the site's export of `at`'s day in Warsaw is taken, in UTC:
    `EXPORT_HOUR` - still to come between midnight and then."""
    day = at.astimezone(warsaw_tz)
    since = day.replace(hour=EXPORT_HOUR, minute=0, second=0, microsecond=0)
    return since.astimezone(UTC)


@dataclass(frozen=True)
class Export:
    """The site's newest finished export: when it was taken, and when done."""

    #: As its folder is stamped, in UTC: "2026-10-10T02:00:59.242Z".
    stamp: str
    #: When Firestore wrote the marker it writes last; None if unreadable.
    finished: datetime | None


def latest_export(client: Client) -> Export | None:
    """The newest export that has finished writing, as the night finds it
    (`newest_export`), or None."""
    stamp = newest_export(client)
    if stamp is None:
        return None
    return Export(stamp, export_finished(client, stamp))


def export_refusal(
    export: Export | None, day: str, at: datetime, accepted: str | None = None
) -> str:
    """Why a people run (`jobs.people_import`) at `at` may not compare the
    payloads with `export`, in the page's language - as the night says it -
    or "" when it may. Kept here, beside the night's own lookup, so that
    the requests worker can wait on the same rule without importing the
    pipelines (`jobs.requests`).

    The export has to be taken today, at `EXPORT_HOUR` or later: compared
    with an older one, `--only-changed` sends again what the last night's run
    put up - no-ops, but counted as changes - and `--scope not-on-koryta`
    creates again the pages it created. That is a hand run between midnight
    and two, or any run on a day the export failed. The night checks the
    same at its level (`Night.step_export`); a run asked for on a page in the
    afternoon reads the morning's export.

    And `day`, the day the snapshot's frames are named after - --koryta-date,
    else today - has to be the export's: `KorytaExport` reads the newest
    export of its day, and the day before when its own has none.

    `accepted` (`--export`) is the stamp of an export the night's export step
    has already taken as tonight's - one of the six hours before the night
    (`--export-max-age`), or today's - and stands in for both: the newest has
    to be that one or a newer, and of `day` or a day before, whose export the
    frames named `day` read when it has none of its own. Without it, a night forced
    at one after an export taken by hand at eleven - or one whose 02:00
    export failed after such a hand export - would run its invariants
    against that export and then have its people step refuse the same one.
    """
    if export is None:
        return "brak dzisiejszej kopii bazy (żadnej)"
    if accepted:
        if export_time(export.stamp) < export_time(accepted):
            return f"brak kopii bazy z {accepted} (najnowsza z {export.stamp})"
        if export.stamp[:10] > day:
            return f"porównanie z kopią bazy z {day}, a najnowsza jest z {export.stamp}"
        return ""
    if export_time(export.stamp) < todays_export(at):
        return f"brak dzisiejszej kopii bazy (najnowsza z {export.stamp})"
    if day != export.stamp[:10]:
        return f"porównanie z kopią bazy z {day}, a najnowsza jest z {export.stamp}"
    return ""


def last_failures(client: Client, before: str) -> dict[str, list[str]] | None:
    """Each check's failures as recorded by the newest run that ran it, before
    the run `before`; None when no run has recorded any.

    Check by check, since a run may record some checks and not others: a
    night whose reprocess fails holds the tests and the outputs and records
    the invariants alone. Taken whole, such a night's failures left the next
    run no tests to compare with - on 2026-10-24 a hand run after one sent
    500 people past a test that had begun to fail."""
    bucket = client.storage_client.bucket(SHARED_BUCKET)
    names = sorted(
        blob.name
        for blob in bucket.list_blobs(
            prefix=RUNS_PREFIX, fields="items(name),nextPageToken"
        )
        if not blob.name.endswith(f"/{before}.json")
    )
    last: dict[str, list[str]] = {}
    for name in reversed(names):
        summary = json.loads(bucket.blob(name).download_as_bytes())
        failures = summary.get("failures") or {}
        for check in CHECKS:
            if check in failures and check not in last:
                last[check] = failures[check]
        if len(last) == len(CHECKS):
            break
    return last or None


def new_failures(
    tonight: dict[str, list[str]], last: dict[str, list[str]] | None
) -> list[str]:
    """Tests failing tonight that did not fail on the last night that ran
    their check (`last_failures`). None before, or a check no night has
    recorded: every failure is that check's first baseline."""
    if last is None:
        return []
    found = []
    for check, failed in tonight.items():
        if check not in last:
            continue
        found += sorted(set(failed) - set(last[check]))
    return found


def tidy(keep_days: int, today: str) -> tuple[int, int]:
    """Take old export shards out of the download cache and old day-named
    outputs out of versioned/; how many of each went."""
    cutoff = (
        (datetime.fromisoformat(today) - timedelta(days=keep_days)).date().isoformat()
    )
    shards = outputs = 0
    for name in os.listdir(DOWNLOADED_DIR):
        match = CACHED_EXPORT.match(name)
        if match and match.group(1) < cutoff:
            os.remove(os.path.join(DOWNLOADED_DIR, name))
            shards += 1
    for name in os.listdir(VERSIONED_DIR):
        match = DAY_NAMED.match(name)
        if match and match.group(2) < cutoff:
            shutil.rmtree(os.path.join(VERSIONED_DIR, name))
            outputs += 1
    return shards, outputs


class Night:
    """One night: the steps, what each did, and where it all goes."""

    def __init__(self, args: argparse.Namespace):
        self.args = args
        self.started_at = utc_now()
        self.summary = NightSummary(
            run=uuid7str(),
            started=warsaw_now().isoformat(timespec="seconds"),
            host=os.uname().nodename,
            version=os.environ.get("KORYTA_VERSION", ""),
        )
        self.status = JobRun(JOB, run_id=self.summary.run, unit=UNIT)
        self.results: dict[str, StepResult] = {}
        self.selected_names: set[str] = set()
        self.signalled = False
        #: The processes running now, by the step they are of: two while a
        #: check runs beside the tests.
        self.children: dict[str, subprocess.Popen] = {}
        #: Set once the memory ran short with two checks running.
        self.short_of_memory = threading.Event()
        #: The most memory one process of each step has held, by step.
        self.peaks: dict[str, float] = {}
        self._client: Client | None = None
        logs = os.environ.get("KORYTA_NIGHTLY_LOGS") or os.path.join(
            PROJECT_ROOT, "nightly-logs"
        )
        day = self.summary.started[:10]
        # A dry run keeps no log: whoever asks for one may not write here.
        self.log_path = os.devnull
        if not args.dry_run:
            os.makedirs(logs, exist_ok=True)
            self.log_path = os.path.join(logs, f"{day}-{self.summary.run}.log")
        self.reports = os.path.join(logs, f"{day}-{self.summary.run}")
        self._log = open(self.log_path, "a", encoding="utf-8")

    # -- the log ----------------------------------------------------------

    #: A line at a time, as two checks write at once. Reentrant: SIGTERM's
    #: handler logs too, perhaps in the middle of a line.
    _logging = threading.RLock()

    def log(self, line: str, step: str = "nightly") -> None:
        stamped = f"{warsaw_now():%H:%M:%S} [{step}] {line}"
        with self._logging:
            print(stamped, flush=True)
            self._log.write(stamped + "\n")
            self._log.flush()

    def client(self) -> Client:
        if self._client is None:
            self._client = Client()
        return self._client

    # -- the steps --------------------------------------------------------

    def selected(self) -> list[Step]:
        only, skip = set(self.args.only or ()), set(self.args.skip or ())
        return [
            step
            for step in STEPS
            if (not only or step.name in only) and step.name not in skip
        ]

    def run(self) -> int:
        steps = self.selected()
        self.selected_names = {step.name for step in steps}
        if self.args.dry_run:
            return self.dry_run(steps)
        self.status.start(phase=steps[0].phase if steps else None)
        previous = signal.signal(signal.SIGTERM, self.on_sigterm)
        try:
            for done, step in enumerate(steps):
                if step.name in self.results:
                    continue  # A check, run with the tests.
                self.status.progress(
                    done, total=len(steps), phase=step.phase, force=True
                )
                if step.name == CHECKS[0]:
                    self.run_checks([s for s in steps if s.name in CHECKS])
                else:
                    self.results[step.name] = self.run_step(step)
        finally:
            signal.signal(signal.SIGTERM, previous)
            code = self.end()
            self._log.close()
        return code

    def on_sigterm(self, signum, frame):
        self.signalled = True
        self.log("SIGTERM: stopping the step in hand, then the night")
        for child in list(self.children.values()):
            if child.poll() is None:
                try:
                    os.killpg(child.pid, signal.SIGTERM)
                except ProcessLookupError:
                    pass

    def run_checks(self, steps: Sequence[Step]) -> None:
        """Run the checks: the first with the others beside it, one at a time,
        or one after another where the memory has no room for two
        (`jobs.nightly.room`)."""
        first, *others = steps
        names = [step.name for step in others]
        if others and (short := room.why_not_two(first.name, names)):
            self.log(f"one check at a time: {short}")
        if not others or short:
            for step in steps:
                self.results[step.name] = self.run_step(step)
            return
        # Daemons: a run stopped by hand does not wait for the tests to end.
        ran: list[StepResult] = []
        alongside = threading.Thread(
            target=lambda: ran.append(self.run_step(first)), daemon=True
        )
        over = threading.Event()
        keeper = threading.Thread(
            target=self.keep_room, args=(names, over), daemon=True
        )
        alongside.start()
        keeper.start()
        beside = {}
        for step in others:
            if not self.short_of_memory.is_set():
                result = self.run_step(step)
                if not self.short_of_memory.is_set():
                    beside[step.name] = result
        over.set()
        keeper.join()
        alongside.join()
        self.results[first.name] = (
            ran[0] if ran else StepResult(first.name, FAILED, "przerwany")
        )
        for step in others:
            self.results[step.name] = beside.get(step.name) or self.run_step(step)

    def keep_room(self, beside: Sequence[str], over: threading.Event) -> None:
        """Look every second, until the checks `beside` are `over`, whether the
        memory runs short; once it has, stop whichever of them runs."""
        while not over.wait(room.LOOK_S):
            free = room.available_gb()
            if free < room.SPARE_GB and not self.short_of_memory.is_set():
                self.short_of_memory.set()
                self.log(f"{free:.1f} GB free: the other checks wait for the tests")
            if self.short_of_memory.is_set():
                for name in beside:
                    if (child := self.children.get(name)) is not None:
                        stop(child)

    def run_step(self, step: Step) -> StepResult:
        started = warsaw_now()
        result = StepResult(
            step.name, SKIPPED, started=started.isoformat(timespec="seconds")
        )
        reason = self.why_not(step)
        if reason:
            result.state = HELD_BACK if reason.startswith("wstrzymane") else SKIPPED
            result.reason = reason
            self.log(f"{result.state}: {reason}", step.name)
            return result
        self.log(f"start (at most {self.minutes_for(step):.0f} min)", step.name)
        try:
            handler = getattr(self, f"step_{step.name}")
            state, reason, code = handler(step)
        except Exception as e:
            state, reason, code = FAILED, f"wyjątek {type(e).__name__}: {e}"[:300], None
        finished = warsaw_now()
        result.state, result.reason, result.exit_code = state, reason, code
        result.finished = finished.isoformat(timespec="seconds")
        result.minutes = round((finished - started).total_seconds() / 60, 1)
        took = f"{state} in {result.minutes} min"
        if step.name in self.peaks:
            result.peak_gb = round(self.peaks[step.name], 1)
            took += f", {result.peak_gb} GB at most"
        self.log(took + (f": {reason}" if reason else ""), step.name)
        return result

    def why_not(self, step: Step) -> str:
        """Why a step will not run tonight, or "" when it will."""
        if self.signalled:
            return "SIGTERM"
        if not step.always and self.minutes_left() <= 0:
            return f"koniec nocy ({self.args.stop_by})"
        if (
            step.name == "invariants"
            and self.needs("export")
            and not self.summary.export
        ):
            return "wstrzymane: brak kopii bazy"
        if step.name in ("invariants", "scores") and reads_hand_export():
            # The invariants read every collection, and the scores the votes
            # and the facts; a hand export holds a few.
            return (
                f"wstrzymane: ręczna kopia bazy ({export_prefix()}/) "
                "ma tylko część kolekcji"
            )
        if step.name in ("tests", "outputs") and not self.came_through("reprocess"):
            return "wstrzymane: potoki się nie przeliczyły"
        if step.name in ("companies", "company_updates") and (
            held := self.why_not_upload()
        ):
            # Skipped, not held: what the night held is the people.
            return f"pominięte - osoby {held}"
        if step.name == "people":
            return self.why_not_upload()
        if step.name == "scores":
            return self.why_not_upload(SCORE_CHECKS)
        return ""

    def needs(self, name: str) -> bool:
        """Whether this run includes step `name`. One left out by --only or
        --skip is somebody's choice for a hand run, and holds nothing back."""
        return name in self.selected_names

    def came_through(self, name: str) -> bool:
        """Whether a step this run includes succeeded; true for one left out."""
        return not self.needs(name) or self.succeeded(name)

    def why_not_upload(self, checks: Sequence[str] = CHECKS) -> str:
        """Why nothing that waits for `checks` goes up to the site tonight, or
        "" when it may."""
        if self.needs("export") and not self.summary.export_fresh:
            return "wstrzymane: nie ma dzisiejszej kopii bazy"
        if not self.came_through("reprocess"):
            return "wstrzymane: potoki się nie przeliczyły"
        for check in checks:
            result = self.results.get(check)
            if result is not None and result.state not in (SUCCEEDED, PARTIAL):
                return f"wstrzymane: sprawdzenie {check} nie dało wyniku"
        self.compare_failures()
        tonight = {c: f for c, f in self.summary.failures.items() if c in checks}
        found = new_failures(tonight, self.last_failures())
        if found:
            shown = ", ".join(found[:5])
            more = len(found) - 5
            return f"wstrzymane: nowe błędy testów: {shown}" + (
                f" i {more} innych" if more > 0 else ""
            )
        return ""

    def succeeded(self, name: str) -> bool:
        result = self.results.get(name)
        return result is not None and result.state == SUCCEEDED

    def minutes_left(self) -> float:
        if self.args.stop_by is None:
            return float("inf")
        return minutes_until(self.args.stop_by, warsaw_now())

    def minutes_for(self, step: Step) -> float:
        if step.always:
            return step.minutes
        return max(0.0, min(step.minutes, self.minutes_left()))

    def process(
        self,
        step: Step,
        argv: Sequence[str],
        env: dict[str, str] | None = None,
        minutes: float | None = None,
    ) -> tuple[int | None, bool]:
        """Run one of the step's commands, in at most `minutes` - by default
        the step's whole time, for a step that runs one."""
        full_env = {**os.environ, "PYTHONUNBUFFERED": "1", **(env or {})}
        self.log("$ " + " ".join(argv), step.name)

        def started(proc):
            self.children[step.name] = proc
            follow = threading.Thread(
                target=self.follow_memory, args=(step.name, proc.pid), daemon=True
            )
            follow.start()

        try:
            return stream(
                argv,
                full_env,
                (self.minutes_for(step) if minutes is None else minutes) * 60,
                lambda line: self.log(line, step.name),
                started,
            )
        finally:
            self.children.pop(step.name, None)

    def follow_memory(self, name: str, pid: int) -> None:
        """Keep the peak of step `name` while its process runs: a look a
        second, so only what it took in its last one can be missed."""
        while (held := peak_gb(pid)) is not None:
            self.peaks[name] = max(held, self.peaks.get(name, 0.0))
            time.sleep(1)

    @staticmethod
    def judge_job(code: int | None, timed_out: bool) -> tuple[str, str, int | None]:
        """A job's ending: 0 succeeded, 75 partial (it leaves the rest to the
        next run), anything else failed."""
        if timed_out:
            return FAILED, "przekroczony czas", code
        if code == 0:
            return SUCCEEDED, "", code
        if code == EXIT_TRY_LATER:
            return PARTIAL, "zostało na następny raz", code
        return FAILED, f"kod wyjścia {code}", code

    # -- each step --------------------------------------------------------

    def step_export(self, step: Step) -> tuple[str, str, int | None]:
        """Wait for tonight's export: the newest finished one, taken within
        --export-max-age hours of the night's start, or today at `EXPORT_HOUR`
        or later - what the upload jobs take on their own (`export_refusal`).
        The night at 02:30 takes the 02:00 export either way; one run by hand
        in the afternoon takes the morning's, rather than wait for tomorrow's
        and hold the people."""
        oldest = min(
            self.started_at - timedelta(hours=self.args.export_max_age),
            todays_export(self.started_at),
        )
        # One look a minute for as long as the step may take.
        looks = max(1, int(self.minutes_for(step)))
        stamp = None
        for look in range(looks):
            stamp = newest_export(self.client())
            if stamp is not None:
                self.summary.export = stamp
                if export_time(stamp) >= oldest:
                    self.summary.export_fresh = True
                    return SUCCEEDED, stamp, None
            if self.signalled or look == looks - 1:
                break
            if look == 0:
                self.log(NO_FORCED_EXPORT, step.name)
            self.log(f"no export since {oldest:%H:%M} UTC yet; waiting", step.name)
            time.sleep(60)
        found = f"najnowsza z {stamp}" if stamp else "żadnej"
        return PARTIAL, f"brak dzisiejszej kopii bazy ({found})", None

    def step_krs_free(self, step: Step) -> tuple[str, str, int | None]:
        argv = [
            bin_path("koryta_scrape_krs_free"),
            "--max-minutes",
            str(self.args.krs_minutes),
        ]
        return self.judge_job(*self.process(step, argv))

    def register_argv(self, minutes: float) -> list[str]:
        return [
            bin_path("koryta_krs_register_owners"),
            "--new-registrations",
            "--reads",
            str(self.args.register_backlog),
            "--max-minutes",
            f"{max(1.0, minutes - REGISTER_MARGIN):.0f}",
        ]

    def step_krs_register(self, step: Step) -> tuple[str, str, int | None]:
        argv = self.register_argv(self.minutes_for(step))
        return self.judge_job(*self.process(step, argv))

    def step_krs_odpis(self, step: Step) -> tuple[str, str, int | None]:
        yesterday = (warsaw_now() - timedelta(days=1)).date().isoformat()
        argv = [
            bin_path("koryta_krs_odpis"),
            "--graph",
            "--changed-since",
            yesterday,
            "--overdue",
            str(ODPIS_OVERDUE),
            *self.odpis_queue(),
            *self.odpis_missing(),
            "--max",
            str(self.args.odpis_max),
        ]
        return self.judge_job(*self.process(step, argv))

    def odpis_queue(self) -> list[str]:
        return ["--queue"] if self.args.odpis_queue else []

    def odpis_missing(self) -> list[str]:
        if self.args.odpis_missing == ODPIS_MISSING_NONE:
            return []
        return ["--missing", self.args.odpis_missing]

    def step_krs_paid(self, step: Step) -> tuple[str, str, int | None]:
        if not self.args.paid_max_calls:
            return SKIPPED, "limit zapytań 0", None
        key, why = rejestr_key()
        if not key:
            self.log(f"No rejestr.io key: {why}", step.name)
            return SKIPPED, "brak klucza rejestr.io", None
        argv = [
            bin_path("koryta_scrape_krs_paid"),
            "--scope",
            "fallback",
            "--stored-queue",
            "--max-calls",
            str(self.args.paid_max_calls),
        ]
        # In the job's environment, never on its command line, which the
        # night's log prints.
        return self.judge_job(*self.process(step, argv, {"REJESTR_KEY": key}))

    def put_back_leftovers(self, step: Step) -> None:
        """Put back every copy a killed night moved aside, before anything
        reads what it was writing in their place."""
        for name, spec in REBUILT_ON_CHANGE.items():
            if put_back_aside(held_output(spec.filename)):
                self.log(
                    f"{name}: put back the copy a killed night moved aside", step.name
                )

    def step_rebuild_held(self, step: Step) -> tuple[str, str, int | None]:
        """Rebuild, one by one, the held pipelines whose code changed since
        their last build here; partial, never failed, when one is not."""
        self.put_back_leftovers(step)
        until = warsaw_now() + timedelta(minutes=self.minutes_for(step))
        path = os.path.join(state_dir(), BUILT_FROM)
        record = read_built_from(path)
        rebuilt, missed = self.summary.rebuilt, self.summary.not_rebuilt
        for name, spec in REBUILT_ON_CHANGE.items():
            output = held_output(spec.filename)
            trees, why_not = source_trees(spec.sources)
            if trees is None:
                self.log(
                    f"{name}: cannot tell if its code changed: {why_not}", step.name
                )
                missed[name] = f"nie odczytano kodu: {why_not}"
                continue
            why = why_rebuild(record.get(name), trees)
            if not why:
                continue
            minutes = (until - warsaw_now()).total_seconds() / 60
            if self.signalled or minutes < 1:
                missed[name] = "SIGTERM" if self.signalled else "brak czasu"
                self.log(f"{name}: {why}, but {missed[name]}; held as it is", step.name)
                continue
            self.log(f"{name}: {why}; rebuilding it", step.name)
            try:
                failed = self.rebuild(step, name, output, minutes)
                if not failed:
                    record[name] = {
                        "sources": trees,
                        "built": warsaw_now().isoformat(timespec="seconds"),
                        "version": self.summary.version,
                    }
                    write_built_from(path, record)
            except Exception as e:
                # The disk's, not the pipeline's: whatever it is, the night
                # goes on to the reprocess, which holds the pipeline anyway.
                failed = f"wyjątek {type(e).__name__}: {e}"[:200]
                self.log(f"{name}: {failed}", step.name)
            if failed:
                missed[name] = failed
                continue
            rebuilt[name] = why
        done = "przebudowano: " + ", ".join(rebuilt) if rebuilt else ""
        if missed:
            said = ", ".join(f"{name} ({why})" for name, why in missed.items())
            reason = f"nie przebudowano: {said} - zostają kopie z dysku"
            return PARTIAL, "; ".join(filter(None, [reason, done])), None
        return SUCCEEDED, done, None

    def rebuild(self, step: Step, name: str, output: str, minutes: float) -> str:
        """Rebuild one held pipeline on its own in at most `minutes`: "" when
        it was, else why not - and then the copy that was on disk is back."""
        aside = output + ASIDE
        held = os.path.exists(output)
        if held:
            # Moved, not copied: a pipeline truncates its output and writes it
            # again in place, so a rebuild stopped mid-write would leave half
            # of PeoplePKW's 751 MB where the held copy was.
            os.replace(output, aside)
        try:
            code, timed_out = self.process(step, rebuild_argv(name), minutes=minutes)
        except BaseException:
            # Not run, or not followed to its end - a full disk, say. The step
            # says so; the reprocess finds the copy where it always was, not
            # a gap it would fill from the shared cache.
            undo_rebuild(output, held)
            raise
        if timed_out:
            failed = "przekroczony czas"
        elif code != 0:
            failed = f"kod wyjścia {code}"
        elif not os.path.exists(output):
            failed = "nie zapisał wyniku"
        else:
            if held:
                os.remove(aside)
            self.log(f"{name}: rebuilt", step.name)
            return ""
        undo_rebuild(output, held)
        if held:
            self.log(f"{name}: {failed}; the copy on disk stays", step.name)
        else:
            self.log(
                f"{name}: {failed}; there was no copy on disk to keep, and what "
                "it left is gone, so the reprocess restores or builds one, as "
                "it did before",
                step.name,
            )
        return failed

    def step_reprocess(self, step: Step) -> tuple[str, str, int | None]:
        # A run by hand may have left `rebuild_held` out.
        self.put_back_leftovers(step)
        code, timed_out = self.process(step, reprocess_argv())
        state, reason, code = self.judge_job(code, timed_out)
        # `koryta` has no "the rest is the next run's": anything but 0 is a
        # failure, and outputs it left half-built are not to be sent from.
        return (FAILED, reason, code) if state == PARTIAL else (state, reason, code)

    def run_check(
        self, step: Step, args: Sequence[str], env: dict[str, str]
    ) -> tuple[str, str, int | None]:
        report = f"{self.reports}-{step.name}.xml"
        # Where pytest-fast-first notes how long each test took. It writes the
        # file in place and ends the run on half of one, so each check has its
        # own, and leaves none to the same check started again.
        times = f"{report}.times"
        code, timed_out = self.process(
            step,
            pytest_argv(*args, f"--ff-filepath={times}", report=report),
            # Tests never write to the shared cache, whatever they rebuild.
            {"DISABLE_BACKUP": "1", "KORYTA_JOB_STATUS": "0", **env},
        )
        if os.path.exists(times):
            os.remove(times)
        failed = failed_tests(report)
        if timed_out or failed is None or code not in (0, 1):
            # pytest 2-5: interrupted, an internal or usage error, nothing
            # collected. No verdict to compare.
            return FAILED, f"bez wyniku (kod {code})", code
        self.summary.failures[step.name] = failed
        warned = budget_warnings(report)
        if warned:
            self.summary.warnings[step.name] = warned
        slack = budget_slack(report)
        if slack:
            self.summary.slack[step.name] = slack
        said = []
        if failed:
            said.append(f"{len(failed)} nie przechodzi")
        if warned:
            said.append(f"{len(warned)} z ostrzeżeniem")
        return (PARTIAL if failed else SUCCEEDED), ", ".join(said), code

    def compare_failures(self) -> None:
        last = self.last_failures()
        self.summary.new_failures = new_failures(self.summary.failures, last)

    _last: dict[str, list[str]] | None = None
    _last_read = False

    def last_failures(self) -> dict[str, list[str]] | None:
        if not self._last_read:
            try:
                self._last = last_failures(self.client(), self.summary.run)
            except Exception as e:
                # No baseline reads as the first night: nothing is new.
                self.log(f"Could not read the last night's failures: {e}")
                self._last = None
            self._last_read = True
        return self._last

    def step_tests(self, step: Step) -> tuple[str, str, int | None]:
        return self.run_check(
            step,
            [
                "src/tests/pipelines",
                "--ignore=src/tests/pipelines/test_scrape_rejestr_io.py",
            ],
            {},
        )

    def step_outputs(self, step: Step) -> tuple[str, str, int | None]:
        return self.run_check(
            step,
            ["-m", "e2e", "src/tests/e2e"],
            {"KORYTA_E2E_TIER": "full", "KORYTA_E2E_STRICT": "1"},
        )

    def step_invariants(self, step: Step) -> tuple[str, str, int | None]:
        # The rejestr.io coverage check walks the whole crawl prefix twice:
        # an hour and a half, by hand only (pipelines.yml says the same).
        return self.run_check(
            step,
            [
                "-m",
                "e2e",
                "src/tests/pipelines",
                "--ignore=src/tests/pipelines/test_rejestrio_coverage.py",
            ],
            {"KORYTA_EXPORT": self.summary.export},
        )

    def people_argv(self, step: Step) -> list[str]:
        """The people import as the people step runs it, in `step`'s time.
        The companies step runs it too, so that the two plan the same people."""
        argv = [
            bin_path("koryta_people_import"),
            "--scope",
            "priority",
            "--max-uploads",
            str(self.args.max_uploads),
            "--recent-days",
            str(self.args.recent_days),
            "--max-odpis-only-current",
            str(self.args.max_odpis_only_current),
            "--max-rejestrio-current",
            str(self.args.max_rejestrio_current),
            "--max-published",
            str(self.args.max_published),
            *self.group_argv(),
            "--max-minutes",
            f"{self.minutes_for(step):.0f}",
            # The reprocess has just rebuilt every pipeline the payloads read.
            "--refresh",
            "none",
        ]
        if self.summary.export_fresh:
            # The export the export step took, which the job compares with in
            # place of its own rule - today's, taken at 02:00 or later - so
            # that one the night's window lets in is never refused by the job.
            argv += ["--export", self.summary.export]
        if self.args.people_dry_run:
            argv.append("--dry-run")
        return argv

    def group_argv(self) -> list[str]:
        """The priority groups and the fill, as the night was given them."""
        argv = []
        for group in self.args.priority_group or ():
            argv += ["--priority-group", group]
        if self.args.fill_rejestrio_current:
            argv.append("--fill-rejestrio-current")
        return argv

    def step_companies(self, step: Step) -> tuple[str, str, int | None]:
        argv = [*self.people_argv(step), "--companies-only"]
        return self.judge_job(*self.process(step, argv))

    def step_people(self, step: Step) -> tuple[str, str, int | None]:
        return self.judge_job(*self.process(step, self.people_argv(step)))

    def company_argv(self, step: Step) -> list[str]:
        """The company import as the company_updates step runs it, in
        `step`'s time, over the export the export step took."""
        argv = [
            bin_path("koryta_company_import"),
            *self.company_limits(),
            "--max-minutes",
            f"{self.minutes_for(step):.0f}",
        ]
        if self.summary.export_fresh:
            argv += ["--export", self.summary.export]
        return argv

    def company_limits(self) -> list[str]:
        """The company import's caps, and --dry-run, as the night was given
        them."""
        argv = [
            "--max-uploads",
            str(self.args.max_company_uploads),
            "--max-renames",
            str(self.args.max_company_renames),
        ]
        if self.args.company_dry_run:
            argv.append("--dry-run")
        return argv

    def step_company_updates(self, step: Step) -> tuple[str, str, int | None]:
        return self.judge_job(*self.process(step, self.company_argv(step)))

    def step_scores(self, step: Step) -> tuple[str, str, int | None]:
        # The models are rebuilt over the newest export of the day; the rest
        # of what they read is the reprocess's, on disk, and the pages the
        # people step created are read from its record.
        argv = [
            bin_path("koryta_score_import"),
            "--max-minutes",
            f"{self.minutes_for(step):.0f}",
        ]
        for name in SCORES_REFRESH:
            argv += ["--refresh", name]
        return self.judge_job(*self.process(step, argv))

    def step_declarations(self, step: Step) -> tuple[str, str, int | None]:
        argv = [bin_path("koryta_bip_declarations"), "send-facts"]
        return self.judge_job(*self.process(step, argv))

    def step_compute_nodes(self, step: Step) -> tuple[str, str, int | None]:
        argv = [
            bin_path("koryta_uploader"),
            "--type",
            "computeNodes",
            "--endpoint",
            RECOUNT_ENDPOINT,
            "--submit",
        ]
        return self.judge_job(*self.process(step, argv))

    def step_compress(self, step: Step) -> tuple[str, str, int | None]:
        compressor = os.environ.get("KORYTA_COMPRESSOR")
        if not compressor:
            return SKIPPED, "brak KORYTA_COMPRESSOR (night.sh go buduje)", None
        failed = []
        for host in COMPRESSED_HOSTS:
            argv = [
                compressor,
                "-in-bucket",
                CRAWLED_BUCKET,
                "-out-bucket",
                COMPRESSED_BUCKET,
                "-incremental",
                "-hostname",
                host,
            ]
            code, timed_out = self.process(step, argv)
            if timed_out or code != 0:
                failed.append(f"{host} (kod {code})")
        if failed:
            return FAILED, "nie spakowano: " + ", ".join(failed), None
        return SUCCEEDED, "", 0

    def step_tidy(self, step: Step) -> tuple[str, str, int | None]:
        shards, outputs = tidy(self.args.keep_days, self.summary.started[:10])
        return SUCCEEDED, f"usunięto {shards} plików kopii i {outputs} wyników", None

    # -- the end ----------------------------------------------------------

    def dry_run(self, steps: list[Step]) -> int:
        print(f"The night, as it would run now ({len(steps)} steps):")
        for step in steps:
            limit = f"at most {step.minutes:.0f} min"
            print(f"  {step.name:<12} {limit}: {self.describe(step)}")
        return 0

    def describe(self, step: Step) -> str:
        if step.name == "rebuild_held":
            return self.describe_rebuilds()
        people = (
            "koryta_people_import --scope priority --max-uploads "
            f"{self.args.max_uploads} --max-odpis-only-current "
            f"{self.args.max_odpis_only_current} --max-rejestrio-current "
            f"{self.args.max_rejestrio_current} --max-published "
            f"{self.args.max_published}"
            + "".join(f" {arg}" for arg in self.group_argv())
            + (" --dry-run" if self.args.people_dry_run else "")
            # Only a night with the export step has an export to name.
            + (" --export <the export step's>" if self.needs("export") else "")
        )
        commands = {
            "export": f"wait for the newest export under {export_prefix()}/ "
            "with its .overall_export_metadata, taken within "
            f"{self.args.export_max_age:g} h of the start or today at "
            f"{EXPORT_HOUR:02d}:00 or later",
            "krs_free": f"koryta_scrape_krs_free --max-minutes {self.args.krs_minutes}",
            "krs_register": "koryta_krs_register_owners "
            + " ".join(self.register_argv(step.minutes)[1:]),
            "krs_odpis": " ".join(
                [
                    "koryta_krs_odpis --graph --changed-since <yesterday> "
                    f"--overdue {ODPIS_OVERDUE}",
                    *self.odpis_queue(),
                    *self.odpis_missing(),
                    f"--max {self.args.odpis_max}",
                ]
            ),
            "krs_paid": "koryta_scrape_krs_paid --scope fallback "
            "--stored-queue --max-calls "
            f"{self.args.paid_max_calls} (the key from {REJESTR_SECRET})",
            "reprocess": "koryta " + " ".join(reprocess_argv()[1:]),
            "tests": "pytest src/tests/pipelines",
            "outputs": "pytest -m e2e src/tests/e2e",
            "invariants": "pytest -m e2e src/tests/pipelines (tonight's export)",
            "companies": f"{people} --companies-only: the companies the people "
            "step's people name that the export has no page for, created first",
            "people": people,
            "company_updates": "koryta_company_import "
            + " ".join(self.company_limits())
            + (" --export <the export step's>" if self.needs("export") else "")
            + ": what tonight's data changes on the companies the site has, "
            "those turning public first; none made private",
            "scores": "koryta_score_import: every scoring model, tonight's new "
            "pages included",
            "declarations": "koryta_bip_declarations send-facts: predator's newest "
            "facts part, with tonight's list, to the site, which counts the "
            "declarations in people",
            "compute_nodes": "koryta_uploader --type computeNodes --endpoint "
            f"{RECOUNT_ENDPOINT} --submit: the site recounts every page's stats",
            "compress": "compressor -incremental -hostname "
            + " / ".join(COMPRESSED_HOSTS),
            "tidy": f"remove export shards and day-named outputs older than "
            f"{self.args.keep_days} days",
        }
        return commands[step.name]

    def describe_rebuilds(self) -> str:
        """The rebuilds the step would make now, and why each is due - read
        from git and the record, both of which it leaves as they are. On the
        VM the record is the night's, whoever asks."""
        path = os.path.join(state_dir(os.F_OK), BUILT_FROM)
        record = read_built_from(path)
        due, unknown = [], {}
        for name, spec in REBUILT_ON_CHANGE.items():
            trees, why_not = source_trees(spec.sources)
            if trees is None:
                unknown[name] = why_not
            elif why := why_rebuild(record.get(name), trees):
                due.append(f"{name} ({why})")
        said = ", ".join(due) or "none"
        if unknown:
            reasons = "; ".join(dict.fromkeys(unknown.values()))
            said += f"; cannot tell for {', '.join(unknown)}: {reasons}"
        if not record:
            said += f"; no record of a build read from {path}"
        return (
            "koryta <Name> --refresh <Name> for each held pipeline whose code "
            f"changed since its last build here; now {said}"
        )

    def end(self) -> int:
        results = list(self.results.values())
        summary = self.summary
        summary.steps = results
        summary.finished = warsaw_now().isoformat(timespec="seconds")
        if (
            self.results.get("tests")
            or self.results.get("outputs")
            or self.results.get("invariants")
        ):
            self.compare_failures()
        states = {result.state for result in results}
        # A partial step - the scrape's backlog, the upload's cap - is how the
        # jobs carry on the next night, not something wrong with this one.
        if FAILED in states:
            state: FinalState = "failed"
            code = EXIT_FAILED
        elif HELD_BACK in states or self.signalled:
            state, code = "partial", EXIT_TRY_LATER
        else:
            state, code = "succeeded", 0
        summary.exit_code = code

        def said(result: StepResult) -> str:
            return f"{result.name}: {result.state}" + (
                f" - {result.reason}" if result.reason else ""
            )

        # One line per step that did not simply succeed, in step order;
        # /admin/procesy finds the held ones among them by this shape.
        problems = [
            said(result)
            for result in results
            if result.state in (FAILED, PARTIAL, HELD_BACK)
        ]
        # The reason given is what decided the state, as above. The partial
        # steps any night may have - the scrape's backlog, the checks' known
        # failures - come earlier in step order, and named first they read
        # as the cause of an upload they held.
        decisive = (
            [said(result) for result in results if result.state == FAILED]
            or [said(result) for result in results if result.state == HELD_BACK]
            or (["SIGTERM"] if self.signalled else [])
            or problems
        )
        # The tests eating into their budgets' buffers, apart from the
        # problems: a warning holds nothing back and decides nothing.
        warnings = [
            over.said() for overs in summary.warnings.values() for over in overs
        ]
        noted = problems + [f"warning - {warning}" for warning in warnings]
        # The budgets the tests came in under, apart from both: a line for
        # whoever lowers them, and nothing on the run.
        slack = [under.said() for unders in summary.slack.values() for under in unders]
        if slack:
            budgets = "budget" if len(slack) == 1 else "budgets"
            self.log(f"{len(slack)} {budgets} to lower: " + "; ".join(slack))
        self.log(f"night over: {state}; " + ("; ".join(noted) or "all well"))
        summary.log = self.write_log()
        path = self.write_summary()
        self.status.finish(
            state,
            stop_reason=decisive[0][:200] if decisive else None,
            errors=problems,
            warnings=warnings,
            exit_code=code,
            counters={
                "kroki": len(results),
                "udane": sum(r.state == SUCCEEDED for r in results),
                "nieudane": sum(r.state == FAILED for r in results),
                "nowe_bledy_testow": len(summary.new_failures),
                "przebudowane": len(summary.rebuilt),
            },
            done=len(results),
            summary_path=path or None,
        )
        return code

    def write_log(self) -> str:
        self._log.flush()
        name = f"{LOGS_PREFIX}date={self.summary.started[:10]}/{self.summary.run}.log"
        try:
            with open(self.log_path, "rb") as f:
                data = f.read()
            return self.client().create_object(SHARED_BUCKET, name, data, "text/plain")
        except Exception as e:
            self.log(f"Could not upload the log {name}: {e}")
            return ""

    def write_summary(self) -> str:
        summary = self.summary
        name = f"{RUNS_PREFIX}date={summary.started[:10]}/{summary.run}.json"
        data = json.dumps(asdict(summary), ensure_ascii=False, indent=1)
        try:
            url = self.client().create_object(
                SHARED_BUCKET, name, data.encode("utf-8"), "application/json"
            )
        except Exception as e:
            self.log(f"Could not write the summary {name}: {e}")
            return ""
        self.log(f"Summary: {url}")
        return url


def positive_int(text: str) -> int:
    value = int(text)
    if value < 0:
        raise ValueError(text)
    return value


def clock(text: str) -> str:
    hour, minute = text.split(":")
    if not (0 <= int(hour) < 24 and 0 <= int(minute) < 60):
        raise ValueError(text)
    return f"{int(hour):02d}:{int(minute):02d}"


def group_text(text: str) -> str:
    """A `--priority-group` the people step will take, as it was given: a
    group it would refuse is better refused here, at `--dry-run`, than at
    the end of the night by both steps that send."""
    parse_group(text)
    return text


def parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="koryta_nightly",
        description=(__doc__ or "").split("\n")[0],
        allow_abbrev=False,
    )
    parser.add_argument(
        "--dry-run", action="store_true", help="Print the plan; run nothing."
    )
    parser.add_argument(
        "--only",
        action="append",
        choices=STEP_NAMES,
        help="Run this step alone; repeatable.",
    )
    parser.add_argument(
        "--skip",
        action="append",
        choices=STEP_NAMES,
        help="Leave this step out; repeatable.",
    )
    parser.add_argument(
        "--max-uploads",
        type=positive_int,
        default=100,
        help="People the night sends at most. Default: %(default)s.",
    )
    parser.add_argument(
        "--people-dry-run",
        action="store_true",
        help="Build and count tonight's people and the companies they need; "
        "send none, create none.",
    )
    parser.add_argument(
        "--recent-days",
        type=positive_int,
        default=30,
        help="A new hire's public post began within this many days. "
        "Default: %(default)s.",
    )
    parser.add_argument(
        "--max-odpis-only-current",
        type=positive_int,
        default=10,
        help="Pages the night creates at most for people only an odpis names "
        "in a public post that is not new, within --max-uploads. "
        "Default: %(default)s.",
    )
    parser.add_argument(
        "--max-rejestrio-current",
        type=positive_int,
        default=50,
        help="Pages the night creates at most for people with a rejestr.io "
        "entry in a public post - any post - that is not new, within "
        "--max-uploads; 0 makes none. Default: %(default)s, Szymon's choice "
        "of 2026-10-16.",
    )
    parser.add_argument(
        "--max-published",
        type=positive_int,
        default=10,
        help="Published pages the night changes at most, within --max-uploads, "
        "whichever tier sends them - the bought and the noted count too - so "
        "that a night leaves no more for review than this however many people "
        "it sends; 0 changes none. Default: %(default)s, no more than a night "
        "of 10 people could change.",
    )
    parser.add_argument(
        "--priority-group",
        action="append",
        type=group_text,
        metavar="NAME:BUDGET[:new=N]",
        help="A category whose companies' people in a post now the people "
        "step sends right after the noted pages, out of a budget of the "
        "group's own, within --max-uploads: e.g. skarb-panstwa:100:new=50, "
        "the companies the Treasury holds a stake in, 100 people a night, at "
        "most 50 of them new pages. Or oswiadczenia-szkice / "
        "oswiadczenia-bez-strony: the people the BIP crawl downloaded an "
        "oświadczenie majątkowe for, with a draft that shows no birth date / "
        "with no page and a public post now or in the past. Repeatable; see "
        "koryta_people_import --help.",
    )
    parser.add_argument(
        "--fill-rejestrio-current",
        action="store_true",
        help="When the people step's plan comes to fewer than --max-uploads, "
        "fill the slots left with more people with a rejestr.io entry in a "
        "public post that is not new, past --max-rejestrio-current.",
    )
    parser.add_argument(
        "--max-company-uploads",
        type=positive_int,
        default=200,
        help="Companies whose page the night changes at most, the ones turning "
        "public first; the rest wait for the next night. Default: "
        "%(default)s, so a night that goes wrong changes no more published "
        "pages than that (decision on 2026-11-17).",
    )
    parser.add_argument(
        "--max-company-renames",
        type=positive_int,
        default=0,
        help="Companies the night renames at most, as the register spells the "
        "name; past it the page keeps the name it shows. Default: "
        "%(default)s: of the 3 renames waiting on 2026-11-11, 2 were the "
        "pipelines' slips.",
    )
    parser.add_argument(
        "--company-dry-run",
        action="store_true",
        help="Build and count what the night would change on the companies the "
        "site has; send none of it.",
    )
    parser.add_argument(
        "--krs-minutes",
        type=positive_int,
        default=60,
        help="The free KRS scrape stops asking after this many minutes. "
        "Default: %(default)s.",
    )
    parser.add_argument(
        "--register-backlog",
        type=positive_int,
        default=0,
        help="Register entries read a night besides the day's new "
        "registrations: failed reads, entries the register has moved on from, "
        "then the ~700k never read, oldest number first. About 2,500 reads, "
        "the new ones included, fit the step's time; what does not is the "
        "next night's. How many is task decide-register-sweep-pace. "
        "Default: %(default)s.",
    )
    parser.add_argument(
        "--odpis-max",
        type=positive_int,
        default=300,
        help="Odpisy pełne asked for at most, the paid queue's companies and "
        "those with none on file included. Default: %(default)s.",
    )
    parser.add_argument(
        "--no-odpis-queue",
        dest="odpis_queue",
        action="store_false",
        help="Leave out of the odpis step the companies the paid queue owes "
        "rejestr.io for; by default it asks for them after the bulletin's.",
    )
    parser.add_argument(
        "--odpis-missing",
        choices=ODPIS_MISSING,
        default="site",
        help="After the companies the bulletin named, the odpis step asks for "
        "the graph's public companies with no odpis pełny on file (public), "
        "then the site's companies the pipeline calls private (site), then "
        "every other private one (all), or none of them (none). "
        "Default: %(default)s.",
    )
    parser.add_argument(
        "--paid-max-calls",
        type=positive_int,
        default=50,
        help="rejestr.io calls bought at most a day, at 0.05 PLN each; 0 buys "
        "nothing. Default: %(default)s.",
    )
    parser.add_argument(
        "--export-max-age",
        type=float,
        default=6,
        help="Hours before the night's start an export may be and still be "
        "tonight's; one taken today at 02:00 or later always is. Default: "
        "%(default)s.",
    )
    parser.add_argument(
        "--stop-by",
        type=clock,
        help="Warsaw time (HH:MM) after which no step but compress and tidy "
        "starts, and a running one is stopped. night.sh gives the scheduled "
        "night 06:30, as the instance schedule stops the VM at 07:00; a hand "
        "run has no deadline unless given one.",
    )
    parser.add_argument(
        "--keep-days",
        type=positive_int,
        default=7,
        help="Days of export shards and day-named outputs kept on disk. "
        "Default: %(default)s.",
    )
    return parser


def main(argv: Sequence[str] | None = None) -> int:
    parse = parser()
    args = parse.parse_args(argv)
    if twice := repeated([parse_group(text) for text in args.priority_group or ()]):
        parse.error(f"--priority-group: more than one group called {', '.join(twice)}")
    # The steps get their own flags; nothing of the night's reaches them.
    sys.argv = sys.argv[:1]
    return Night(args).run()
