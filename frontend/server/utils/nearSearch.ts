import {
  chunkLookup,
  searchHits,
  searchNodes,
  type ChunkLookup,
  type SearchNode,
} from "~~/server/utils/nameSearch";
import { indexedWords } from "~~/shared/search";
import { nearMisses, type NearKind } from "~~/shared/searchNear";

/** All one near search may read, every rung of it: the 200 documents of the
 * window a logged out `/api/search` answers from. A query that finds nothing is
 * billed one read, so a probe costs the same whether it finds anything or not. */
const MOST_READS = 200;

/** How far down a chunk a pass reads. The search's own windows are wider, and
 * the first of them would spend the whole allowance on one word. */
const PASS_WINDOW = 50;

/** As many as the box shows under a search that found nothing. */
const MOST_HITS = 3;

/** The kinds near offers: companies, institutions and places, never a person
 * (decision on 2026-11-28). */
const NEAR_TYPES = ["place", "region"];

/** `lookup` within the reads `allowance` has left: past them it answers that
 * it found nothing, and that it did not get to the end of the chunk. Reserved
 * before the query leaves, since passes run side by side, and given back once
 * its size is known. The same question asked twice, as the rewrites of one
 * query do, is read once: the same by the window it reads, since the search
 * asks for 200 of a chunk and for 50 and both are one `PASS_WINDOW`. Told apart
 * by what was asked, a group's name in front of a word read the word twice in
 * 3,128 of 3,681 queries, a third of all their reads. */
export function withinAllowance(
  lookup: ChunkLookup,
  allowance: { left: number },
): ChunkLookup {
  const asked = new Map<string, ReturnType<ChunkLookup>>();
  const read: ChunkLookup = async (chunk, limit) => {
    const window = Math.min(limit, PASS_WINDOW, allowance.left);
    if (window <= 0) return { docs: [], size: 0, toTheEnd: false };
    allowance.left -= window;
    const { docs, size } = await lookup(chunk, window);
    allowance.left += window - Math.max(1, size);
    return { docs, size, toTheEnd: size < window };
  };
  return (chunk, limit) => {
    const key = `${Math.min(limit, PASS_WINDOW)} ${chunk}`;
    const answer = asked.get(key) ?? read(chunk, limit);
    asked.set(key, answer);
    return answer;
  };
}

/** The companies, institutions and places the reader probably meant by
 * `query`, as `/api/search` hits with the way each one differs from what was
 * typed (`nearMisses`).
 *
 * Everything offered comes out of `searchNodes`, which is what keeps it to what
 * this reader may see. A spelling can be learned from a page they may not open,
 * and that page is no hit: only what the rewritten search lets through is.
 */
export async function nearSearch(
  db: FirebaseFirestore.Firestore,
  query: string,
  includeDrafts: boolean,
): Promise<
  (Awaited<ReturnType<typeof searchHits>>[number] & { near: NearKind })[]
> {
  const places = withinAllowance(chunkLookup(db, NEAR_TYPES), {
    left: MOST_READS,
  });

  const answer = await nearMisses<SearchNode>(query, {
    search: (text) =>
      searchNodes(db, text, {
        limit: PASS_WINDOW,
        scanLimit: PASS_WINDOW,
        includeDrafts,
        byChunk: places,
      }),
    isLive: async (chunk) => (await places(chunk, 1)).size > 0,
    placeWords: async (chunk) => {
      const { docs } = await places(chunk, PASS_WINDOW);
      return docs.flatMap((doc) => {
        const { name, type } = doc.data();
        return indexedWords(name, type);
      });
    },
  });
  if (!answer) return [];
  // Drawn as a plain row, a near hit has no use for the other name that
  // answered (`matchedAlias`).
  const nodes = answer.hits
    .slice(0, MOST_HITS)
    .map(({ matchedAlias: _alias, ...node }) => node);
  const hits = await searchHits(db, nodes, includeDrafts);
  return hits.map((hit) => ({ ...hit, near: answer.near }));
}
