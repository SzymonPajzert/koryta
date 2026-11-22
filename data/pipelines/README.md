To run the binaries in this directory you need [uv](https://docs.astral.sh/uv/). It
fetches the Python 3.13 this project pins by itself, so nothing else has to be
installed first.

```bash
curl -LsSf https://astral.sh/uv/install.sh | sh

gcloud auth login # this is needed for buckets - https://docs.google.com/document/d/1bGrtID-mIFFitvfR_cEmmbV8hvTLDIWFQhnRiSwDlyY
gcloud auth application-default set-quota-project koryta-pl  # To access Google cloud resources.

uv sync --all-groups   # creates .venv and installs everything in uv.lock
```

Leave out `--all-groups` to skip the `ml` group (torch, spacy and the nvidia
runtimes, 4.5 GB) if you are not touching the extraction models. The model
weights themselves are not dependencies: `stores.textmodel.ner` fetches each
one into `models/` the first time it is asked for.

Dependencies live in `pyproject.toml` and are pinned in `uv.lock`; run
`uv lock` after editing the former and commit both.

Data mining code is located in the `src` directory. Some tests are located in the `tests` dir, while others are in the `src`, near the libraries that are tested.

## Required access

Make sure you have:

- Read access to [`koryta-pl-crawled`](https://console.cloud.google.com/storage/browser/koryta-pl-crawled;tab=objects?forceOnBucketsSortingFiltering=true&authuser=0&hl=en-GB&project=koryta-pl&prefix=&forceOnObjectsSortingFiltering=false) GCS (Google Cloud Storage) bucket in GCP.
- Writing access to [`koryta-pl-crawled`](https://console.cloud.google.com/storage/browser/koryta-pl-crawled) is needed to run the scraper

## Basic information

Note that everything costs. Not too much, but don't redownload data

- Queries to Firestore cost $0.03
- GCS egress and ingress costs something as well per GB

During the course of the running of multiple binaries here, there will be two directories created along `src` and `tests` folders. They are defined in the `src/util/config.py` directory

- `versioned` - Output of the scripts - processed data. The idea is to have a versioned copy of these folders. Currently I'm copying them once a day manually, to have a data to fallback on and compare.

- `downloaded` - Downloaded local verison of the data from a [`koryta-pl-crawled`](https://console.cloud.google.com/storage/browser/koryta-pl-crawled;tab=objects?forceOnBucketsSortingFiltering=true&authuser=0&hl=en-GB&project=koryta-pl&prefix=&forceOnObjectsSortingFiltering=false) bucket in GCP or from external sources specified in the scripts (e.g. PKW processing)

## Scripts

You can run each script with `uv run scripts-name`.

Refer to `pyproject.toml` for the most up-to-date list of the scripts available there.

## Pipelines and jobs

A **pipeline** (`uv run koryta <Name>`) is a function: it reads its sources and
writes one output to `versioned/`, and running it again gives the same output,
so any output can be deleted and rebuilt. A **job** (`src/jobs/<name>`) changes
what the pipelines read - it asks an upstream API, buys, uploads - and running
it twice is not running it once. Jobs may read pipelines; no pipeline imports a
job (import-linter enforces it, and pipelines may not import `requests`).

A job's state is what it wrote, never a pipeline output it keeps up to date:

| Job | Script | Writes |
|---|---|---|
| `krs_bulletin` | `koryta_scrape_krs_updates` | bulletin days, to the crawl bucket |
| `krs_scrape_free` | `koryta_scrape_krs_free` | the bulletin, then api-krs odpisy for `ScrapeRejestrIO`'s queries |
| `krs_scrape_paid` | `koryta_scrape_krs_paid` | rejestr.io responses (paid: asks before buying by hand; at night `--scope fallback --max-calls 50`, the fallback for what the free sources failed to give, capped a day), and a run summary to `gs://koryta-pl-sharedcache/jobs/krs_scrape_paid/runs/` |
| `krs_odpis` | `koryta_krs_odpis` | odpisy pełne, to the crawl bucket, and a record of every attempt to write-once parts in `gs://koryta-pl-sharedcache/jobs/krs_odpis/runs/`, which `KrsOdpisAttempts` folds |
| `krs_register_owners` | `koryta_krs_register_owners --reads N` | api-krs answers, to write-once parts in `gs://koryta-pl-sharedcache/jobs/krs_register_owners/responses/`, which `KRSRegisterEntries` folds |

## Centralny Rejestr Umów (CRU)

`CruDump` fetches the public contracts register from a postgres mirror of the
[rejestrumow.gov.pl](https://rejestrumow.gov.pl) API and leaves a compressed
dump at `downloaded/rejestrumow_dump.sql.gz`; `CruUmowy` turns that into one
JSONL line per contract, with the contract's parties nested.

```bash
uv run koryta CruDump  --refresh CruDump --output formatted   # ~14s
uv run koryta CruUmowy --refresh CruUmowy                     # ~16s, 149k lines
```

Only `CruDump` needs credentials, and it takes them from `~/.pgpass` -- never
from a flag or the repo. $CRU_POSTRGRES comes from the .env file.

```
$CRU_POSTRGRES:<password>
```

It also needs a `pg_dump` at least as new as the server (15.10 today; Ubuntu
24.04's `postgresql-client-16` is fine).

Without those, `CruDump` falls back to `downloaded/` and then to the artifact
in the shared cache, so `CruUmowy` still runs on a checkout with no database
access at all. That last rung needs `USERNAME` set in `.env` like every other
shared-cache read does -- `get_username()` otherwise prompts, which is an
`EOFError` rather than a fallback on a headless run. `--cru-no-redump` skips
the mirror outright, and
`--cru-dump-file <path>` adopts a dump you already have. The artifact is
published to the shared cache only when it was freshly dumped *and* its sha256
changed, because that bucket partitions by timestamp and is never pruned.

## Uploading only what changed

`PeoplePayloads` emits a payload per person it knows about, and
`koryta_uploader` posts every one of them at a request each. Most of those
requests write nothing: the ingest looks a person up by name, adds a revision
only for a field the node does not already carry, and matches each employment
and candidacy against the edges already stored, so re-submitting a region that
has been submitted before takes an hour and leaves the site as it was.

`--only-changed` drops those payloads:

```bash
uv run koryta PeoplePayloads --region 14 --only-changed --output stderr 2> people.jsonl
uv run koryta_uploader --type person --submit < people.jsonl
```

`--output stderr` is what puts the payloads anywhere the uploader can read
them. The default, `--output file`, prints nothing but "Finished processing",
and piped into the uploader that comes out as "No results." -- the same words a
day with nothing to upload gets. A file rather than a pipe leaves the report
below on the terminal, to be read before anything is posted; the uploader
skips, with a complaint each, the lines on stderr that are not payloads.

It decides by replaying the ingest's own matching offline, against the nightly
Firestore export in `gs://koryta-pl-crawled` -- the same dumps `KorytaPeople`
reads, here through `KorytaNodes` and `KorytaEdges`. `--koryta-date` pins which
export to compare against; the default is the newest one. The run then reports
what the payloads it kept would write, in this shape:

```
N of M payloads differ from koryta.pl; dropping M-N that would write nothing.
What the rest would write:
     ...  stored candidacy learns a field
     ...  person not on koryta.pl
     ...  employment not stored
```

`CompaniesPayloads` takes the same flag, and needs it more: every company it
emits is one the site already has, so a quiet day is almost all no-ops.

```bash
uv run koryta CompaniesPayloads --only-changed --refresh CompaniesKRS \
  --output stderr 2> companies.jsonl
uv run koryta_uploader --type company --submit < companies.jsonl
```

`--refresh CompaniesKRS` is what lets the run see a change to how the register
is read. Without it `company_krs` comes from `versioned/` or the shared cache,
built by the code as it stood when it last ran, and `--only-changed` then
reports -- correctly -- that nothing differs from the site.

The comparison is a transcription of `frontend/server/utils/edges.ts` and the
matching helpers in `frontend/server/api/ingest/person.post.ts` and
`company.post.ts`, and it is only worth as much as it stays one --
`analysis/payloads/site.py` says which reading each rule comes from. Where the
two might disagree it keeps the payload: one sent needlessly costs a request,
one dropped wrongly loses a fact and leaves nothing to notice it by.

That last trade is cheaper than it used to be. The ingest itself now compares
what it is about to write against what the node already says and declines to
write a revision that would change nothing (`revisionChangesNothing` in
`frontend/server/utils/revisions.ts`), so a payload this filter keeps by mistake
costs a request and a lookup rather than a revision on every company in the run.
The filter is what saves the request; the endpoint is what guarantees the
database is not touched.

## Pages for public companies with no people

A company otherwise gets a page only when the people import uploads somebody
who works there. `--public-without-page` makes `CompaniesPayloads` emit the
public companies the site has no page for, instead of the ones it has, and the
company ingest creates a page for each (decision on 2026-12-09). It leaves out
the companies the register has struck off, or `company_krs` does not hold, and
every SPZOZ, and sends an owner before what it owns, since the ingest draws an
ownership edge only from a page that exists.

```bash
uv run koryta CompaniesPayloads --public-without-page --no-backup \
  --refresh :Companies --refresh :CompaniesKRS --refresh :KrsOdpisEntries \
  --output stderr 2> new-companies.jsonl
uv run koryta_uploader --type company < new-companies.jsonl  # counts, sends nothing
uv run koryta_uploader --type company --submit < new-companies.jsonl
```

The run says how many public companies have no page and why it left the rest
out. The three `--refresh :` pins read `companies_merged`, `company_krs` and
`krs_odpis_entries` as they are in `versioned/`, so take them from the same
night. Without the last, the run parses every odpis on file.

## Uploading the regions and their urzędy

`--type region` keeps the site's regions in step with TERYT and puts on each
the urzędy the relation dialog names (`offices`, read by
`frontend/shared/offices.ts`). `RegionPayloads` lists the regions: every
województwo, powiat, gmina and Warsaw dzielnica, and a part of a gmina only
when a company names it as an owner. `LocalGovernmentOffices` builds the
urzędy table from the public bodies catalogue and TERC. Both go up whole, in
one request:

```bash
uv run koryta RegionPayloads --no-backup --refresh RegionPayloads \
  --output stderr 2> regions.jsonl
uv run koryta LocalGovernmentOffices --no-backup --output stderr 2> offices.jsonl
cat regions.jsonl offices.jsonl | uv run koryta_uploader --type region --submit \
  --endpoint https://autopush.koryta.pl
```

The site creates the regions it lacks, with the `owns` edge from the region
above; renames a gmina still carrying the name another gmina of its powiat
shares to the name with its kind ("Gmina miejska Wejherowo"); and gives every
region node its own urząd, and a town's or the villages' half of a gmina the
gmina's, writing only the nodes that change. `--max-new N` lets it create at
most N of the regions it lacks, parents first and then by code; the rest wait
for the next run. The run ends by naming what it created and renamed, what
still waits, the regions the table has no urząd for, the rows left out for a
REGON or NIP that fails its check digit, and the names the „Urząd" chip would
not know. A second run writes nothing. `--limit` and `--offset` are refused.
The night does the same as its step `regions` (`koryta_region_import`, at most
100 new regions a night), so a change in TERYT, the catalogue or a company's
owners reaches the site the next night; see data/nightly/README.md.

## The compressed mirror

Pipelines that read a whole hostname prefix -- the KRS ones, off
`hostname=rejestr.io` -- go through `gs://koryta-pl-compressed` rather than
fetching each object. GCS gives about 5-7 small objects a second, so the ~29k
rejestr.io responses took most of an hour; the same data is one 18 MB archive
that reads in seconds. Each run prints which archives it used, dates included.

That archive is a snapshot, so the read also lists the bucket and fetches
whatever the archive lacks, 32 objects at a time. The result is the same set
of objects as a plain listing; only the part written since the last rebuild is
slow, and it grows until someone rebuilds. To rebuild for one host:

```bash
cd ../compressor
go run ./cmd/compressor \
  -in-bucket koryta-pl-crawled -out-bucket koryta-pl-compressed \
  -incremental -hostname rejestr.io
```

Pass `--no-mirror` to skip the archive and read the bucket object by object
instead -- the same objects, only slower.

## The pipelines on CI

`.github/workflows/pipelines.yml` runs the pipelines on CI in two tiers.

- **slice**, on every pull request touching `data/pipelines/`. One multistream
  shard of the Wikipedia dump (~230 MB), `ProcessWiki` only, a few minutes, no
  credentials. Most pipeline breakage is structural and shows up on a shard
  exactly as it would on the whole dump.
- **full**, by hand only (`gh workflow run pipelines.yml -f tier=full`). The
  whole 2.9 GB dump, every pipeline except `ScrapeRejestrIO` (bills per query)
  and `ProcessWikiNer` (its own extra pass over the dump), reprocessed from
  scratch.

The full tier ran nightly at 03:00 UTC until 2026-10-14. The night is now the
koryta-nightly VM's (`data/nightly`, the `nightly` job in `src/jobs`), which
reprocesses, tests and checks the invariants with the credentials and the
PESEL key a GitHub runner lacks, and keeps its logs private. The repo is
public, so a run's log is too: a dispatched full tier prints production data
for anybody to read, and stops at `CompaniesKRS` anyway, on the compressed
bucket its account has no grant for.

Both then run `src/tests/pipelines`, which the unit-test job cannot: those
tests call `read_or_process` and so need real downloaded data, which is what
issue #196 is about. On the full tier the pipeline step has already written
`versioned/`, so they read that instead of reprocessing, and cost almost
nothing.

The slice tier runs only `test_person_pkw.py`, and the reason is runtime, not
access: only `ProcessWiki` ran there, so any other module would execute its
whole graph from scratch and turn a pull request into a full run. PKW is the
cheapest, and `PeoplePKW -> Teryt` needs no credentials at all, so it works on
a fork's pull request too. Widen the list in the workflow if you want more --
a same-repo pull request does get bucket access, it will just be slow.

`test_scrape_rejestr_io.py` is excluded from both. With no versioned output and
backups disabled it would not read a cached result; it would run the scraper,
and that one bills per query.

Both pin a dated dump rather than `latest`, which rotates roughly twice a month
-- on `latest` a red build cannot tell "the pipeline broke" from "Wikipedia
changed", and the download cache key is never stable. The date is
`DEFAULT_DUMP_DATE` in the workflow; wikimedia prunes old runs, so when the
resolve step reports a 404 that variable needs bumping.

CI reads GCS through Workload Identity Federation, so no key file: set the
repository variables `GCP_WORKLOAD_IDENTITY_PROVIDER` and
`GCP_PIPELINES_SERVICE_ACCOUNT`. `roles/storage.objectViewer` on
`gs://koryta-pl-crawled` is the whole grant. Nothing here touches the live
Firestore -- what `scrapers.koryta.download` calls a `FirestoreCollection` is a
leveldb export of it sitting in that same bucket -- and the run passes
`--no-backup`, so it never writes anywhere.

A fork's pull request gets no OIDC token, so it runs without credentials. That
is fine: the slice tier's pipelines do not need any.

To reproduce a CI run locally:

```bash
uv run koryta --all-pipelines --exclude ProcessWikiNer \
  --refresh all --no-backup --assume-yes \
  --wiki-dump-url https://dumps.wikimedia.org/plwiki/20260701/plwiki-20260701-pages-articles-multistream1.xml-p1p187037.bz2 \
  --wiki-dump-file plwiki-20260701-shard1.bz2
```

`--assume-yes` matters unattended: without it the "this pipeline runs long"
prompts read EOF, take it as no, and skip the wiki pass without saying much.

### Checking the output

`src/tests/e2e/` asserts on `versioned/` after a run -- that outputs exist, that
row counts are in band, and that no column quietly stopped being populated. It
never runs a pipeline itself. The tests are deselected by default (they need a
run's output); CI runs them with `KORYTA_E2E_STRICT=1`, which turns a missing
output from a skip into a failure.

```bash
uv run pytest -m e2e src/tests/e2e
```

The bands live in `src/tests/e2e/baseline.json`, and come from an observed run
rather than from anyone's guess. To record or refresh them, run the pipelines
and then:

```bash
KORYTA_E2E_UPDATE_BASELINE=1 uv run pytest -m e2e src/tests/e2e
```

then commit the diff. An entry whose `rows` is `null` is reported but not
enforced, so a new output can be added to the file before its numbers are known.
