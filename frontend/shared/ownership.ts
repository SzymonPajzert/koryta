/** What an ownership relation (`owns`) says beyond who and of whom: how much,
 * and until when. The one place that reads either, so that a page, a snippet
 * and a count cannot come to different answers. */

/** The stake up to which an owner has a „Udział” and is not called an owner, in
 * per cent (decision on 2026-12-23). Mirrored as `UDZIAL_LIMIT` in
 * data/pipelines/src/scrapers/krs/stakes.py. */
export const SMALL_STAKE = 10;

type Ownership = { type?: string; share?: number; end_date?: string };

/** Whether the owner holds 10% or less. Not where nobody states the stake:
 * the relation then reads as it did before the site knew any. */
export function isSmallStake(edge: Ownership): boolean {
  return (
    edge.type === "owns" &&
    typeof edge.share === "number" &&
    edge.share <= SMALL_STAKE
  );
}

/** Whether the relation is of an owner that is gone. The page still names it,
 * with the year, and nothing counts it: a company whose only public owners
 * are former ones is private (decision on 2026-12-23). */
export function isFormerOwner(edge: Ownership): boolean {
  return edge.type === "owns" && !!edge.end_date;
}

/** „do 2023” for a former owner (words: decision on 2026-12-24). The year is
 * the one the register struck it out in, for a sale late in a year often the
 * next one. */
export function ownedUntil(edge: Ownership): string | undefined {
  return isFormerOwner(edge) ? `do ${edge.end_date!.slice(0, 4)}` : undefined;
}
