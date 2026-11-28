import { GIVEN_NAMES } from "./givenNames";
import { withoutDiacritics } from "./names";
import { indexedWords, nameWords, searchTokens } from "./search";

/** How a hit of `/api/search/near` differs from what was typed: by words that
 * were left out (`withoutEmptyWords`), or by how one was spelled. */
export type NearKind = "words" | "spelling";

/** Phrases that say what sort of place is named and not which one, as
 * `searchTokens` leaves them, with the accents off, as they are compared.
 *
 * The words of a place's kind: the regions are called „Gmina Otwock” and
 * „Powiat otwocki”, so „miasto otwock” found nothing. What `searchTokens`
 * leaves of a legal form: „sa” at the end of a query, and a form typed half
 * way, „sp. z o”. And the label written in front of a number, which is dropped
 * itself and would leave the label to be searched for.
 */
const EMPTY_PHRASES = [
  "gm",
  "gmina",
  "m",
  "m st",
  "miasto",
  "miasto stoleczne",
  "pow",
  "powiat",
  "sa",
  "sp",
  "sp z",
  "sp z o",
  "sp zo",
  "krs",
  "nip",
  "regon",
]
  .map((phrase) => phrase.split(" "))
  .sort((a, b) => b.length - a.length);

/** A word of nothing but digits and dashes: a postal code, a house number, a
 * NIP. The name of no page is made of them. */
const DIGITS = /^\d[\d-]*$/;

/** What was typed, without the words that name nothing. */
export function withoutEmptyWords(tokens: string[]): string[] {
  const plain = tokens.map(withoutDiacritics);
  const kept: string[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const phrase = EMPTY_PHRASES.find((words) =>
      words.every((word, at) => plain[i + at] === word),
    );
    if (phrase) i += phrase.length - 1;
    else if (!DIGITS.test(tokens[i]!)) kept.push(tokens[i]!);
  }
  return kept;
}

/** The parent brands readers put in front of a company that does not carry
 * them: „pkp cargotor” is CARGOTOR (Warszawa) in the register. These are the
 * first words of public company names in the export of 2026-11-06 that name a
 * group: pge 80 companies, orlen 58, phn 50, enea 33, energa 33, tauron 32, pkp
 * 24, lotos 14, pko 12, kghm 9, gpw 9, arp 9, jsw 8, pzu 7, pgnig 6. Not the
 * words that begin as many names and belong to nobody, „polskie” or „grupa”,
 * nor „lot”, which is a word.
 */
const GROUP_PREFIXES = new Set(
  "arp enea energa gpw jsw kghm lotos orlen pge pgnig phn pko pkp pzu tauron".split(
    " ",
  ),
);

/** The words, without the names of groups among them. */
export function withoutGroupPrefix(words: string[]): string[] {
  return words.filter((word) => !GROUP_PREFIXES.has(word));
}

/** Given names as they are typed with the accents left off. */
const ACCENTS_LEFT_OFF = new Set(
  [...GIVEN_NAMES]
    .filter((name) => withoutDiacritics(name) !== name)
    .map(withoutDiacritics),
);

const isGivenName = (word: string) =>
  GIVEN_NAMES.has(word) || ACCENTS_LEFT_OFF.has(word);

/** Whether these words can stand as a search by themselves: something longer
 * than an initial, and more than given names, which on their own are a person
 * asked for and no place. */
function namesSomething(words: string[]): boolean {
  return words.some((word) => word.length >= 3) && !words.every(isGivenName);
}

/** What else the letters on the left may be written as: the sounds Polish
 * spells two ways (rz and ż, ó and u, ch and h, om and ą, en and ę), and each
 * letter with its accent off or on, in both directions, since „zakłądy” has one
 * too many. z and rz do not stand for each other: only ż and rz sound alike. */
const SPELLED_ALIKE: Record<string, string[]> = {
  a: ["ą"],
  ą: ["a", "om"],
  c: ["ć"],
  ć: ["c"],
  ch: ["h"],
  e: ["ę"],
  ę: ["e", "en"],
  en: ["ę"],
  h: ["ch"],
  l: ["ł"],
  ł: ["l"],
  n: ["ń"],
  ń: ["n"],
  o: ["ó"],
  ó: ["o", "u"],
  om: ["ą"],
  rz: ["ż"],
  s: ["ś"],
  ś: ["s"],
  u: ["ó"],
  z: ["ź", "ż"],
  ź: ["z", "ż"],
  ż: ["z", "ź", "rz"],
};

/** How the letters at `at` may be written: each spelling with how many typed
 * letters it stands for, the letter as typed first. */
