import { isListedSource } from "./articleListing";
import {
  isBlogPostNode,
  pageIsPublic,
  type NodeRevisions,
  type NodeType,
} from "./model";
import { isSmallStake } from "./ownership";
import { regionHasContent } from "./regionPage";
import { normalizeUpdateTime } from "./revisions";

/** When a page last said something different, and how the sitemap says so.
 *
 * `<lastmod>` is a hint about when a crawler should come back, and the one way
 * to lose it is to move it when nothing changed: Google stops trusting the
 * field for a whole site once it spot-checks a moved date against unmoved
 * content, after which a page that genuinely changed gets no benefit from it
 * either. So the value here is only ever an instant something recorded - never
 * `new Date()` at render time, never a build stamp - and only ever one a reader
 * could have noticed.
 *
 * A page is not only its own document. A person's page is mostly the relations
 * hanging off it, and publishing an employment changes what both ends of it say
 * while writing neither node: `publishEdgeInBatch` updates the edge and files
 * an audit row, and `functions/src/edges.ts` then marks only the edge's
 * *source* dirty for `stats.edges`. Measured against the export of 2026-09-18,
 * 4,761 of the 6,802 pages in the sitemap - 70%, nearly all of them companies -
 * are only ever an edge's `target`, so nothing on the site writes to them at
 * all when a relation appears on them. `content_changed_at` is what closes
 * that gap; this module is the pair of it that reads the answer back.
 */

/** Node types whose entity page renders a page of its own.
 *
 * `region` was absent until December 2026, while its page was the table filtered
 * to it. Of the 2,894 there are, `inSitemap` lists those with something to
 * show.
 *
 * `place` was absent for the same reason until 2026-08-26, when companies got
 * their page back, and then stayed absent because putting the URLs in was a
 * decision nobody had taken. The Search Console export of 2026-09-10 took it:
 * over the preceding three months 554 `/instytucja/` URLs drew 4,903
 * impressions - 42% of the site's total, more than person and article pages
 * together - entirely on Google's own discovery, with no sitemap entry behind
 * any of them. Whatever share of the other ~3,860 published companies would
 * rank the same way was being left on the table.
 */
export const SITEMAP_NODE_TYPES: readonly NodeType[] = [
  "person",
  "article",
  "place",
  "region",
];

/** Whether a node's page is in the sitemap: a live page of one of those types,
 * with a name to make its url from, and not an article whose source is a
 * social network (`isListedSource`, which also marks such a page noindex) nor
 * a region with nothing on it (`regionHasContent`, likewise). The pages a
 * change to the whole site is dated on (scripts/migrate/stamp-site-changes.ts)
 * are these too.
 *
 * Not a blog post written on the site: its /artykul/ url only redirects, and
 * the blog's own sitemap lists it at /blog/<slug>. */
export function inSitemap(node: {
  type?: unknown;
  name?: unknown;
  published?: unknown;
  deleted?: unknown;
  sourceURL?: unknown;
  blog?: unknown;
  stats?: unknown;
}): node is { type: NodeType; name: string } {
  return (
    pageIsPublic(node) &&
    typeof node.name === "string" &&
    node.name.length > 0 &&
    (SITEMAP_NODE_TYPES as readonly unknown[]).includes(node.type) &&
    isListedSource(node) &&
    !isBlogPostNode(node) &&
    (node.type !== "region" || regionHasContent(node))
  );
}

/** The field, on a node document.
 *
 * ISO 8601 UTC, a string rather than a `Timestamp`, and not for symmetry with
 * `AuditEntry.at` alone: this value is read back through a cached handler whose
 * stored answer is JSON, and a `Timestamp` that has been through JSON is
 * `{_seconds, _nanoseconds}`. @nuxtjs/sitemap's `normaliseDate` takes the
 * string branch or calls `getUTCFullYear` on whatever it was handed, so a map
 * there is an uncaught `TypeError` - and it is raised while building the
 * urlset, so one such value 500s the whole of /sitemap.xml rather than dropping
 * one entry. A string it either accepts or discards, entry intact.
 *
 * A constant rather than a literal because three unrelated files write it -
 * /api/nodes/publish, the edge trigger and the backfill - and the rules about
 * what may move it live here, in `sitemapLastmod`. */
