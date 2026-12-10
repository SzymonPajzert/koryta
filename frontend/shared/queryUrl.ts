/** What a /eksploruj/tabela query says, as a link and as a Polish sentence.
 *
 * Sharing the table means pasting 168 characters of which `category=szpitale`
 * is the only part that describes the search. The rest is defaults written out
 * in full - `visibility=all` lands in the url as soon as somebody flips a
 * filter there and back - plus `page=3&itemsPerPage=100`, which records where
 * *I* had got to in the results and means nothing to whoever opens the link.
 * `design/tabela-redesign/UDOSTEPNIANIE.md` argues the whole case; this module
 * is its step 1, canonicalisation. The short parameter aliases and the
 * `/q/<hash>` route from that document are not built yet: when they are,
 * `SHARE_KEYS` is the list an alias map hangs off and `shareUrl` the one place
 * that writes a parameter name.
 *
 * The same description also feeds the chip rail in the query bar and the
 * sentence in the share card, so those two and the link cannot drift apart
 * about what is narrowing the table.
 *
 * No Vue and nothing from `app/` on purpose - the server renders og tags from
 * this and the tests import it directly. Region and company names are the one
 * thing only the page can resolve, so they arrive as `lookup`.
 */

import {
  canonicalCategories,
  categoryGroups,
  categoryTitle,
} from "./companyCategories";
import { longDate } from "./dates";
import { electionName, electionResultOptions } from "./electionDays";

/** A query value as it reaches us: from `route.query` (string, repeated
 * string, or null), from the api's `Query` type (numbers, already coerced), or
 * from an object a component built by hand. */
export type TableQueryValue =
  string | number | null | undefined | readonly (string | null)[];

/** Every parameter that narrows or orders the table, in the order a shared
 * link spells them out.
 *
 * The list is exactly the filter half of the validator in
 * `server/api/nodes/index.get.ts`. That validator is a plain `z.object`, so it
 * strips any parameter not named there before the query reaches Firestore -
 * which is why dropping an unrecognised key below can only shorten a link, it
 * can never change what the recipient sees.
 *
 * `type` is deliberately absent: the link always points at the people table,
 * so writing `type=person` into it would be noise and writing anything else
 * would be a lie.
 */
const SHARE_KEYS = [
  "category",
  "teryt",
  "companyTeryt",
  "party",
  "parties",
  "election",
  "electionResult",
  "place",
  "krs",
  "currentlyEmployed",
  "visibility",
  "hideVoted",
  "minEmploymentDate",
  "minVotes",
  "sortBy",
  "sortDesc",
] as const;

export type ShareKey = (typeof SHARE_KEYS)[number];

export type TableQuery = Partial<
  Record<ShareKey | "page" | "itemsPerPage" | "limit", TableQueryValue>
>;

/** The value each filter takes when it is not filtering.
 *
 * `useQueryFilters().choiceFilter` already keeps these out of the url when the
 * page writes them, so they only ever turn up on a link somebody wrote by hand
 * or minted before that composable existed. Dropped rather than trusted:
 * `visibility=all` is not even a value the api's enum accepts.
 *
 * `sortDesc=false` is the direction the table assumes when the parameter is
 * missing, so spelling it out narrows nothing either.
 */
const NEUTRAL: Partial<Record<ShareKey, string>> = {
  currentlyEmployed: "all",
  electionResult: "all",
  visibility: "all",
  hideVoted: "all",
  sortDesc: "false",
};

const TABLE_PATH = "/eksploruj/tabela";

/** Every value a parameter carries, as strings, without the empty ones.
 *
 * A repeated parameter arrives as an array, a single one as a string, and
 * `route.query` writes `null` for `?place` with no `=`. Duplicates are dropped
 * so that `?party=PiS&party=PiS` cannot become a chip reading „Partie: 2”.
 */
function values(value: TableQueryValue): string[] {
  if (value === null || value === undefined || value === "") return [];
  const list = Array.isArray(value) ? value : [value];
  const out: string[] = [];
  for (const item of list) {
    if (item === null || item === undefined || item === "") continue;
    const text = String(item);
    if (!out.includes(text)) out.push(text);
  }
  return out;
}

