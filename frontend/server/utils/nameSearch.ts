import { parseNodeDoc } from "~~/server/utils/fetch";
import { powiatOfNamesakes } from "~~/server/utils/regionNames";
import { regionPickOpensTable } from "~~/shared/regionPage";
import {
  aliasMatch,
  anchorChunk,
  holdsLegalForm,
  krsNumberQuery,
  nameMatchesTokens,
  nameWords,
  nextAnchorChunk,
  reachesBeyondTown,
  searchAliases,
  searchableText,
  searchTokens,
  townChunk,
} from "~~/shared/search";
import { hitLine, type SearchLineNode } from "~~/shared/searchLine";
import { nameInPowiat } from "~~/shared/teryt";

export type SearchNode = {
  id: string;
  name: string;
  type: string;
  teryt?: string;
  visibility: boolean;
  revision_id?: unknown;
  /** The KRS number the query was, on a hit found by it rather than by name. */
  matchedKrs?: string;
  /** A place's other names (`searchAliases`). */
  aliases?: unknown;
  /** The other name that answered the query, on a hit whose name did not. */
  matchedAlias?: string;
  /** A person's, for the line under their name (`hitLine`). */
  parties?: unknown;
  mainParty?: unknown;
  connectedParties?: unknown;
  stats?: SearchLineNode["stats"];
};

/** How far down the anchor's hit list a multi-word query reads.
 *
 * Firestore has one `array-contains` slot per query, so several words are
 * answered by matching the rarest of them and checking the rest against the
 * names that come back - which only reaches as far as this window. It is
 * ordered by node group size, so what falls off the end is the least connected
 * of the loose matches. Some buckets are larger: of the 22,806 searchable
 * documents of 2026-10-28, „gmina” carries 987, „przedsiębiorstwo” 788,
 * „piotr” 676, and the town of Warsaw 1,314. A pass that comes back full is
 * followed by one on the next word typed (`nextAnchorChunk`).
 */
const MULTI_WORD_SCAN_LIMIT = 500;

/** How far down the hit list a reader who may not see drafts is answered from.
 *
 * Their hits are filtered and reordered after the query - no index puts
 * `published` beside `nameChunksLower`, and adding one would have to be
 * deployed before the code that needs it - and most people in the base are
 * unpublished, so the top twenty of a common name can be twenty drafts. A wider
 * window keeps the published namesakes behind them reachable, and in front of
 * them once ranked; it is paid once per query, which the cache then holds for
 * every logged out reader typing the same thing.
 */
const PUBLIC_SCAN_LIMIT = 200;

/** One lookup of the name index: the documents carrying `chunk`, the most
 * connected first. A lookup that may read fewer than `limit` says whether it
 * got to the end of the chunk (`withinAllowance`). */
export type ChunkLookup = (
  chunk: string,
  limit: number,
) => Promise<
  Pick<FirebaseFirestore.QuerySnapshot, "docs" | "size"> & {
    toTheEnd?: boolean;
  }
>;

/** The node kinds the search box finds. */
const SEARCHED_TYPES = ["person", "place", "region"];

/** The lookup `searchNodes` answers from, over `types`. */
export function chunkLookup(
  db: FirebaseFirestore.Firestore,
  types: string[] = SEARCHED_TYPES,
): ChunkLookup {
  return (chunk, limit) =>
    db
      .collection("nodes")
      .where("type", "in", types)
      // It's set by the function / computeNodes
      .where("nameChunksLower", "array-contains", chunk)
      .orderBy("stats.nodeGroupSize", "desc")
      .limit(limit)
      .get();
}

/** Every page `text` finds, the best first: what the search box and the
 * pickers are answered from.
 *
 * `scanLimit` is how far down a word a pass reads. A lookup that reads less
 * than it is asked for has to say so, here or by `toTheEnd`, or no pass ever
 * looks full and the one on the next word never runs. */
