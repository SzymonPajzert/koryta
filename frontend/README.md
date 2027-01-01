# NUXT server documentation

Look at the [Nuxt documentation](https://nuxt.com/docs/getting-started/introduction) to learn more.

## Setup

To start, run:

```bash
# set up
npm install
npm ci --prefix functions

# It initiates the emulators, seeds the data and creates an endpoint.
npm run dev:local
```

Then access Firebase emulated at hosting at `localhost:5002` and application at http://127.0.0.1:3000/

To start with production data:

```bash
# login to cloud
gcloud auth login

# pull data (remember to ask for permissions, otherwise 403)
npm run db:pull

# It initiates the emulators and the application
npm run dev:prod-data
```

To show a branch on the live pages, from another machine too:

```bash
npm run preview:prod-data          # ~2 minutes, then prints the ssh -L command
npm run preview:prod-data          # again after a change: a new build, same data
npm run preview:prod-data -- stop
```

It builds the site instead of running `nuxt dev`, and loads only the live pages
and what hangs on them, so a person's page opens in seconds rather than a
minute. Drafts, votes and reports are missing. The verdicts given on `/qa` are
there, so its list opens on what is new on the branch. Sign in as
`admin@koryta.pl` or, for the owner's own record, `szymon@koryta.local`, both
with `password123`.

## Testing

### Unit tests (Vitest)

```bash
npm run test:ci
```

### Playwright E2E tests

Playwright tests are the primary E2E test suite. They use the `webServer` config in
`playwright.config.ts` to automatically start emulators, seed data, and launch the dev server.

**CI mode** (seeded emulator data — used in GitHub Actions and `quick-check`):

```bash
npm run test:playwright:ci
```

**Local mode** (production-exported data — useful for testing with real data):

```bash
# First, pull production data if you haven't already
npm run db:pull

npm run test:playwright
```

**With an already-running dev server** (skips automatic server startup):

```bash
# Start your preferred dev environment in one terminal
npm run dev:local    # or: npm run dev:prod-data

# Run tests in another terminal — Playwright will reuse the existing server on :3000
npx playwright test
```

You can override which server command Playwright uses via the `PLAYWRIGHT_SERVER_COMMAND`
environment variable:

```bash
PLAYWRIGHT_SERVER_COMMAND="npm run dev:prod-data" npx playwright test
```

### Cypress E2E tests

```bash
npm run test:e2e        # run with seeded data
npm run test:e2e:prod   # run prod-specific tests
npm run test:e2e:open   # open Cypress UI
```

## Code quality

### Formatting

```bash
# format all files
npx prettier --write .

# check formatting without writing
npx prettier --check .
```

### Linting & duplication

```bash
# lint
npx eslint

# check code duplication in app/ and server/
npm run check:duplication
```

### Type checking

```bash
npm run typecheck

# scripts/, which nuxt typecheck leaves out
npm run typecheck:scripts
```

### Quick check (format + lint + types + tests)

```bash
# stops on first failure
npm run quick-check

# runs all checks regardless of failures
npm run quick-check:failsafe
```

## QA changelog

Every user visible change gets an entry in `shared/qa/items/`, one file per
entry named after its id, in the same commit as the change itself - unless all it does is what a report asked
for, which can be claimed in `shared/reportFixes.ts` instead (see below):

```bash
npm run qa:new -- person-places-map   # --area contributor|admin, default public
```

```ts
export default {
  id: "person-places-map", // never renamed or reused - stored verdicts point at it
  title: "Mapa miejsc osoby w panelu bocznym",
  description: "Co się zmieniło, w języku osoby korzystającej ze strony.",
  steps: ["Wejdź na /eksploruj/tabela", "Kliknij wiersz z osobą"],
  link: "/eksploruj/tabela", // optional
  area: "public", // public | contributor | admin
  fixes: ["Kx8V2mQpZrT4bN7cYh1A"], // optional - reports from /admin/opinie this answers
} satisfies QaItem;
```

There is no date or position on an entry. Which change is newest is when it
went live, which the server records per backend (`server/utils/qaReleases.ts`):
`/qa` and `/aktywnosc` both list entries in that order. `shared/qa.ts`
assembles `QA_ITEMS` from `shared/qa/items.ts`, a generated list of the files,
one line per entry sorted by id; if a merge conflicts there, run
`npm run qa:index`.

Logged in users work through that list at `/qa`: an entry they have not been
through shows up under "Do sprawdzenia" with its instructions open, and they
answer "Działa" or "Coś nie działa" with a note. Those verdicts live in the
`qaChecks` firestore collection, one document per entry and person
(`${itemId}_${userUid}`).

Verification is **per person**: somebody else's verdict never checks an entry
off for you - the value of the page is the second pair of eyes. What another
reader found is still shown on the card, and an entry they reported a problem
with is flagged, so you know what to look for before you start. „Nikt nie
sprawdził” narrows the list to the entries with no verdict from anybody.

A verdict worth telling the team about also goes out as an ordinary report -
the same `/api/feedback/create` the "Zgłoś" button posts to, so it reaches the
Slack channel and `/admin/opinie` with the entry and the verdict attached
(`FeedbackContext.qa`). "Worth telling" is `qaVerdictIsReportable`: a problem,
or anything somebody wrote out, but never a bare "działa" and never a re-save
of the verdict that was already there. The `qaChecks` document is written
first, so a Slack outage costs the report and never the tick.

When the change answers a report from `/admin/opinie`, put the report's id in
`fixes` - the part after `#fb-` in the Slack "Otwórz w panelu" link, or in the
link on the card's date. It is a claim, not a verdict. The report shows a
"Poprawka" chip for the newest entry naming it, coloured by everybody's current
verdict on that entry on `/qa` - any "Coś nie działa" makes it red, and only
that person changing their verdict clears it. Behind a click are the verdicts,
the reports written while checking any of the entries naming it, and the older
entries. When the chip is green and none of those reports is an open "Coś nie
działa", the card offers "Zamknij jako załatwione" - nothing closes a report by
itself. The joins live in `shared/feedbackFixes.ts`; ids that are not Firestore
auto-ids fail `tests/shared/qa.test.ts`.

A change that does what a report asked and no more needs no entry of its own:
the report already says what to check and where. Claim it with a line at the
top of `shared/reportFixes.ts`, in the same commit:

```ts
{
  change: "Okno edycji relacji ma pole „Uzyskano mandat” przy kandydaturze.",
  fixes: ["Qm4ZtR8vLp2XnB6cWy1D"], // as in an entry's `fixes`
  link: "/osoba/…", // optional - where to look, when not the report's own page
}
```

Only an admin checks those. For an admin, `/qa` opens on "Zgłoszenia do
zamknięcia": every open report the build claims to fix, by an entry or by one of
these lines, with the change written out under the message and "Zamknij jako
załatwione" in the row. A branch's claims can be checked on the branch, and a
rollout's on koryta.pl. `/admin/opinie` shows the same line on the report, and
the report's line carries the "czeka na sprawdzenie" icon until it is closed.
`tests/shared/reportFixes.test.ts` checks the ids and links.

## Blog

`/blog` holds short pieces on what the data says about the people on the site.
A post is a markdown file in `content/blog/`, and its file name is its url:
`content/blog/radni-w-spolkach.md` is `/blog/radni-w-spolkach`. Start from
`content/blog/wzor-wpisu.md`, which uses everything a post can (open
`/blog/wzor-wpisu` locally to see it drawn).

```mdc
---
title: "Ilu radnych zasiada w spółkach miejskich"
description: "Lead: shown under the title, on /blog and in link previews."
date: 2026-10-11
authors: [Szymon Pajzert]
tags: [spółki gminne] # optional
image: /blog/radni-w-spolkach/okladka.png # optional, the link preview's picture
draft: true # optional - see below
---

Text in markdown. Section headings start at `##`: the title is the page's `#`.
```

Pictures go under `public/blog/<slug>/` and are linked from `/blog/<slug>/…`.

**Embeds.** Besides markdown, a post can use these (the full list of what each
takes is `blogEmbeds` in `shared/blog.ts`):

```mdc
::stats
---
items:
  - label: Osoby w zarządach
    value: 5086
  - label: Odsetek potwierdzonych
    value: 4.8
    unit: "%"
---
::

::chart{title="Osoby według branży" source="KRS, październik 2026"}
---
categories: [Energetyka, Transport]
series:
  - name: Osoby
    data: [120, 64]
---
::

::composition{title="Skąd wiemy o powiązaniu"}
---
segments:
  - label: KRS
    value: 140
  - label: Listy wyborcze
    value: 72
---
::

::callout{title="Jak liczyliśmy"}
Any markdown.
::

:entity[Jan Kowalski]{id="1"} - a link to that page on the site
```

`::chart` also takes `type="line"`, `horizontal` (for long category names),
`stacked`, `subtitle` and `unit`; every chart has a table of its numbers behind
the toggle by its title. Series take the site's palette in a fixed order, so
there is no colour to pick, and a chart stops at eight series. `:entity` takes
the id at the end of the page's url; the link follows the page if it is renamed
or merged, and drops to plain text if the page is unpublished.

**A group of people.** A post written on the site (see below) can show the
people it is about, each with how many people are tied to them and the best of
those ties:

```mdc
::group{title="Posłowie, którzy głosowali za" source="Sejm RP, 3.12.2026"}
::
```

The group is the post's own `mentions` edges, set in the editor's „Grupa”
panel: one person at a time, or a pasted list, one person a line (the page's
address or id, then a tab, `;`, `,` or a space, and an optional label such as
„za”). `label="za"` shows only the people with that label. Ties are
`connection` edges; the best one is a current post at a public company, the
newest appointment first, else the newest post (decision on 2026-12-05).
Logged-out readers see only what is published; signed-in readers see drafts
too, marked „szkic”. People with no known tie are one line under the list. The
list is recomputed hourly for logged-out readers, and within five minutes of a
publish or a change to the group. A file cannot use `::group`: it has no group.

**Checking a post.** `tests/content/blogPosts.test.ts` holds every file to the
rules above - the front matter, the url, no raw html, only the embeds above and
only with the props they take - and names what is wrong:

```bash
npx vitest run tests/content
```

It runs in quick-check and CI, so a broken post does not get merged. Prettier
skips `content/blog/` (see `.prettierignore`): it reads the YAML inside an
embed as a list and rewrites it into something else.

**Drafts.** `draft: true` keeps a post off `/blog` and answers its url with a
404 in production. Local builds - `npm run dev:local`, the e2e and visual runs -
list and serve drafts, marked „szkic”. A draft is not secret: the repository is
public, and so is the build's content dump.

**Publishing** a file is merging it to `main` and rolling the site out.

**Posts written on the site.** A post can also live in the database (decision
on 2026-12-05): `/admin/blog` writes, previews, saves and publishes it, with no
deploy, for admins. It is an `article` node whose `blog` field holds the front
matter and whose `content` holds the markdown, served at `/blog/<slug>` like a
file (a file wins a clash of slugs). A save is held to the same rules as the
test above (`blogContentProblems` in `server/utils/blogMarkdown.ts`). A draft is
seen only in the editor, never on `/blog`, in a list or on the page of somebody
it names, whoever is signed in. The generic paths (the article form, the publish
button, mentions, tags, merges, the ingests) refuse a post node: change a post
in the editor. A post, live or not, is never a source: the pickers do not list
it, and a relation does not take it. `/api/blog` and a post are cached for five
minutes, so a publish reaches every server within that.

**How it is served.** Nuxt Content parses the files at build time. The pages
read them through `/api/blog` and `/api/blog/[slug]`, not with
`queryCollection` in the page: in the browser that downloads an 865 KB SQLite
WebAssembly build plus the whole collection, on every navigation that reaches a
post. The renderer is given the embeds as a map
(`app/utils/blogEmbeds.ts`) rather than resolving them by name, so a post
stored somewhere other than `content/` - written on the site by an author
without push access, say - renders with the same components, and
`validatePostBody` is the check that would stand between such a post and the
page.

## Scripts reference

| Script                        | Description                                             |
| ----------------------------- | ------------------------------------------------------- |
| `npm run dev:local`           | Start emulators, seed data, and run dev server          |
| `npm run dev:prod-data`       | Start emulators with production data and run dev server |
| `npm run dev:build`           | Build and preview with emulators                        |
| `npm run build`               | Production build                                        |
| `npm run generate`            | Static site generation                                  |
| `npm run preview`             | Preview production build                                |
| `npm run emulators`           | Start Firebase emulators only                           |
| `npm run emulators:prod-data` | Start Firebase emulators with production data           |
| `npm run seed`                | Seed the emulator database                              |
| `npm run db:pull`             | Pull production data locally                            |
| `npm run stop`                | Kill all dev-related ports                              |
| `npm run test:ci`             | Run unit tests (Vitest)                                 |
| `npm run test:e2e`            | Run Cypress e2e tests                                   |
| `npm run test:e2e:prod`       | Run Cypress prod e2e tests                              |
| `npm run test:e2e:open`       | Open Cypress UI                                         |
| `npm run test:visual`         | Run Playwright visual regression tests                  |
| `npm run test:visual:update`  | Update visual regression baselines                      |
| `npm run test:playwright`     | Run Playwright tests (production data)                  |
| `npm run test:playwright:ci`  | Run Playwright tests (seeded data, used in CI)          |
| `npm run quick-check`         | Format + lint + types + tests + Playwright              |

### Visual regression tests

Visual tests live in `tests/visual/` and use Playwright's `toHaveScreenshot()`.
Baselines are committed under `tests/visual/__screenshots__/` and are
OS-specific (the `linux` baselines are the source of truth, compared in CI on
every PR). After an intentional UI change, regenerate them on Linux with
`npm run test:visual:update` and commit the updated PNGs; on failure CI uploads
a `playwright-visual-report` artifact with the image diffs. A look that no
baseline shows yet - a dialog, a chip, what a signed-in reader sees - gets one
in the same branch (decision on 2026-12-23): `tests/visualCoverage.test.ts` only
asks that every page has a picture, not every state of it.

Visual tests run without the layout's chrome: the footer, the signed-in strip
and the „Zgłoś” button are gone, and the app bar is an empty band
(`tests/visual/chrome.ts`). The chrome is photographed by
`tests/visual/chrome.spec.ts`, and two full pages keep it (`chrome: true` in
`pages.spec.ts`), so a change to a menu or to the footer retakes those few
baselines rather than every one.

## Email notifications

The site writes to a contributor when a reviewer acts on something they
proposed. Nothing in this repo talks to an SMTP server: `notifyUser`
(`server/utils/notifications.ts`) appends a document to the `mail` collection,
and the Firebase **Trigger Email from Firestore** extension delivers it and
writes the result back onto the same document. Bounces and the SMTP
credentials are the extension's problem. A failed delivery is not: the
extension never tries one again (see Campaigns below).

- **What is sent** — `shared/notifications.ts` holds one entry per kind: the
  default, the label the profile page shows, and the copy. Adding a kind is a
  member of `notificationKinds`, an entry in `notificationDefaults` and
  `notificationLabels`, and a branch of `renderNotification`.
- **Who gets it** — `users/{uid}.notifications`, edited on `/profil`. Kinds
  about the user's own contributions default to on; an unverified email address
  is never written to, because anybody can register with anybody's address.
- **Locally** — the extension is not installed in the emulator, so the queue
  just fills up. Read it in the emulator UI under the `mail` collection to see
  exactly what production would have sent.

Installing the extension (once, per project):

```bash
firebase ext:install firebase/firestore-send-email --project koryta-pl
```

Answer its prompts with the collection this app writes to and the database the
rest of the app uses — they are not the defaults:

| Parameter                   | Value                                        |
| --------------------------- | -------------------------------------------- |
| Firestore Instance ID       | `koryta-pl` (**not** `(default)`)            |
| Firestore Instance Location | `europe-central2` — the functions run there  |
| Email documents collection  | `mail`                                       |
| Default FROM address        | an address on a domain with SPF and DKIM     |
| Default REPLY-TO address    | one somebody reads: campaigns invite replies |

The extension acts on documents as they are written, never on the ones already
there, so whatever queued up before it was installed stays unsent.

`firestore.rules` denies every client read and write on `mail`; the documents
pair an address with a message and only the admin SDK and the extension have
any business there.

### Campaigns

`/admin/mailing`, the owner's, writes one message and sends it to many
accounts: the pilot first, then everybody else. The rules are in
`shared/campaigns.ts`:

- **Who can get one** — an administrator, as a message to the team, unless they
  switched "Wiadomości dla zespołu" off on `/profil`; anybody else only if they
  switched the campaign's topic on, on `/profil` or in the question asked right
  after signing in (`components/mail/NewsletterQuestion.vue`). Confirmed
  addresses only, as for notifications. The server decides this again for each
  recipient before queueing: the page's checkboxes are a suggestion.
- **Once per person** - each message is `mail/campaign_<id>_<uid>`, written in
  a transaction, so sending a campaign again only reaches whoever has not had
  it. The exceptions are messages that never arrived. One whose delivery
  failed (`delivery.state` ERROR) is written afresh, with the campaign's
  current text, and counted as "requeued", since the extension never retries;
  one withdrawn before it went (below) is written afresh as a new one. One that
  went out, or still waits, is never written again. The owner's tests are
  `mail/campaignTest_<id>_<ms>`, "[Test]" in the subject.
- **In batches** - a send writes every message with `delivery.state` HELD,
  which the extension leaves alone. `releaseCampaignMail`
  (`functions/src/mail.ts`) runs every minute and sets the next ones to
  PENDING, which the extension sends (`shared/campaignPacing.ts`). The pilot's
  40 messages, written at once, got 29 through and 11 refused by Mailgun
  ("recipient limit (26) exceeded"), and the Free plan sends 100 a day for
  everything the site mails. So both limits count every message the extension
  has taken up, campaign or not, by its `delivery.startTime`: at most 20 within
  50 seconds, and campaign mail stops for the UTC day once 90 have gone. The
  other 10 are kept for the notifications, newsletter confirmations and test
  mails that come after, which are never held. The send answers how many wait
  and how many more go today.

  Cloud Functions are deployed by hand, and autopush runs the server from main
  against the same Firestore as koryta.pl. So once a change to this lands on
  main, every campaign sent from either site waits in `mail` until the
  function runs: nothing is lost, but nothing goes. Deploy it right after the
  merge, before anybody sends a campaign:

  ```bash
  firebase deploy --only functions:releaseCampaignMail --project koryta-pl
  ```

  Then check that it runs. The first command below prints `ACTIVE 1 1` (one
  instance, taking one request at a time); the second `state: ENABLED`, a
  `lastAttemptTime` under a minute old and no `status` code. While nothing is
  held the function logs nothing; once a send waits, the third shows
  `Campaign mail: released N` every minute until the queue is empty, and any
  error, such as the service account not being allowed to read users:

  ```bash
  gcloud functions describe releaseCampaignMail --region europe-west1 \
    --project koryta-pl \
    --format='value(state,serviceConfig.maxInstanceCount,serviceConfig.maxInstanceRequestConcurrency)'
  gcloud scheduler jobs describe firebase-schedule-releaseCampaignMail-europe-west1 \
    --location europe-west1 --project koryta-pl \
    --format='yaml(state,lastAttemptTime,status)'
  gcloud functions logs read releaseCampaignMail --region europe-west1 \
    --project koryta-pl --limit 20
  ```

- **Asked again** - a held message can wait for days, so right before it
  leaves `releaseCampaignMail` reads its reader afresh (the account, its
  `users/{uid}` switches, or the subscriber entry) and applies the send's own
  rules (`shared/campaignConsent.ts`, which the audience reads through too). A
  reader who left the topic or team mail, lost their account or its address,
  or stopped being an administrator in the meantime is not sent it: the
  message is marked WITHDRAWN, "Wycofano przed wysyłką" on the page, and
  counts toward nothing. Leaving through `/wypisz`, or a mail client's
  unsubscribe button, withdraws the reader's held mail at once; a switch
  turned off on `/profil` is a write from the browser, so it is the release
  that catches it. Since the function reads Firebase Authentication as well
  as Firestore, its service account needs `firebaseauth.users.get`, which
  Editor and Firebase Authentication Viewer both carry.
- **Leaving** — every message links to `/wypisz` with the reader's token
  (`mailTokens/{uid}`, server-only, made on the first send) and carries
  `List-Unsubscribe` and `List-Unsubscribe-Post` headers, so a mail client's own
  unsubscribe button works without opening the site (RFC 8058). The page asks
  before it acts, since mail scanners open every link.
- **What came of it** — the page reads back the extension's `delivery.state`
  per message, counts recipients seen on the site after their message was
  queued and who left through the campaign's link. Links into the site carry
  `utm_source=newsletter&utm_medium=email&utm_campaign=<id>`, so Plausible
  splits visits by campaign.

## Agent tools

Data in bulk comes from the daily export (`npm run db:pull`), never from
koryta.pl, which is opened only to check single pages (decision on 2026-12-23).
Speed is measured on autopush.koryta.pl, which reads the same paid database, so
nothing is counted there either.

autopush answers every page with a small one, „Wersja testowa koryta.pl”, until
its button is clicked, which sets a cookie for a year (decision on 2027-01-02,
`server/handlers/autopush-door.ts`). A program that does not send the cookie
reads, and times, the small page:

```bash
curl -b autopush=1 https://autopush.koryta.pl/osoba/<id>
```

```ts
// Playwright, before the first page.goto
await context.addCookies([
  { name: "autopush", value: "1", url: "https://autopush.koryta.pl" },
]);
```

`/api`, `/robots.txt`, scripts, styles, fonts and pictures need no cookie.
Everything else does: `_payload.json`, the share cards (`/_og`) and the sitemaps
too.

Claude sessions in this repo can read production data through an MCP server,
`scripts/mcp/server.ts`, which `/.mcp.json` registers as `koryta`. It has the
feedback queue from `/admin/opinie`:

- `feedback_queue` — open reports in the page's order (not yet in the queue,
  then the queue from the top), or the newest closed ones; one line each.
- `feedback_get` — whole reports by id or `#fb-<id>` link, with their place in
  the queue and what the claims in `shared/qa/items/` and `shared/reportFixes.ts`
  say.

It can only read. Reads go out as `firestore-reader@koryta-pl.iam.gserviceaccount.com`,
which holds `roles/datastore.viewer` and nothing else, and gcloud impersonates
it, so no key file exists. Every read names its fields, so reporters' `contact`,
user agents and uids never leave Firestore.

Once, as a project owner (Cloud Shell will do):

```bash
gcloud services enable iamcredentials.googleapis.com --project=koryta-pl
gcloud iam service-accounts create firestore-reader --project=koryta-pl \
  --display-name="Agents: read-only Firestore"
gcloud projects add-iam-policy-binding koryta-pl --condition=None \
  --member=serviceAccount:firestore-reader@koryta-pl.iam.gserviceaccount.com \
  --role=roles/datastore.viewer
gcloud iam service-accounts add-iam-policy-binding \
  firestore-reader@koryta-pl.iam.gserviceaccount.com --project=koryta-pl \
  --member=serviceAccount:dev-workflow@koryta-pl.iam.gserviceaccount.com \
  --role=roles/iam.serviceAccountTokenCreator
```

The last binding names whoever gcloud is logged in as on the machine the agents
run on. Claude Code asks before starting a server from `.mcp.json`; to approve
it for sessions that cannot ask, add to `~/.claude/settings.json`:

```json
"enabledMcpjsonServers": ["koryta"],
"permissions": { "allow": ["mcp__koryta"] }
```

With `FIRESTORE_EMULATOR_HOST` set the server reads that emulator instead.
Every answer says which database it came from.

### What the papers wrote

- `articles_search` - the press articles the crawl has read, by person or by
  words, answered with the text round each hit.

It reads one SQLite file on predator, `~/.cache/koryta/press-archive/archive.db`
(`KORYTA_PRESS_INDEX` names another), which `run.sh` beside it builds again
from the newest parsed backup of the crawl. The file holds whole articles, so
it stays on that disk; on another machine the tool says that it searched
nothing.

### The owner's task list

The same server keeps the owner's task list, `/admin/zadania`: what is left to
deploy, run, decide or build, and what has to happen before what
(`shared/tasks.ts`). An agent that leaves something behind - "deploy the
indexes once this merges" - adds it there instead of only to its notes:

- `tasks_list` — the page's lists: goals, ready for the owner, ready for an
  agent, blocked (with what each waits on), ideas, parked, closed - each most
  pressing first. `goal` narrows it to one goal and the tasks that lead to it,
  `priority` to the urgent (or high and urgent) ones.
- `task_get` — whole tasks by id or `#t-<id>` link, with their history and
  what they unblock.
- `task_add` — a new task, one step each, with the commands in its body and
  `dependsOn` for what has to happen first. An open task that looks like the
  same thing is shown instead of a duplicate being added.
- `task_update` — close, start or park a task, change what it waits on, raise
  its priority, or add a line to its history. A dependency that would close a
  loop is refused.

The answers come from a copy of the list up to a minute old, one per server,
so that a session's calls do not each read every task (`KORYTA_TASKS_TTL_MS`
shortens it; 0 reads every time). A change is judged on what its transaction
reads afresh: a new task or dependency against the whole list, anything else
against the task's own document and the decisions it may close.

