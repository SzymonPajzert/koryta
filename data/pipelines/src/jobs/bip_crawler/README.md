# BIP crawler job

`jobs/bip_crawler` harvests documents from the official gov.pl BIP registry
(~9.7k hosts) into local `tar.gz` bundles. Pure crawler: it stores files, it
does not parse them (the `BipUrlsClassified` / `BipDocumentsParsed` pipelines do
that).

## Setup

The `bip_*` tables are created automatically on the first run; no manual
`schema.sql` step. The Postgres connection comes from the same env vars as the
article crawler (`POSTGRES_HOST`, `POSTGRES_DB`, `POSTGRES_USER`,
`POSTGRES_PASSWORD`, `POSTGRES_PORT`).

Run it as the installed script, or as a module:

```bash
koryta_scrape_bip <command> [options]
python -m jobs.bip_crawler <command> [options]
```

## Commands

### `crawl`

On an empty `bip_hosts` it first ingests the gov.pl registry, then claims URLs
and harvests documents host by host.

```bash
koryta_scrape_bip crawl \
  [--out PATH] [--workers N] [--max-active-hosts N] [--hosts N] \
  [--freshness 7d|12h] [--max-pages N] [--max-docs N] [--depth N] \
  [--rate SECONDS] [--no-repair] [--no-registry] [--refresh-registry] \
  [--xml-cache PATH]
```

- `--out` (default `bip_crawl_out`) — bundle tree.
- `--workers` — concurrent fetchers (default 8).
- `--max-active-hosts` — hosts in flight at once (default 50).
- `--hosts` — cap hosts this run.
- `--freshness` — re-crawl `ok` hosts older than this (e.g. `7d`, `12h`).
- `--max-pages` / `--max-docs` — per-host caps; a capped host is marked
  `partial`, so a later pass picks it up again.
- `--depth` — link depth from each seed (default 4).
- `--rate` — seconds between hits on one host (default 1.0).
- `--max-minutes` — stop gracefully after this many minutes; exits 75 when work
  remains (useful when a caller gives the crawl a budget).
- Registry bootstrap: runs automatically when `bip_hosts` is empty; the XML is
  cached (`--xml-cache`), reused unless `--refresh-registry`, and can be skipped
  with `--no-registry`.
- On start it re-wraps every stale `.part` bundle left by a killed run
  (`--no-repair` to skip); a single crawler per `--out` is assumed.

Politeness: robots.txt is fetched per host (404 = allow; an error status or an
unreachable host denies). The crawl is BFS-ordered (by depth); a seed that
redirects to another host is followed there once, after which only links on that
host are kept.

### `repair`

Recover `.part` bundles from a killed run without re-downloading: re-wrap the
truncated `tar.gz` under its final name and prune `bip_docs` rows whose member
did not survive. `crawl` runs this automatically at startup; the command is for
running it by hand.

```bash
koryta_scrape_bip repair [--out PATH] [--older-than-minutes N] [--keep-missing]
```

`--older-than-minutes` (default 10) leaves bundles a live crawl may still be
writing untouched.

### `crawl --people-of-interest`

Instead of the blind crawl, looks up the oświadczenia majątkowe of the people in
`BipPeopleOfInterest` (one row per won local candidacy since 2014, read as the
KRS jobs read `ScrapeRejestrIO`), unit by unit. Meant for predator, by hand, not
the nightly: it is a long one-off with its own CPU budget.

```bash
koryta_scrape_bip crawl --people-of-interest --poi-max-priority 1 --max-minutes 120
koryta_scrape_bip crawl --people-of-interest              # everyone still pending
```

- The list is read as it is on disk, else as the night left it in the shared
  cache, and built from its inputs only when neither has it. A list on disk is
  never rebuilt, nor PeopleMerged under it (`PINNED` in `people.py`); to take
  the night's newer one, delete `versioned/bip_people_of_interest` first.
- Where a unit's search starts (`scrapers/bip/units.py`): the office's BIP from
  the gov.pl registry, else the office's website from the dane.gov.pl catalogue
  of public bodies and the "BIP" link on it. The registry has an office for only
  905 of 2,479 gminas; with the catalogue 2,335 of the 2,418 units on the 10-29
  list have a start.
- `unit_starts.csv` holds checked BIP addresses for units whose start is
  missing or dead in both lists; a row's declarations page and BIP replace
  what the lists had.