function spellingsAt(word: string, at: number): [string, number][] {
  const pair = word.slice(at, at + 2);
  return [
    [word[at]!, 1],
    ...(SPELLED_ALIKE[word[at]!] ?? []).map((s): [string, number] => [s, 1]),
    ...(pair.length === 2 ? (SPELLED_ALIKE[pair] ?? []) : []).map(
      (s): [string, number] => [s, 2],
    ),
  ];
}

/** How the word goes on from `at`: through the letters that have one spelling,
 * up to the end or to the first that has several, each way with where it stops. */
function branchesAt(word: string, at: number): [string, number][] {
  let run = "";
  for (let i = at; i < word.length; i++) {
    const spellings = spellingsAt(word, i);
    if (spellings.length > 1) {
      return spellings.map(([spelling, used]) => [run + spelling, i + used]);
    }
    run += word[i];
  }
  return [[run, word.length]];
}

/** How many spellings a walk follows at once. Short prefixes are nearly all
 * live, and the walk narrows by itself a few letters in. */
const WIDEST_WALK = 8;

/** The spellings of `word` that begin some word of a place's name, the word as
 * typed first where it is one of them.
 *
 * Walked along the index a branch at a time, because spellings multiply: the
 * table makes hundreds of a long word with many accents, and all but a few are
 * dead by their fourth letter. A prefix nothing begins with is not followed, so
 * a word costs a couple of probes per letter that can be written otherwise,
 * however many of them are wrong at once, and the probes of one step go out
 * together. What it finds can be the beginning of a longer word.
 */
export async function liveSpellings(
  word: string,
  isLive: (chunk: string) => Promise<boolean>,
): Promise<string[]> {
  const found = new Set<string>();
  let walking = [{ written: "", at: 0 }];
  while (walking.length > 0) {
    const steps = new Map<string, { written: string; at: number }>();
    for (const { written, at } of walking) {
      for (const [spelling, end] of branchesAt(word, at)) {
        const step = { written: written + spelling, at: end };
        steps.set(`${step.written} ${end}`, step);
      }
    }
    const candidates = [...steps.values()];
    const live = await Promise.all(
      candidates.map((step) => isLive(step.written)),
    );
    const reached = candidates.filter((_, i) => live[i]).slice(0, WIDEST_WALK);
    for (const { written, at } of reached) {
      if (at >= word.length) found.add(written);
    }
    walking = reached.filter(({ at }) => at < word.length);
  }
  return found.delete(word) ? [word, ...found] : [...found];
}

/** Whether one slip turns one word into the other: a letter wrong, added or
 * dropped, or two neighbours swapped. */
export function oneLetterApart(a: string, b: string): boolean {
  if (a === b || Math.abs(a.length - b.length) > 1) return false;
  let start = 0;
  while (start < a.length && a[start] === b[start]) start++;
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA--;
    endB--;
  }
  const restA = a.slice(start, endA);
  const restB = b.slice(start, endB);
  if (restA.length <= 1 && restB.length <= 1) return true;
  return (
    restA.length === 2 &&
    restB.length === 2 &&
    restA[0] === restB[1] &&
    restA[1] === restB[0]
  );
}

/** Whether each of `words` is a whole word of `name`, a different one each. */
function nameHoldsWords(name: string, words: string[]): boolean {
  const left = nameWords(name);
  return words.every((word) => {
    const at = left.indexOf(word);
    if (at === -1) return false;
    left.splice(at, 1);
    return true;
  });
}

/** How many ways of writing a query are searched for at the most. The rows of
 * `rewrites` keep each word as typed first, so the one that puts two words right
 * together comes last: „przedsiebiorstwo wodociagow” can be written six ways, and
 * at four the right one was cut. Of 194 company names with two accented words
 * among their first three, typed with the accents off, four answered 164 and
 * eight 186, for 3% more reads, and sixteen no more than eight.
 */
const MOST_REWRITES = 8;

/** The ways of writing `words` that `choices` allow, without `words`
 * themselves, the first choices first. */
function rewrites(words: string[], choices: string[][]): string[][] {
  let rows: string[][] = [[]];
  for (const options of choices) {
    rows = rows
      .flatMap((row) => options.map((word) => [...row, word]))
      .slice(0, MOST_REWRITES + 1);
  }
  return rows
    .filter((row) => row.some((word, i) => word !== words[i]))
    .slice(0, MOST_REWRITES);
}

/** A word typed among others is not corrected below this length: four letters
 * is „ślsk” for „śląsk”, three is an acronym. */
const SHORTEST_SLIP = 4;

/** The same for a word typed alone, with nothing beside it to back it up. */
const SHORTEST_SLIP_ALONE = 6;