export async function searchNodes(
  db: FirebaseFirestore.Firestore,
  text: string,
  {
    limit,
    includeDrafts,
    byChunk = chunkLookup(db),
    scanLimit = MULTI_WORD_SCAN_LIMIT,
  }: {
    limit: number;
    includeDrafts: boolean;
    byChunk?: ChunkLookup;
    scanLimit?: number;
  },
): Promise<SearchNode[]> {
  const tokens = searchTokens(text);

  // What the index answers by itself: everything the typed text is a prefix
  // of, whole name or single word. An empty query is the top of the
  // collection, "" being a chunk of every node.
  const whole = byChunk(
    tokens.join(" "),
    includeDrafts ? limit : Math.max(limit, PUBLIC_SCAN_LIMIT),
  );

  // The rest of a multi-word query, which the index cannot answer because it
  // holds no chunk spanning a word the searcher skipped - a middle name, most
  // of the time. Anchor on one word, check the others here. Run alongside the
  // pass above rather than instead of it, so that whatever the index could
  // already find is still found, and found first: an exact prefix of the name
  // is a better hit than a name with something in the middle of it.
  //
  // Words as the hyphen cuts them too, so "kupczak-wiśniowska" anchors on
  // "wiśniowska" and reaches the page still titled "Kupczak Wiśniowska", which
  // carries no chunk with the hyphen in it; and "kupczak wiśniowska" reaches
  // the page titled with the hyphen, whose whole name is no chunk of that.
  // Which word to anchor on is still decided as typed (`anchorChunk`).
  //
  // And the same word as a word of a town: the town in the bracket a company
  // name ends in is held apart from its name's words (`QUALIFIER` in
  // shared/search.ts), so „sanikom lubawka”, anchored on „lubawka”, reaches
  // the company based there only this way. Only for a query of several words,
  // which is what keeps every company in Kraków out of the answer to „kraków”.
  // An anchor no town is called by, a surname mostly, costs the one read a
  // query that finds nothing does. The words counted are those left once a
  // legal form is dropped (`searchTokens`): „pkp s.a.” is one.
  const anchor =
    tokens.flatMap(nameWords).length > 1 ? anchorChunk(tokens) : undefined;
  const byWord = (chunk: string) =>
    Promise.all([
      byChunk(chunk, scanLimit),
      byChunk(townChunk(chunk), scanLimit),
    ]);

  // A KRS number pasted whole is answered by the company that carries it, ahead
  // of anything the name index makes of the digits - which is nothing, as no
  // name holds one. Somebody holding the number has the company in front of
  // them, and its name may be one the index cannot reach the way they would
  // spell it. The name passes still run: they cost one read when they find
  // nothing.
  const krs = krsNumberQuery(text);
  const byKrs = krs
    ? db.collection("nodes").where("krsNumber", "==", krs).limit(5).get()
    : undefined;

  const [krsSnapshot, wholeSnapshot, anchored] = await Promise.all([
    byKrs,
    whole,
    anchor === undefined ? undefined : byWord(anchor),
  ]);

  // The hits in four groups, ranked in this order: what the KRS number
  // found, the places one of whose other names is the whole query, what the
  // words of a name found, and what only its town found - each in the order
  // the index gave it. Town hits last, because they answer the town typed:
  // while a reader is still typing „piotr w” on the way to a surname, the
  // companies of Piotrków Trybunalski in liquidation („W LIKWIDACJI”) answer it
  // too, and would otherwise go ahead of the people.
  //
  // A whole other name first, as a KRS number is: „pge giek” is what readers
  // call one company, however small its group. A query that only begins one
  // ranks with the names, so „pge” keeps PGE POLSKA GRUPA ENERGETYCZNA, the
  // largest group, on top of PGE GiEK.
  const byNumber: SearchNode[] = [];
  const byWholeAlias: SearchNode[] = [];
  const byName: SearchNode[] = [];
  const byTown: SearchNode[] = [];
  const seen = new Set<string>();
  for (const doc of krsSnapshot?.docs ?? []) {
    const node = parseNodeDoc<SearchNode>(doc);
    if (seen.has(node.id) || doc.data().deleted === true) continue;
    if (!includeDrafts && !node.visibility) continue;
    seen.add(node.id);
    byNumber.push({ ...node, matchedKrs: krs });
  }
  const take = (
    snapshot: Pick<FirebaseFirestore.QuerySnapshot, "docs">,
    town: boolean,
  ) => {
    for (const doc of snapshot.docs) {
      const node = parseNodeDoc<SearchNode>(doc);
      if (seen.has(node.id)) continue;
      // A page that has been removed, or folded into another as a duplicate,
      // is not a search hit. It keeps its `nameChunksLower` - nothing clears
      // them, and the trigger keeps them in step with the name it still has -
      // so without this a merged duplicate goes on being offered under the name
      // it had, and the reader gets a redirect to a page they were not looking
      // for.
      if (doc.data().deleted === true) continue;
      // An unpublished page is a legitimate hit for a signed in reader, who
      // may have just created it. A logged out reader is offered every
      // unpublished person too, and nothing else unpublished. The person they
      // typed is who they came for, and the page it opens is where the site
      // asks them to sign in: with a teaser of the name and the latest post
      // where an import wrote the page or a reviewer approved it
      // (`/api/nodes/[id]/teaser`), with the sign-in card alone where somebody
      // added it by hand. Either way the box gives away the name, and under it
      // that same latest post where the teaser shows one (`hitLine`) - nothing
      // the page itself would not.
      //
      // Not `importedOrReviewed`, which the teaser asks before it shows a
      // post: in front of the box it hid every page added by hand, the people
      // added because readers had searched for them among them.
      if (!includeDrafts && !node.visibility && node.type !== "person") {
        continue;
      }
      // By its name, or by one of a place's other names, which the index
      // holds beside it (`searchAliases`): „pge giek” is no word of PGE
      // GÓRNICTWO I ENERGETYKA KONWENCJONALNA.
      const named = nameMatchesTokens(node.name, tokens);
      const alias = aliasMatch(searchAliases(node), tokens);
      if (!named && !alias) continue;
      // Reached through its town, a hit has to answer something besides the
      // town: „jelenia góra” is two words, and every company based there
      // answers both (`reachesBeyondTown`). A place whose other name holds
      // every word typed answers more than its town.
      if (town && !alias && !reachesBeyondTown(node.name, node.type, tokens)) {
        continue;
      }
      seen.add(node.id);
      const hit =
        named || !alias ? node : { ...node, matchedAlias: alias.alias };
      (alias?.whole ? byWholeAlias : town ? byTown : byName).push(hit);
    }
  };
  take(wholeSnapshot, false);
  if (anchored) {
    take(anchored[0], false);
    take(anchored[1], true);
  }

  // One more word where a pass on the anchor was cut off before its end
  // (`scanLimit`): „paged warszawa” reaches the PAGED companies past the 500th
  // of Warsaw's by „paged”. After the passes above rather than beside them, so
  // that only a query that fills one pays for it. A window the lookup cut short
  // is cut off as much as a full one, or the next word is never asked for.
  const cutOff = anchored?.some(
    (snapshot) => snapshot.size >= scanLimit || snapshot.toTheEnd === false,
  );
  const next = cutOff ? nextAnchorChunk(tokens) : undefined;
  if (next !== undefined) {
    const [plain, town] = await byWord(next);
    take(plain, false);
    take(town, true);
  }

  // A name that is written with a legal form, and answers the one typed too,
  // first within its group. The form typed is dropped (`searchTokens`), which
  // lets every company of the words left in, most of them of more connections
  // than the one whose name was typed.
  const typed = searchableText(text).split(" ").filter(Boolean);
  const carriesForm = (node: SearchNode) =>
    typed.length > tokens.length &&
    holdsLegalForm(node.name) &&
    nameMatchesTokens(node.name, typed);
  const formFirst = (hits: SearchNode[]) => [
    ...hits.filter(carriesForm),
    ...hits.filter((node) => !carriesForm(node)),
  ];

  // Published pages first for a logged out reader, within each group. Nine in
  // ten people are unpublished, so the top twenty of a common name would
  // otherwise be twenty teasers with the one full page that answers the
  // question below them.
  const publishedFirst = (hits: SearchNode[]) =>
    includeDrafts
      ? hits
      : [
          ...hits.filter((node) => node.visibility),
          ...hits.filter((node) => !node.visibility),
        ];
  const ranked = [
    ...byNumber,
    ...publishedFirst(byWholeAlias),
    ...publishedFirst(formFirst(byName)),
    ...publishedFirst(formFirst(byTown)),
  ];

  return ranked.slice(0, limit);
}

