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
   - A change to how something looks ships with its picture: a baseline in
     `tests/visual/` that shows the new look, in the same branch (decision on
     2026-12-23). No test checks this.
   - The Vuetify MCP server (`vuetify-mcp`), where it is installed, answers for
     Vuetify 4 unless told otherwise. Always pass the installed version
     (`npm ls vuetify`, 3.13.0 in October 2026). Its feature and install guides
     are v4 docs, and its vuetify0 and upgrade tools are for other projects.

1. **Showing a branch**: when Szymon wants to open the site on his laptop, run
   `npm run preview:prod-data` and give him the `ssh` command it prints. It takes
   about two minutes. Run it again after a change, and with `-- stop` when he is
   done: it holds one of the two `devns` slots.

1. **Self-Correction**: Before finishing the run perform the following steps:
   - `npm run quick-check` to identify any issues. If there are some, address them first.
   - After it passes run e2e tests using `npm run test:e2e`.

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

1. **Data migrations** (`scripts/migrate/`):
   A migration that has run against production, and whose dry run against a
   later export reports nothing left to change, moves to
   `scripts/migrate/archive/`. Every migration ends its dry run with
   `reportRemaining(...)` from `scripts/migrate/remaining.ts` - the counts of
   what it would still write - so that `devns npm run check:archived-migrations`
   (after `npm run db:pull`) can confirm each archived one still reports zero.
   A count there is a finding, not noise: something writes the old shape again.
   Details in `scripts/migrate/README.md`.