export const CONTENT_CHANGED_AT = "content_changed_at";

/** How far ahead of the reader's own clock a stored date may be and still be
 * believed. Two containers a second apart is ordinary; a year is a bad write,
 * and Google discards a future `lastmod` outright, so past this the field is
 * left out rather than clamped into a claim of freshness the page has not
 * earned. */
const CLOCK_SKEW_ALLOWANCE_MS = 60_000;

function instant(value: unknown): number | undefined {
  // `normalizeUpdateTime` already knows the three shapes a Firestore instant
  // arrives in - the class, the JSON husk of it, and an ISO string somebody
  // already converted - so this does not need a fourth parser of its own.
  const iso = normalizeUpdateTime(value);
  if (iso === null) return undefined;
  const parsed = Date.parse(iso);
  return Number.isNaN(parsed) ? undefined : parsed;
}

/** The `<lastmod>` for one page, or nothing to leave the element out.
 *
 * The newer of two recorded instants:
 *
 * 1. `content_changed_at` - the page went live, came down, a relation at
 *    either end of it was published, hidden or edited while live, a post on
 *    a company's board started, ended or changed (`pagesChangedByEdgeWrite`),
 *    or a change to the whole site reached it
 *    (scripts/migrate/stamp-site-changes.ts).
 * 2. `revisions.latest_time` - the newest revision written against the node.
 *    Present, a string, and exact on 6,802 of 6,802 sitemap-eligible pages,
 *    which is what gives every url an honest date on the day this ships with no
 *    backfill, and what keeps covering a plain content edit afterwards without
 *    any write site having to remember to stamp anything.
 *
 * `latest_time` is dropped where `has_unapproved` is true, and that is the
 * whole reason the flag is read here. `computeRevisionsObj` picks the newest
 * revision regardless of status, so a proposal nobody has accepted moves that
 * date while the public page still says exactly what it said before - 7 of the
 * 6,802 pages are in that state today, and the number grows with editor
 * activity rather than with anything a reader sees. Those pages go out without
 * a `<lastmod>` until something real happens to them, which is what the
 * sitemap spec asks for where the date is not known.
 *
 * Deliberately *not* moved by: a vote, `stats.factsCount`, `stats.edges`, a
 * `nameChunksLower` rewrite, a `/api/stats/computeNodes` pass that rewrites all
 * 17,686 nodes, a draft relation nobody has published, or a nightly re-ingest
 * that restated a company it learned nothing new about - `revisionChangesNothing`
 * skips that write, so no revision is filed and this date does not move.
 */
export function sitemapLastmod(
  node: { content_changed_at?: string; revisions?: NodeRevisions | null },
  now: Date = new Date(),
): string | undefined {
  const stamped = instant(node.content_changed_at);
  const revised =
    node.revisions?.has_unapproved === true
      ? undefined
      : instant(node.revisions?.latest_time);

  const candidates = [stamped, revised].filter(
    (value): value is number => value !== undefined,
  );
  if (candidates.length === 0) return undefined;

  const latest = Math.max(...candidates);
  const nowMs = now.getTime();

  // Beyond the allowance the date is not skew but a bad write, and saying
  // nothing is better than saying something a crawler will throw away anyway.
  if (latest > nowMs + CLOCK_SKEW_ALLOWANCE_MS) return undefined;

  // Inside it, clamp: a `lastmod` in the future is the one value the spec calls
  // invalid, and a page really was modified a second ago.
  return new Date(Math.min(latest, nowMs)).toISOString();
}

