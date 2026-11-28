# Quality Assurance Rules

1. Good practices
   - Follow complete Nuxt UI guidelines from https://ui.nuxt.com/llms-full.txt
   - Always use `<script setup lang="ts">`.
   - Rely on Nuxt auto-imports; do not manually import Vue/Nuxt composables unless necessary.

1. **Design and Vuetify**:
   - The site's design decisions are in `.interface-design/system.md` at the
     repo root. Only Szymon's dated decisions go there; propose a new rule as a
     task instead of writing it in.
   - A UI change that waits for Szymon's OK goes to him as a round on the
     design board, and notes he left on a round are read from there. See
     `.claude/skills/design-feedback/SKILL.md`.
   - The Vuetify MCP server (`vuetify-mcp`), where it is installed, answers for
     Vuetify 4 unless told otherwise. Always pass the installed version
     (`npm ls vuetify`, 3.13.0 in October 2026). Its feature and install guides
     are v4 docs, and its vuetify0 and upgrade tools are for other projects.

1. **Self-Correction**: Before finishing the run perform the following steps:
   - `npm run quick-check` to identify any issues. If there are some, address them first.
   - After it passes run e2e tests using `npm run test:e2e`.

1. **Test time budget** (decisions on 2026-11-27 and 2026-11-28), next to
   the performance budgets of `server/db/CLAUDE.md`. Measured on a laptop
   and checked there only: CI runners are slower, and nothing in CI runs the
   check. Today's numbers are from a 12-thread laptop on Node 24.
   - budget: `npm test` (every vitest project, Postgres included) ≤ 60 s;
     today 51 s;
   - budget: `npm run typecheck:cached` (`vue-tsc` per tsconfig of `.nuxt/`,
     in parallel, incremental in `.cache/tsc`) and `npm run lint`, caches
     warm, ≤ 10 s; today 4.9 + 1.2 s. `npm run typecheck` (`nuxt
     typecheck`) stays the full check of quick-check and CI;
   - target: `npm run test:changed` (`vitest run --changed`) ≤ 10 s; today
     2.6 s with nothing changed, 14-17 s after a change to one file;
   - target: no test file over 5 s, split by subject before it gets there;
     today `declarationPublication.pg` at 5.3-5.8 s.

   `npm run test:budget` measures all four, fails on a budget and lists the
   targets missed. A test never sleeps through real time: fake timers, or
   the wait made short for the test (as `app/utils/searchTiming.ts`).
   Coverage only on request: `npm run test:coverage`.

   The projects (`vitest.config.ts`): `unit` (Node, no Nuxt app: `shared`,
   `utils`, `scripts`, `server` without a database), `dom` (happy-dom
   without Nuxt, for code that uses no Nuxt runtime and tests that stub
   none: a listed file, each with its reason in the PR), `nuxt` (components,
   pages, composables, layouts, middleware, plugins) and `pg`
   (`*.pg.test.ts`). `npx vitest run --project unit` is the quickest loop.
   The `pg` project starts the container `koryta-test-pg` itself (tmpfs, no
   fsync; reused while it runs, `npm run test:pg:down` removes it), migrates
   once into a template database and gives every file a clone.
   `PG_TEST_DATABASE_URL` points it at another server instead.

1. **Changelog for QA**:
   Every change a user can see gets an entry in `shared/qa/items/`, in the
   same commit as the change: `npm run qa:new -- <id>` creates its file and
   adds it to `shared/qa/items.ts`. Entries carry no date and no position:
   `/qa` lists them by when each went live, as `/aktywnosc` does. A conflict in
   `shared/qa/items.ts` is resolved with `npm run qa:index`. The entry says what changed and what to click to see it - `/qa` is where contributors work through that list and report
   what is broken, each on their own (one person's verdict does not check the
   entry off for anybody else). An `id` is never renamed or reused: it is what
   somebody's stored verdict points at, and what a report written there links
   back to - a verdict with anything written on it is forwarded to Slack and
   `/admin/opinie` like any other piece of feedback. If the change answers a
   report from `/admin/opinie`, list the report's id in the entry's `fixes`:
   the report then shows the entry and what its checkers found. A change that
   does what a report asked and no more can skip the entry: claim the report
   with a line at the top of `shared/reportFixes.ts` instead - what changed,
   the report's id, and where to look if not the report's own page. An admin
   checks those on `/qa`, so a fix that claims nothing never reaches anyone.

1. **Domain Knowledge**:
   - Before changing anything that lists a node's relations, read
     `.claude/skills/relation-surfaces/SKILL.md`. There are five such surfaces sharing
     three helpers, and `/eksploruj/nowe` and `/eksploruj/tabela` are kept in
     parity on purpose - a capability added to one belongs on the other, in its
     own shape.

1. **Performance budgets** (`tests/perf/budgets.json`, `npm run test:perf`):
   At x1 every step of the golden scenario is within budget (measured on
   2026-11-28; on 2 vCPU one cold first request, written down as `x1/A`). The
   steps over budget at x10 and x50 are written down per run under
   `exceptions` (`x10/B`, `x10/A`, `x50/A`), each with what was measured and
   why; pass the run's `--at <scale>/<config>`. An exception is an open item,
   not a new budget: drop it once a run no longer needs it (`test:perf` names
   those), and never add one to let a new breach pass. Details in
   `server/db/CLAUDE.md`.

1. **Data migrations** (`scripts/migrate/`):
   A migration that has run against production, and whose dry run against a
   later export reports nothing left to change, moves to
   `scripts/migrate/archive/`. Every migration ends its dry run with
   `reportRemaining(...)` from `scripts/migrate/remaining.ts` - the counts of
   what it would still write - so that `devns npm run check:archived-migrations`
   (after `npm run db:pull`) can confirm each archived one still reports zero.
   A count there is a finding, not noise: something writes the old shape again.
   Details in `scripts/migrate/README.md`.