/** `polishCounting` from `app/composables/polish.ts`, cut down to picking the
 * noun. Copied rather than imported because that file is an app-layer
 * composable and this module is loaded by the server bundle too; importing it
 * would drag Nuxt's auto-import layer into an api route. */
function counted(n: number, one: string, few: string, many: string): string {
  const tens = Math.abs(n) % 100;
  const units = tens % 10;
  if (tens > 10 && tens < 20) return `${n} ${many}`;
  if (units === 1) return `${n} ${one}`;
  if (units > 1 && units < 5) return `${n} ${few}`;
  return `${n} ${many}`;
}

/** What to call each sort, in a menu and in a sentence.
 *
 * THE KEYS ARE UNTOUCHABLE. Each one is emitted verbatim as `?sortBy=` and
 * handed to a Firestore `orderBy` with no allow-list in between
 * (`server/api/nodes/index.get.ts:145` maps four of them onto stats paths and
 * passes the rest through raw). An unrecognised key does not raise an error -
 * Firestore silently drops every document that lacks the field, so a prettier
 * name here would return an empty table rather than a differently ordered one,
 * and would strand the `?sortBy=` links already in circulation.
 */
export const tableSortOptions = [
  {
    key: "latestEmploymentStart",
    title: "Ostatnie zatrudnienie",
    sentence: "ostatniego zatrudnienia",
  },
  {
    key: "stats.votes.interesting",
    title: "Wynik",
    sentence: "wyniku",
  },
  { key: "experience", title: "Lata pracy", sentence: "lat pracy" },
  { key: "notesCount", title: "Liczba notatek", sentence: "liczby notatek" },
  {
    key: "factsCount",
    title: "Liczba faktów",
    sentence: "liczby faktów",
  },
  { key: "name", title: "Nazwisko", sentence: "nazwiska" },
  {
    key: "visibility",
    title: "Status",
    sentence: "statusu",
    adminOnly: true,
  },
] as const satisfies readonly {
  key: string;
  title: string;
  sentence: string;
  adminOnly?: boolean;
}[];

/** The names of a filter's values, resolved by the page.
 *
 * Both are optional because the lists behind them arrive over the network: on
 * the first render, and in a server-rendered og tag, there is no region list
 * to ask. A chip falls back to something true rather than waiting.
 */
export interface QueryLookup {
  region?: (teryt: string) => string | undefined;
  company?: (id: string) => string | undefined;
}

export interface QueryChip {
  /** The parameter this chip stands for, and the filter control to open when
   * its body is clicked. */
  key: ShareKey;
  /** The one value of the parameter this chip stands for, where each value has
   * a chip. Its x drops that value alone. */
  value?: string;
  /** Chip text. Never shortened here: the rail wraps rather than scrolls, so
   * there is room, and a clipped label is a filter the reader cannot check. */
  label: string;
  /** The same filter as a fragment of the sharing sentence, lower case and
   * without its parameter's name. */
  short: string;
  /** Only reachable by an editor, and tinted as such in the bar. */
  admin: boolean;
  /** Every parameter the chip's x has to unset. More than one where two
   * parameters name the same filter, and forgetting the second would leave the
   * table unchanged after a click that promised to widen it. */
  clears: readonly ShareKey[];
}

const EMPLOYMENT_LABELS: Record<string, { label: string; short: string }> = {
  any: { label: "Teraz w publicznej spółce", short: "obecnie zatrudnieni" },
  selected: {
    label: "Teraz w wyszukanych podmiotach",
    short: "w wyszukanych podmiotach",
  },
};

/** One value of a filter offered as a fixed list of them. */
export interface FilterOption {
  value: string;
  /** The entry in the menu, and the chip once the value is chosen. */
  title: string;
  /** The same value as a fragment of the sharing sentence. Absent on the value
   * that means „no filter”: it narrows nothing, so it gets neither a chip nor a
   * word in the sentence. */
  short?: string;
}

/** The two editor-only toggles, in the order their menus list them.
 *
 * Exported because `app/components/form/EksplorujTabelaVerificationFields.vue`
 * builds its selects from these lists. The chip *is* the button that opens
 * that select, so a chip reading „Bez ocenionych” over a menu offering „Brak
 * głosu” would be two names for one filter - and, before this list, was.
 *
 * The values are the api's enum and go into the url verbatim; only the titles
 * are ours to reword.
 */