/** A prefix this short answers with the top of a very wide list. */
const SHORTEST_STEM = 3;

/** How many names read under a word's prefix have to carry a word for it to
 * count as a common one. */
const COMMON_PLACE_WORD = 5;

/** The words of places and regions one slip from `word`.
 *
 * Read off what the words typed `beside` it find, which reaches a slip in any
 * letter and needs them to agree: of 1,905 company names typed with a letter
 * wrong, this found 80%, and the words under the longest live prefix of the
 * misspelled word 58%, since the index answers only by the beginning of a word.
 *
 * A word typed alone has only that prefix, and nothing to back it up, so it is
 * corrected only to a word many names carry: „szpial” to „szpital”, and not to
 * the name of one company. Any word was too loose: a surname typed alone, one
 * letter from the name of a single company, got that company.
 *
 * Never to a given name, which is a person typed with a slip, nor to a word too
 * short to be one: the hospitals named after a Stanisław, or a word of three
 * letters a typed one only began, were what that offered.
 */
async function placeWordsNearby<Hit extends { name: string; type: string }>(
  word: string,
  beside: string[],
  index: NearIndex<Hit>,
): Promise<string[]> {
  const alone = beside.length === 0;
  if (word.length < (alone ? SHORTEST_SLIP_ALONE : SHORTEST_SLIP)) return [];

  const names = alone
    ? await placeWordsUnderPrefix(word, index)
    : (await index.search(beside.join(" "))).flatMap((hit) =>
        indexedWords(hit.name, hit.type),
      );
  const carried = new Map<string, number>();
  for (const other of names) {
    if (
      other.length >= SHORTEST_SLIP &&
      !isGivenName(other) &&
      oneLetterApart(word, other)
    ) {
      carried.set(other, (carried.get(other) ?? 0) + 1);
    }
  }
  return [...carried]
    .filter(([, count]) => !alone || count >= COMMON_PLACE_WORD)
    .sort((a, b) => b[1] - a[1])
    .map(([other]) => other);
}

/** The words of the places under the longest prefix of `word` the index holds.
 * The longest, because the word meant is not always the commonest under its
 * first letters: of 1,345 common words typed alone with a letter wrong, this
 * found 77%, and the first three letters 73%.
 *
 * Found by halves, since nothing begins with what follows a prefix nothing
 * begins with: a few probes one after another rather than one for every letter.
 * Cut by letters, not by `length`: the bold 𝐊𝐨𝐰𝐚𝐥𝐬𝐤𝐢 pasted from social media is
 * two units a letter, and a prefix ending between them goes to Firestore as
 * invalid UTF-8, which it answers with an error. */
async function placeWordsUnderPrefix<Hit>(
  word: string,
  index: NearIndex<Hit>,
): Promise<string[]> {
  const letters = Array.from(word);
  const prefix = (length: number) => letters.slice(0, length).join("");
  // The longest prefix known to be live, and the shortest known not to be: the
  // word itself, which no spelling made live.
  let live = SHORTEST_STEM - 1;
  let dead = letters.length;
  while (dead - live > 1) {
    const middle = Math.floor((live + dead) / 2);
    if (await index.isLive(prefix(middle))) live = middle;
    else dead = middle;
  }
  return live < SHORTEST_STEM ? [] : index.placeWords(prefix(live));
}

/** A word shorter than this is an initial, a word like „w” or an acronym, and
 * nothing to respell. Respelled at three letters, or into three, a fragment
 * typed on the way to a surname got whatever company began with it. */
const SHORTEST_RESPELLED = 4;

/** More words than this is a pasted name rather than something mistyped, and
 * walking each of them would spend the reads of a miss for nothing. */
const MOST_WORDS = 6;

/** Past these no name can be meant, and the reads of a miss are not worth it:
 * the longest word of a page in the export of 2026-11-06 has 21 letters, the
 * longest name 182 characters. One junk word of 200 letters spent all 200 reads,
 * where `/api/search` spends one, and from 1,500 bytes Firestore refuses the
 * value and the route answered with an error. */
const LONGEST_WORD = 30;
const LONGEST_QUERY = 200;

/** What the ladder asks of the index, so that it can be tested and replayed
 * without Firestore. All of it among places and regions: a person is never
 * offered (decision on 2026-11-28), and their names are no spellings of one. */
export type NearIndex<Hit> = {
  /** The search of `/api/search` over `text`, among places and regions. */
  search: (text: string) => Promise<Hit[]>;
  /** Whether some word of a place's name begins with `chunk`. */
  isLive: (chunk: string) => Promise<boolean>;
  /** The words of the places and regions holding a word that begins with
   * `chunk`, each word once for every name carrying it. */
  placeWords: (chunk: string) => Promise<string[]>;
};