A task of kind `goal` groups others: it depends on the tasks that lead to it,
so a task is put under a goal by adding it to the goal's `dependsOn`. The page
lists goals first, with how many of those tasks are closed, and filters by one.

A task or a goal can be `urgent` (harm that grows while it waits, or a
deadline days away) or `high` (a goal's critical path, or a deadline within
weeks). The level reaches everything it waits on, directly or through others,
while that is open: what holds up an urgent task is urgent too, and an urgent
or high goal lifts every task that leads to it. Parked tasks take a level but
pass none on. An agent has to give the evidence for raising a level (`note`,
or the body of a new task) and may not lower one the owner set. Each change is
logged in the task's history, and a document written back by code from before
priorities - which drops the field - gets its level back from there.

This is the one thing agents write to production, and it lives in its own
database, `agent-tasks`, so that the account they write as cannot touch the
site's data: `ops-writer` holds `roles/datastore.user` under an IAM condition
naming that database alone. It is also out of the nightly export. The page
reads the same documents through `/api/ops/tasks/*`, which only the `owner`
claim opens (`data/pipelines/src/set_auth_claims.py`); other administrators
get a 403.

Once, as a project owner:

```bash
gcloud firestore databases create --database=agent-tasks --project=koryta-pl \
  --location=europe-central2 --delete-protection
gcloud iam service-accounts create ops-writer --project=koryta-pl \
  --display-name="Agents: the owner's task list"
gcloud projects add-iam-policy-binding koryta-pl \
  --member=serviceAccount:ops-writer@koryta-pl.iam.gserviceaccount.com \
  --role=roles/datastore.user \
  --condition='expression=resource.name=="projects/koryta-pl/databases/agent-tasks",title=ops-only'
gcloud iam service-accounts add-iam-policy-binding \
  ops-writer@koryta-pl.iam.gserviceaccount.com --project=koryta-pl \
  --member=serviceAccount:dev-workflow@koryta-pl.iam.gserviceaccount.com \
  --role=roles/iam.serviceAccountTokenCreator
# From the repo root: rules that shut the browser out of `agent-tasks` entirely.
frontend/node_modules/.bin/firebase deploy --only firestore --config firebase.ops.json
# And the `owner` claim, with application default credentials:
(cd data/pipelines && uv run set_auth_claims)
```