export const visibilityOptions: FilterOption[] = [
  { value: "all", title: "Wszystkie" },
  { value: "public", title: "Tylko opublikowane", short: "tylko opublikowane" },
  { value: "private", title: "Tylko szkice", short: "tylko szkice" },
];

export const hideVotedOptions: FilterOption[] = [
  { value: "all", title: "Wszystkie" },
  { value: "no_votes", title: "Bez ocenionych", short: "bez ocenionych" },
  { value: "has_votes", title: "Już ocenione", short: "już ocenione" },
];

/** The chip wording for a chosen value, or nothing when the filter is off -
 * which covers both the neutral value and a value the api never had. */
function chosen(
  options: readonly FilterOption[],
  value: string | undefined,
): { label: string; short: string } | undefined {
  const option = options.find((item) => item.value === value);
  if (!option || option.short === undefined) return undefined;
  return { label: option.title, short: option.short };
}

/** The sentinel `availableParties` offers as „Brak partii”. Shown by name, or
 * a chip on that filter would read `__NONE__`. */
const NO_PARTY = "__NONE__";

/** One entry per filter that is narrowing the table, already worded in Polish.
 *
 * Ordered as the rail reads: what we are looking at, then where, then the
 * editor's narrowings. `describeQuery` reorders the same material for a
 * sentence, which reads differently.
 */