/** A page as the search box is told about it. */
export function searchHit(node: SearchNode, includeDrafts: boolean) {
  // The query that opens the table on this hit, for a region with somebody
  // in it. A hit without one opens its page: a place stopped having one when
  // companies got their pages back, since who works there and who they
  // replaced live there, and the table filtered to one company only ever
  // listed its people.
  const query: Record<string, string> = {};
  if (node.teryt && regionPickOpensTable(node, includeDrafts)) {
    query.teryt = node.teryt;
  }
  // So the box can tell two people of one name apart, from the document the
  // search has already read (`shared/searchLine.ts`).
  const line = hitLine(node, includeDrafts);

  return {
    id: node.id,
    name: node.name,
    type: node.type,
    // So the search box can tell a logged out reader which hits are a
    // teaser rather than a page, before they click.
    published: node.visibility,
    ...(Object.keys(query).length > 0 ? { query } : {}),
    // So the search box keeps the hit: its own filter matches what was
    // typed against the name, and no name holds the number.
    ...(node.matchedKrs ? { krsNumber: node.matchedKrs } : {}),
    // The same for a hit whose name holds none of the words typed, and so
    // the box can say which of its names answered.
    ...(node.matchedAlias ? { alias: node.matchedAlias } : {}),
    ...(line ? { line } : {}),
  };
}

/** The pages as the search box is told about them, a gmina whose name another
 * has with its powiat (`label`). The name stays as it is stored, which is what
 * its page's address is made of. */
export async function searchHits(
  db: FirebaseFirestore.Firestore,
  nodes: SearchNode[],
  includeDrafts: boolean,
) {
  const powiaty = await powiatOfNamesakes(
    db,
    nodes.filter((node) => node.type === "region"),
  );
  return nodes.map((node) => {
    const powiat = powiaty.get(node.id);
    return {
      ...searchHit(node, includeDrafts),
      ...(powiat ? { label: nameInPowiat(node.name, powiat) } : {}),
    };
  });
}