`firebase.ops.json` is separate from `firebase.json` because the Firestore
emulator loads no rules at all once `firebase.json` names two databases.

To load a list of tasks - the harvest of open items from the agents' notes,
say - `scripts/ops/import-tasks.ts <file.json>` writes each task that is not
there yet, as `ops-writer`, or into the emulator when `FIRESTORE_EMULATOR_HOST`
is set. It never changes a task that exists.

The check of main (`.github/workflows/merge-check.yml`, on every push to main)
writes to each open task of kind `merge` how much of its branches is on main,
and closes the ones whose every branch is. The CI account
(`GCP_PIPELINES_SERVICE_ACCOUNT`) holds the same Token Creator binding on
`ops-writer` as `dev-workflow` above. To see what it would do, from a mirror
of the repository (`git clone --mirror ~/koryta/.git /tmp/repo.git`):
`npx tsx scripts/ops/merge-check.ts --repo /tmp/repo.git --dry-run`.

### How the jobs are doing

The jobs report their runs to the same database (`jobRuns`, `jobs`; see
`shared/jobs.ts`), and the same server reads them back for agents - a morning
check, say - the way `/admin/procesy` shows them to the owner:

- `jobs_status` — one line per job: its health as the page judges it
  (`jobHealth`), the page's reason, and its newest run. `job` lists one job's
  newest runs with their counters; `run` gives one run whole, errors included.

It reads as `ops-writer` and writes nothing. What the page reads outside that
database it leaves out and says so: the extension's captures (`articlePages`)
and the compressor and Firestore export, which the page watches through their
buckets.