export function queryChips(
  query: TableQuery,
  lookup: QueryLookup = {},
): QueryChip[] {
  const chips: QueryChip[] = [];

  // `place` holds node ids and `krs` register numbers; both name employers,
  // and a link minted before the switch to node ids carries only the second.
  // One chip for the pair, and its x clears both - dropping only `place` on a
  // legacy link would leave `krs` behind and the table would not move.
  //
  // Counted from `place` alone when it is set, because the page resolves `krs`
  // into node ids and can hand us both spellings of the same employer; adding
  // the two lists would report twice as many institutions as are filtered.
  const places = values(query.place);
  const employers = places.length > 0 ? places : values(query.krs);
  if (employers.length > 0) {
    const only =
      employers.length === 1 ? lookup.company?.(employers[0]!) : undefined;
    chips.push({
      key: "place",
      label:
        employers.length === 1
          ? (only ?? "Wybrana instytucja")
          : `Instytucje: ${employers.length}`,
      short:
        employers.length === 1
          ? (only ?? "wybrana instytucja")
          : counted(employers.length, "instytucja", "instytucje", "instytucji"),
      admin: false,
      clears: ["place", "krs"],
    });
  }

  const teryt = values(query.teryt)[0];
  if (teryt !== undefined) {
    // The raw code rather than a placeholder when the region list has not
    // arrived: „Region: teryt1261” is at least honest about there being a
    // filter, and it is replaced the moment the list resolves.
    const name = lookup.region?.(teryt) ?? teryt;
    chips.push({
      key: "teryt",
      label: `Region: ${name}`,
      short: name,
      admin: false,
      clears: ["teryt"],
    });
  }

  const companyTeryt = values(query.companyTeryt)[0];
  if (companyTeryt !== undefined) {
    const name = lookup.region?.(companyTeryt) ?? companyTeryt;
    chips.push({
      key: "companyTeryt",
      label: `Siedziba: ${name}`,
      short: `siedziba: ${name}`,
      admin: false,
      clears: ["companyTeryt"],
    });
  }

  // A chip for each category, with its own icon (decision on 2026-10-28),
  // where several parties or elections share one.
  for (const category of canonicalCategories(values(query.category))) {
    chips.push({
      key: "category",
      value: category,
      label: categoryTitle(category),
      short: categoryTitle(category),
      admin: false,
      clears: ["category"],
    });
  }

  // The url says `party` and the api also accepts `parties`; they are the same
  // filter over the same values, so they are merged and cleared together.
  const parties = values([...values(query.party), ...values(query.parties)]);
  if (parties.length > 0) {
    const only = parties.length === 1 ? parties[0]! : undefined;
    chips.push({
      key: "party",
      label:
        only === undefined
          ? `Partie: ${parties.length}`
          : only === NO_PARTY
            ? "Brak partii"
            : only,
      short:
        only === undefined
          ? counted(parties.length, "partia", "partie", "partii")
          : only === NO_PARTY
            ? "bez partii"
            : only,
      admin: false,
      clears: ["party", "parties"],
    });
  }

  // Several elections mean any of them, the way several parties do. A key the
  // list does not know - typed into the url, or from a later version of it -
  // is shown as it came, like an unresolved region code: the chip has to say
  // which filter it is for the reader to clear it.
  //
  // A result reads in front of the elections it narrows - „Wygrali: Sejm i
  // Senat 2023” - and is one chip with them, cleared with them: on its own it
  // narrows nothing, and left in the url it would come back the next time an
  // election is picked.
  const elections = values(query.election);
  const result = electionResultOptions.find(
    (option) =>
      option.value !== "all" &&
      option.value === values(query.electionResult)[0],
  );
  if (elections.length > 0) {
    const key = elections[0]!;
    // „Sejm i Senat 2023”, as the menu names it, or the key as it came.
    const what =
      elections.length > 1
        ? counted(elections.length, "wybory", "wybory", "wyborów")
        : (electionName(key) ?? key);
    chips.push({
      key: "election",
      label: result
        ? `${result.title}: ${what}`
        : `Wybory: ${elections.length > 1 ? elections.length : what}`,
      short: result ? `${result.title.toLowerCase()}: ${what}` : what,
      admin: false,
      clears: ["election", "electionResult"],
    });
  }

  const employment = values(query.currentlyEmployed)[0];
  const employmentLabels = employment
    ? EMPLOYMENT_LABELS[employment]
    : undefined;
  if (employmentLabels) {
    chips.push({
      key: "currentlyEmployed",
      ...employmentLabels,
      admin: false,
      clears: ["currentlyEmployed"],
    });
  }

  const visibilityLabels = chosen(
    visibilityOptions,
    values(query.visibility)[0],
  );
  if (visibilityLabels) {
    chips.push({
      key: "visibility",
      ...visibilityLabels,
      admin: true,
      clears: ["visibility"],
    });
  }

  const votedLabels = chosen(hideVotedOptions, values(query.hideVoted)[0]);
  if (votedLabels) {
    chips.push({
      key: "hideVoted",
      ...votedLabels,
      admin: true,
      clears: ["hideVoted"],
    });
  }

  const minEmploymentDate = values(query.minEmploymentDate)[0];
  if (minEmploymentDate !== undefined) {
    // Written out in Polish, because this string is read as prose: on the rail
    // it stands beside „Tylko szkice” and in the share card inside a sentence,
    // where „od 2024-01-15” is the one machine-shaped thing on the page.
    //
    // The url is the only source for it and anybody can type into a url, so
    // the fallback prints whatever arrived rather than `longDate`'s „brak
    // daty”: a chip that has to be cleared must say which filter it is, and
    // the reader who typed the value is the only one who can recognise it.
    const spelled = longDate(minEmploymentDate, "") || minEmploymentDate;
    chips.push({
      key: "minEmploymentDate",
      label: `Zatrudnieni od ${spelled}`,
      short: `od ${spelled}`,
      admin: true,
      clears: ["minEmploymentDate"],
    });
  }

  // Zero is a filter, not an absent one: the api turns `minVotes` into a
  // Firestore `>=`, and a range filter excludes every document that has no
  // `stats.votes.interesting` field at all. Hiding the chip for `minVotes=0`
  // would leave those people missing from the table with nothing on screen to
  // explain it.
  // The number is the score, not a count of votes: what people said plus the
  // publication chance (shared/stats.ts).
  const minVotes = values(query.minVotes)[0];
  if (minVotes !== undefined) {
    chips.push({
      key: "minVotes",
      label: `Min. wynik ${minVotes}`,
      short: `min. wynik ${minVotes}`,
      admin: true,
      clears: ["minVotes"],
    });
  }

  return chips;
}

/** A sentence reads in a different order than the rail: what we are looking
 * for first, then where, then how it was narrowed down. */
const SENTENCE_ORDER: readonly ShareKey[] = [
  "category",
  "place",
  "teryt",
  "companyTeryt",
  "party",
  "election",
  "currentlyEmployed",
  "visibility",
  "hideVoted",
  "minEmploymentDate",
  "minVotes",
];