- Each unit's walk reads `--pages-per-candidacy` (15) pages for each of its
  candidacies, at least `--unit-pages` (150) and at most `--max-unit-pages`
  (1000), best first towards "oświadczenia majątkowe" and the seekers' own
  council or office (`scrapers/bip/people.py` `link_score`, `office_terms`), and
  stays under its own path on shared platforms (bip.malopolska.pl,
  samorzad.gov.pl). A big BIP files thousands of declarations beside the
  council's: with 150 pages bip.warszawa.pl gave none of 96 councillors.
- Before walking, the declaration URLs already known for the unit's hosts seed
  it: the BIP's sitemaps (robots.txt `Sitemap:`, else `/sitemap.xml`;
  `--no-sitemaps` skips them) and `--known-urls`, newline-delimited JSON rows
  with a `url` (and a `category`), such as the blind crawl's
  `BipUrlsClassified`. Their pages go first; their files count when the address
  names a seeker.
- Madkom's BIPs (bip.malopolska.pl's offices, and single-office hosts on its
  React app: bip.gminaolawa.pl, *.nv.pl) are read through the JSON API their
  pages are drawn from (`madkom.py`): the office's menu, a section's articles,
  an article and its files, one or two calls a page and drawn as an HTML page
  the walk reads as any other. A host counts as Madkom's when its first page is
  the app's shell and the API answers for its office. Articles and files that
  robots.txt hides by the app's own addresses (`<office>,a,<id>,artykul.html`,
  `e,pobierz,get.html?id=<id>`) are left out, and an API robots.txt closes is
  not read around by rendering.
- Gdynia's BIP, its own React app "um-bip" (bip.um.gdynia.pl), is read the same
  way through the API its `/js/config.js` names (`umbip.py`): the main page as
  its menu shows it, two levels deep; a category's subcategories and posts; a
  declarations post as a table, a row a declarant (name, position, files). A
  host counts as um-bip when its first page is the app's shell and config.js
  names the API. Every row names its declarant, so a file there that names no
  seeker is somebody else's, never a declaration that names nobody.
- Warsaw's declarations (bip.warszawa.pl: the city's, 18 district councils',
  the boards' and the staff's, 22,125 behind one search page whose pages past
  the first a script draws) are asked for by GET, each seeker's surname within
  the district or kind of filer the page's address keeps to (`liferay.py`);
  each district's row in `unit_starts.csv` gives that address.
- TYPO3's declarations app (EdgeFinancialDisclosure: Łódź files ~2,600 people
  there, 20 a page in alphabetical order) is searched for each seeker: on the
  app's list page the walk fills its GET form with the longest part of the
  seeker's surname as the list spells it (`edge.py`) and opens the people the
  answer lists.
- Other pages a script draws (next to no links and a `<script>`) are rendered
  in headless Chromium, `--render-workers` (2) at once, pictures and styles
  skipped, one turn of the host's rate for every request a render makes there
  (`render.py`). Needs the `render` dependency group and its browser
  (`.venv/bin/playwright install chromium`); without it, or with `--no-render`,
  they are read as their HTML.
- robots.txt directives run together on one line (bip.malopolska.pl's 18,000
  Disallow lines sat on its User-agent line, so no parser applied them) are
  split onto their own lines before parsing (`stores/web.py` `robots_lines`).
- Certificates verify against curl's roots plus Mozilla's published
  intermediates (`stores/tls.py`, kept at `--ca-bundle`, rebuilt weekly), so a
  server that leaves its intermediate out still verifies, as in a browser.
- A link counts for a person when it names them: its label or address first,
  then its table row or list item, then the heading over it, then the page's
  title (`scrapers/bip/people.py` `candidates`); a narrower part that names
  somebody else ends the search, and so does a file called by somebody else's
  name ("nowak_jan_2025.pdf", "NowakJan.pdf"). Names match as stems with Polish
  endings ("Nowaka" is Nowak, "Nowakowski" is not); a surname beside another
  first name, or another initial, is another person's; when some of a person's
  links carry the first name too, only those count. Pages are read in the
  charset they declare. At most `--per-person` (3) files are downloaded per
  candidacy, into the same bundles and `bip_docs` as the blind crawl's; a file
  the walk reached through a link it took for a page is not fetched twice.