/** The pages an edge write changed, from the edge before and after it.
 *
 * Both ends of both versions. `before` is what makes a relation that moved off
 * a page still move that page's date, and `target` is what makes the company
 * hear about an employment at all - `functions/src/edges.ts` marks only the
 * `source` dirty for `stats.edges`, which is the right rule for counting what a
 * node points at and the wrong one for a page.
 *
 * Only where the edge was public on one side of the write, with one exception
 * (`boardsChanged`), and that gate is the difference between a `lastmod` Google
 * keeps using and one it stops trusting site-wide. Two edges in three are
 * drafts - 33,475 of 49,583 - and the ingest creates, corrects and deletes them
 * by the thousand: 880 edge writes a day on average and 4,373 on the worst day
 * measured, against 0-53 publication flips a day. Ungated, a routine ingest run
 * would hand a fresh date to thousands of already-published pages on which a
 * reader would find nothing new. A draft relation is invisible on a person's
 * page and in a company's history, so it cannot change them until it is
 * published - and when it is, that write passes this gate.
 *
 * Here rather than beside its one caller in `functions/src/edges.ts` so that it
 * can be tested: a test importing that module resolves `firebase-admin` through
 * `functions/node_modules`, which `vi.mock` cannot reach and which a fresh
 * worktree does not even have.
 */
export function pagesChangedByEdgeWrite(
  before: Record<string, unknown> | undefined,
  after: Record<string, unknown> | undefined,
): string[] {
  if (!pageIsPublic(before ?? {}) && !pageIsPublic(after ?? {})) {
    return boardsChanged(before, after);
  }
  if (onlyStakeChanged(before, after)) return [];

  return [
    ...new Set(
      [before, after]
        .flatMap((edge) => [edge?.source, edge?.target])
        .filter((id): id is string => typeof id === "string" && id.length > 0),
    ),
  ];
}

/** Whether a write moved an owner's stake and nothing a page shows: the pages
 * name the owner and not the figure, which only decides between „Właściciele”
 * and „Udział”. The nights that first learned the stakes would otherwise have
 * dated thousands of pages on which a reader finds nothing new. */
function onlyStakeChanged(
  before: Record<string, unknown> | undefined,
  after: Record<string, unknown> | undefined,
): boolean {
  if (before?.type !== "owns" || after?.type !== "owns") return false;
  if (before.share === after.share) return false;
  if (isSmallStake(before) !== isSmallStake(after)) return false;
  return ["source", "target", "published", "deleted", "end_date", "name"].every(
    (field) => before[field] === after[field],
  );
}

/** What a company's „Obecny skład” shows of one edge: who holds which post
 * there since when - or nothing, for an edge that is not a post held today.
 * Held today is what `/api/edges/successions` reads it as: an `employed` edge,
 * not removed, with no end date (null and "" alike). */
function boardEntry(edge: Record<string, unknown> | undefined) {
  if (!edge || edge.type !== "employed" || edge.deleted === true) return null;
  if (edge.end_date) return null;
  const { source, target } = edge;
  if (typeof source !== "string" || !source) return null;
  if (typeof target !== "string" || !target) return null;
  const role = typeof edge.name === "string" ? edge.name.trim() : "";
  const start = typeof edge.start_date === "string" ? edge.start_date : "";
  return JSON.stringify([source, target, role, start]);
}

/** The companies whose board a draft relation changed: the exception to the
 * gate above.
 *
 * „Obecny skład” is the one place a draft is not invisible. It lists the posts
 * held today whatever the relation's own state - for a published holder since
 * the board was built, and for an unpublished one that an import or a reviewer
 * stands behind since company pages stopped showing logged-out readers an empty
 * board (Szymon, 2026-10-24). So a draft post that starts, ends, or changes its
 * role or its start date changes what the company's page says, to a crawler
 * too, and the company's date has to move with it. Nothing else a draft does
 * reaches a page: an ended spell, a candidacy, an edit that leaves the post
 * as it was. The holder's own page is not moved - a draft is not on it.
 *
 * Without reading the documents at either end, so a little wide: a company
 * nobody has published is dated too (it is in no sitemap, and publishing it
 * dates it anyway), and so is a board for a post somebody added by hand, which
 * the board leaves out until a reviewer approves it. Both are rare beside the
 * ingest's writes, which are the posts the board shows. */
function boardsChanged(
  before: Record<string, unknown> | undefined,
  after: Record<string, unknown> | undefined,
): string[] {
  if (boardEntry(before) === boardEntry(after)) return [];
  return [
    ...new Set(
      [before, after]
        .filter((edge) => boardEntry(edge) !== null)
        .map((edge) => edge!.target as string),
    ),
  ];
}