/** „Energetyka, Koleje lub Odpady”. */
const ANY_OF = new Intl.ListFormat("pl", { type: "disjunction" });

/** The query as one line of Polish: „Szpitale · Kraków · tylko szkice · wg
 * wyniku”.
 *
 * A link is not frightening because it is long, it is frightening because it
 * says nothing: whoever receives `visibility=private` has no way to know they
 * are being sent a list of drafts. This sentence goes next to the address in
 * the share card, is copied with it, and belongs in the page's `og:title` -
 * today every query on /eksploruj/tabela shares one title.
 *
 * Admin filters are described like any other. The sentence has to match the
 * link, and the link carries them.
 */
export function describeQuery(
  query: TableQuery,
  lookup: QueryLookup = {},
): string {
  const byKey = new Map(
    queryChips(query, lookup).map((chip) => [chip.key, chip.short]),
  );
  // „Energetyka lub Koleje · Skarb Państwa”: any one of the sectors, and the
  // dot that narrows between every other two.
  const categories = categoryGroups(
    canonicalCategories(values(query.category)),
  ).map((group) => ANY_OF.format(group.map(categoryTitle)));

  const words: string[] = [];
  for (const key of SENTENCE_ORDER) {
    if (key === "category") {
      words.push(...categories);
      continue;
    }
    const word = byKey.get(key);
    if (word !== undefined) words.push(word);
  }

  const sortBy = values(query.sortBy)[0];
  const sort = tableSortOptions.find((option) => option.key === sortBy);
  // An unknown sort key is left out rather than printed: it is either a link
  // from a future version of the site or a typo, and neither has a Polish name
  // to offer.
  if (sort) words.push(`wg ${sort.sentence}`);

  return words.length > 0 ? words.join(" · ") : "wszystkie osoby w bazie";
}

/** The query stripped down to what is worth sharing.
 *
 * Drops paging, drops every filter sitting at its neutral value, and keeps the
 * keys in `SHARE_KEYS` order so that the same search always produces the same
 * object - and, through `shareUrl`, the same string. That last part is what a
 * `/q/<hash>` route would need later: a hash of a query whose keys can arrive
 * in any order would mint a new document per visitor.
 */
export function shareQuery(
  query: TableQuery,
): Record<string, string | string[]> {
  const shared: Record<string, string | string[]> = {};

  for (const key of SHARE_KEYS) {
    // A direction with nothing to sort by. The table only reads `sortDesc`
    // when `sortBy` is set, so on its own it is a parameter that describes
    // nothing.
    if (key === "sortDesc" && values(query.sortBy).length === 0) continue;

    const all = values(query[key]).filter((value) => value !== NEUTRAL[key]);
    const kept = key === "category" ? canonicalCategories(all) : all;
    if (kept.length === 0) continue;
    shared[key] = kept.length === 1 ? kept[0]! : kept;
  }

  return shared;
}

/** The canonical address for a query.
 *
 * `origin` is passed in rather than read from `window`, so the server can
 * build the same string for an og tag; pass `""` for a relative link.
 *
 * `withPaging` re-adds the page and the row count for the reader who really
 * did mean „look at this row, on this page”. Off by default, because the
 * recipient of a link to page 3 of a search they have never run has no idea
 * what they are looking at, and the first page is where they should start.
 */
export function shareUrl(
  query: TableQuery,
  origin = "",
  options: { withPaging?: boolean } = {},
): string {
  const params = new URLSearchParams();

  for (const [key, value] of Object.entries(shareQuery(query))) {
    for (const item of Array.isArray(value) ? value : [value]) {
      params.append(key, item);
    }
  }

  if (options.withPaging) {
    const perPage = values(query.itemsPerPage ?? query.limit)[0];
    const page = values(query.page)[0];
    if (perPage !== undefined) params.append("itemsPerPage", perPage);
    // Page 1 is where a link without a page lands anyway.
    if (page !== undefined && page !== "1") params.append("page", page);
  }

  const search = params.toString();
  return `${origin.replace(/\/$/, "")}${TABLE_PATH}${search ? `?${search}` : ""}`;
}