/** The companies, institutions and places the reader probably meant by a query
 * `/api/search` found nothing for, or undefined where nothing is safe to offer.
 *
 * A ladder, each rung tried only where the one before found nothing, and each
 * answering by searching again for a better way of writing the query, so that
 * what it finds is what the search finds: the same passes and the same filters,
 * each pass over a narrower window (`nearSearch`).
 *
 * 1. Without the words that name nothing (`withoutEmptyWords`), then without a
 *    group's name in front.
 * 2. With a word written the way it sounds, or with its accents put right
 *    (`liveSpellings`).
 * 3. With one letter wrong (`placeWordsNearby`).
 *
 * A query with a given name in it is most often a person, whom the site may not
 * have: a place is offered for it only where its name holds every word, and a
 * letter is never put right in it. „anna gorka” is no question about SKLEP ANNA
 * GÓRKOWSKA.
 */
export async function nearMisses<
  Hit extends { name: string; type: string; matchedAlias?: string },
>(
  query: string,
  index: NearIndex<Hit>,
): Promise<{ hits: Hit[]; near: NearKind } | undefined> {
  if (query.length > LONGEST_QUERY) return undefined;
  const typed = searchTokens(query);
  const kept = withoutEmptyWords(typed);
  const dropped = kept.length < typed.length;
  const words = kept.flatMap(nameWords);
  if (words.some((word) => word.length > LONGEST_WORD)) return undefined;
  const alone = words.length === 1;

  if (dropped && namesSomething(words)) {
    // A word left alone has to be held whole, or „gmina trzebiatow” ends on a
    // company with a longer word beginning with it in its name, short of the
    // rung that reads it as Trzebiatów.
    const found = await index.search(kept.join(" "));
    const hits = found.filter(
      (hit) => !alone || nameHoldsWords(hit.matchedAlias ?? hit.name, words),
    );
    if (hits.length > 0) return { hits, near: "words" };
  }

  const brandless = withoutGroupPrefix(words);
  if (brandless.length < words.length && namesSomething(brandless)) {
    // A company by the first word of its name, which is its own brand: „orlen
    // wrocław” is no question about WROCŁAWSKIE CENTRUM PRASOWE, nor the city.
    const found = await index.search(brandless.join(" "));
    const hits = found.filter(
      (hit) => hit.type === "place" && nameWords(hit.name)[0] === brandless[0],
    );
    if (hits.length > 0) return { hits, near: "words" };
  }

  if (words.length > MOST_WORDS || !namesSomething(words)) return undefined;
  const namesPerson = words.some(isGivenName);

  // Each word is respelled but a given name typed right, even one a name holds
  // whole: the register writes three companies with „PRZEDSIEBIORSTWO”, which
  // is no reason to leave „przedsiebiorstwo energetyki” unanswered.
  const spellings = await Promise.all(
    words.map(async (word) =>
      word.length < SHORTEST_RESPELLED || GIVEN_NAMES.has(word)
        ? [word]
        : (await liveSpellings(word, index.isLive)).filter(
            (written) => written.length >= SHORTEST_RESPELLED,
          ),
    ),
  );
  const choices = spellings.map((written, i) =>
    written.length > 0 ? written : [words[i]!],
  );

  for (const rewrite of rewrites(words, choices)) {
    const found = await index.search(rewrite.join(" "));
    // A word alone is somebody's surname more often than not, so a place has
    // to hold it whole too, and not merely a word beginning with it.
    const hits = found.filter(
      (hit) => !(namesPerson || alone) || nameHoldsWords(hit.name, rewrite),
    );
    if (hits.length > 0) return { hits, near: "spelling" };
  }

  const lost = words.flatMap((_, i) => (spellings[i]!.length === 0 ? [i] : []));
  if (lost.length === 0 || namesPerson) return undefined;
  const beside = choices.flatMap((options, i) =>
    lost.includes(i) ? [] : [options[0]!],
  );
  const nearby = await Promise.all(
    lost.map((i) => placeWordsNearby(words[i]!, beside, index)),
  );
  if (nearby.every((others) => others.length === 0)) return undefined;
  lost.forEach((i, n) => {
    if (nearby[n]!.length > 0) choices[i] = nearby[n]!;
  });
  for (const rewrite of rewrites(words, choices)) {
    const hits = await index.search(rewrite.join(" "));
    if (hits.length > 0) return { hits, near: "spelling" };
  }
  return undefined;
}