- A declarations page's files that name nobody (one file for the whole council)
  go to the people nothing named, at most three, when they say "majątkowe" and
  are not blank forms (a Word file counts as one), nor on a page whose
  "Imię"/"Nazwisko" fields name somebody nobody seeks (one filer's page:
  Warsaw's "Pobierz" files), nor a list of the people obliged to file ("Lista
  osób zobowiązanych do składania oświadczeń majątkowych").
- Every candidacy ends the run `found` (a file a link names them in came down),
  `unconfirmed` (only files that name nobody came down: the OCR step has to
  find the person in them), or `not_found` with a reason: `no_seed`,
  `unreachable`, `robots`, `no_declarations`, `not_listed`, `download_failed`,
  `timeout` (the run's time ran out), `budget` (the unit's own
  `--max-unit-minutes`, 30, ran out; not retried by default), `throttled` (the
  BIP kept answering 429 or 503, each page asked three times 30 s apart, and
  pages went unread), `refused` (the BIP answers the crawler with a refusal
  dressed as a page, such as SYSTEMDOBIP.PL's "Zbyt dużo jednoczesnych
  połączeń"; not retried by default), `error`. Tables `bip_poi`, `bip_poi_docs` and `bip_units`
  (`stores/bip_people.py`) hold that. A later run searches the pending ones and
  the `--poi-retry` reasons (default `unreachable,error,timeout,no_seed,throttled`; add
  `unconfirmed` or any other), with `--poi-retry-before` only those last searched
  before a time (the ones an older walk settled: `--poi-retry
  no_declarations,not_listed,robots --poi-retry-before 2026-10-30T05:43Z`);
  `--poi-refresh` searches everybody; `--poi-units 141104,240702` (or
  `@FILE`, one a line) keeps a run to those units. A search that finds nothing never undoes
  an earlier find or an earlier downloaded file.
- The run ends with this run's outcomes, every candidacy's, and both per election
  year: 2014-only candidacies are past BIP's six years more often than not, and the
  per-year counts are where that shows.
- `--poi-max-priority`: 0 draft pages without a birth date, 1 drafts with one,
  2 people not on the site yet, 3 published pages (verified already, so last). `--poi-limit` caps the
  candidacies, `--max-minutes` the run (walks stop at it, units not started stay
  pending; exit 75), `--workers` the units searched at once (at most
  `--max-per-host`, 1, on one start host: they share its rate; and at most
  `--max-per-server`, 2, on one server, the address the start hosts resolve to:
  a hosting platform serves dozens of BIPs under their own names), `--rate` the
  seconds between hits on one host, from the first one (no burst). A server in
  `pace.py`'s table is asked once in its own interval, whichever of its hosts a
  request is for: ZETO Lublin's e-zeto (185.182.96.228) answers 403 to a client
  asking about once a second, and gets 15 s.
- ZETO Lublin's e-zeto BIPs (`ezeto.py`) offer a list's further pages as form
  buttons, read as links to them, and spell one page many ways, which
  `normalize_url` gives one address: the query encoded whole, as the server
  answers a pager's page only. A list that names a document in its heading
  alone, its link saying "przejdź do dokumentu", has that link read under the
  document's name when the name says it is a seeker's declaration. On its
  pages a seeker's full name adds 12 to a link's score, elsewhere 3: its left
  menu's declarations tree outscored a councillor's own page.
- One crawler per `--out`: the startup repair re-wraps every `.part` bundle
  there, so a second run on the same directory refuses to start
  (`.crawl.lock`).

### `walk`, `page` and `files`: a change tried before a chunk takes it

`walk` searches a few units as a chunk would, with the code of the checkout it
runs from, and keeps nothing (`walk.py`): no Postgres, no shared cache, its
files in a scratch folder unless `--out` keeps them. `page` reads one page as
a unit's walk would, and `files` opens what a walk kept (`inspect.py`). All
three ask the hosts as a chunk does: identity, robots.txt and its exceptions,
the rate.

```bash
koryta_scrape_bip walk 021203 --list people.jsonl --max-unit-minutes 6
koryta_scrape_bip walk 021203 --start https://bip.lwowekslaski.pl/   # a unit_starts.csv row
koryta_scrape_bip walk 021203 --trace           # a line a page read, and a line a refusal
koryta_scrape_bip walk 160302 --as-browser bip.x.pl --pass-robots bip.y.pl
koryta_scrape_bip walk 021203 --out /tmp/w --json /tmp/w/report.json
koryta_scrape_bip files /tmp/w/report.json      # whose declaration each credited file is
koryta_scrape_bip page https://bip.x.pl/oswiadczenia --unit 021203 --led --grep kowalsk
```

- `--trace` prints each page read (its number, depth, whether a link saying
  declarations led there, the candidates it gave, the declaration pages so
  far) and each answer that kept something from the walk: robots.txt, a host
  that did not answer for it, a refusal, "not now" (429, 503: the host
  paused), any other error status.
- `--start`/`--declarations`, `--as-browser HOST|IP`, `--pass-robots HOST` and
  `--pass-robots-files HOST` try a row of `unit_starts.csv`, an entry of
  `identity.py` (a host, or every host on a server address) and one of
  `robots_exceptions.py` (`SITES`, `FILES`) for that walk alone, before it goes
  in the file. They are for the entries Szymon's rules allow (11-01: a BIP that
  keeps public declarations from the crawler's own User-Agent; 11-02: robots.txt
  that forbids the files open pages link, or admits search engines alone), never
  to get past a bot check.
- `files` reads the report of a walk run with `--out` and `--json`: for each
  credited file that came down, its kind and pages, the declarant its text
  layer names on the form's first lines (as `bip_declarations` reads it) and
  whether that is the seeker, and for a scan a picture of page 1's top, beside
  a copy of the file in `OUT/files`. A credited file is only good when it is
  the seeker's asset declaration: a walk of Lwówek credited "rodo.pdf", a
  data-protection notice, to three councillors (11-13).
- `page URL --unit U` prints the page's title, each link with its row, heading
  and menu path, what the walk does with it (follows it at a score, a file, or
  leaves it), whom each file credits, and what the download would take for
  each of the unit's candidacies, or why nothing: "why did this page not
  credit X" in one call. `--led` reads it as a page a declarations link led
  to, `--render` draws it in Chromium where the walk would.

### `hand-back`: a walk run on somebody else's machine

A team member can walk units from their own network and give what they find
back. With the repository cloned and `uv sync --group render` run in
`data/pipelines`, they sign in once with `gcloud auth application-default
login`, walk the units off the list they were given, and hand the walk back:

```bash
koryta_scrape_bip walk 021203 --list people.jsonl --out ~/walk --json ~/walk/report.json
koryta_scrape_bip hand-back ~/walk/report.json --from anna --dry-run   # count; upload nothing
koryta_scrape_bip hand-back ~/walk/report.json --from anna
```

It uploads the report and the bundles with the files the report credits
somebody with to `jobs/bip_crawler/walks/anna/<UTC stamp>/` in the shared
cache, the report last. These are asset declarations, public by law and full of
personal data: no other way, and `~/walk` is deleted afterwards.

The project owner lets the person add files there, once. They can neither read
nor replace anything:

```bash
gcloud storage buckets add-iam-policy-binding gs://koryta-pl-sharedcache \
  --member=user:ADDRESS --role=roles/storage.objectCreator \
  --condition='title=bip-walks,expression=resource.name.startsWith("projects/_/buckets/koryta-pl-sharedcache/objects/jobs/bip_crawler/walks/")'
```

Once the walk is imported, the owner empties the folder, as the agents' account
cannot delete:

```bash
gcloud storage rm -r gs://koryta-pl-sharedcache/jobs/bip_crawler/walks/anna/
```

### `found`

Write the candidacies the people mode found a declaration for (status found,
never unconfirmed) to the shared cache, as
`jobs/bip_crawler/found/date=<UTC day>/<UTC stamp>.jsonl.gz`: key, priority,
docs, koryta and rejestr.io ids, no name or birth date. The night's people step
reads the newest one for its declaration groups (`--priority-group
oswiadczenia-szkice:N`, `oswiadczenia-bez-strony:N`), so run it after a chunk,
before 04:30.

```bash
koryta_scrape_bip found --dry-run   # count; write nothing
koryta_scrape_bip found
```

### `state` and `problems`

The people mode's state, for whoever has no access to its Postgres on predator:
`state` writes a part to the shared cache,
`jobs/bip_crawler/state/date=<UTC day>/<UTC stamp>.jsonl.gz`, with a line a
unit (its walk, its candidacies' outcomes, how its start addresses answered)
and a line a candidacy (key, unit, outcome; no name or birth date). Before
writing it asks the starts of each unit nobody was found in whose walk did not
get in (or read two pages at most), once as the crawler and once as a browser,
and keeps the answers in `bip_unit_probes`. Each such unit gets a kind:
`no_answer` (neither agent got an answer from predator), `refused` (both 403 or
5xx), `app_shell` (the page is drawn by a script), `browser_only` (a browser
got in: a candidate for `identity.HOSTS`), `robots`, `no_address` or `open`.

`problems` lists the stuck units from the newest part, by kind; it needs only
read access to the shared cache. `problems --missing` lists every unit with
candidacies the crawl did not find, even where others were found, with the
reasons they ended with: what is still missing, and why, without the crawl's
Postgres.

```bash
koryta_scrape_bip state                  # probe, then write (run_chunk.sh does)
koryta_scrape_bip state --no-probe       # write with the probes on record
koryta_scrape_bip state --dry-run        # probe and count; write nothing
koryta_scrape_bip problems               # no_answer, refused, app_shell, browser_only
koryta_scrape_bip problems --kind no_answer --csv blocked.csv
koryta_scrape_bip problems --part state.jsonl.gz   # a part on disk
koryta_scrape_bip problems --missing --csv missing.csv
koryta_scrape_bip problems --missing --reason unreachable,timeout,budget,download_failed
```

### `backup`

The crawl's Postgres (every candidacy's outcome, whose each downloaded file
is, the cut's crops, what the upload sent the site) and the list of the files
it downloaded, to the shared cache, only when asked: by hand, or after a chunk
with `run_chunk.sh ... --backup`. The files themselves stay on predator's disk.
One write-once folder a run, `jobs/bip_crawler/backup/date=<UTC day>/<UTC
stamp>Z/`: `bip.dump`, a `pg_dump --format=custom` of every `bip_*` table
(~1.1 GB, mostly the crops), and `downloaded.jsonl.gz`, a line a downloaded
file (sha256, address, size, bundle) with the candidacy keys it was credited
to. The dump is made in the crawl's folder (`--out`), not in /tmp, and needs
`pg_dump` of the server's version.

```bash
koryta_scrape_bip backup --dry-run   # tables, sizes, files; write nothing
koryta_scrape_bip backup
pg_restore --no-owner --dbname=<empty db> bip.dump   # to bring it back
```

### `reset`

Make candidacies pending again, so the next chunk searches them: when a fix
takes back what the crawl credited them (11-13: a menu's files stored as a
councillor's declarations). It deletes their `bip_poi` and `bip_poi_docs` rows
in one transaction, nothing else (the files stay in `bip_docs` and their
bundles), each row first written to `--backup`, a new JSON file flushed to disk
before anything goes. It refuses while a crawl holds the crawl's folder
(`--out`, `$BIP_CRAWL_OUT`; its `.crawl.lock`), and holds it until done: run it
between chunks.

```bash
koryta_scrape_bip reset @unfound-keys.txt --dry-run     # count; delete nothing
koryta_scrape_bip reset @unfound-keys.txt --backup reset-2026-11-13.json
```

### `sent`

What the declarations upload sent the site from the files stored for some
candidacies: every extract of them in `bip_decl_sent` (a crop of a page, or a
file that gave none), with the name read on the crop. Run it before a `reset`,
while `bip_poi_docs` still holds the files: the extracts of files a fix takes
back are for Szymon to withdraw. It reads the crawl's Postgres and writes
nothing there.

```bash
koryta_scrape_bip sent @unfound-keys.txt                       # count and list
koryta_scrape_bip sent @unfound-keys.txt --csv withdraw-2026-11-13.csv
```

### On predator: `run_chunk.sh`

The people mode runs in chunks from `run_chunk.sh` beside this file: a crawl
of `--max-minutes` (95), the found list and the state after it, and a stop when / falls under
5 GB free. It brings the crawl's Postgres (`BIP_POSTGRES_ENV`), its directory
(`BIP_CRAWL_OUT`, `~/.cache/koryta/bip-people-crawl`: bundles, registry, CA
bundle, `runs/` logs) and `--known-urls` (`BIP_KNOWN_URLS`), and runs the code
of the checkout it sits in.

```bash
run_chunk.sh                       # 95 minutes, 20 units at once
run_chunk.sh 95 20 --poi-retry unreachable --poi-retry-before 2026-11-02T08:00Z
run_chunk.sh 95 20 --backup        # and `backup` once the chunk is over
```

### `stats`

Print queue counters and the last-hour throughput.

```bash
koryta_scrape_bip stats
```

## Storage layout

```
bip_crawl_out/
  hostname=<host>/crawl=<crawl_id>/uid_<n>.tar.gz   # documents + index.txt
```

Each bundle holds the fetched files plus `index.txt` listing members. Each
document is deduplicated by `sha256`, so the same file reached from several
URLs is stored once. `bip_urls.discovered_from` and `bip_docs.chain` record the
link that led to each URL/document.

A run killed without a chance to flush (SIGKILL/power loss) leaves `.part`
bundles; graceful SIGINT/SIGTERM flushes and closes them. Stale `.part` bundles
are re-wrapped automatically on the next `crawl` start (or by `repair`).
