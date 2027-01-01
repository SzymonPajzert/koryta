/** Every custom event the site is allowed to send to Plausible, in one place.
 *
 * ## Why a closed vocabulary
 *
 * Plausible only *counts* an event it has been told about: an event whose name
 * is not registered as a goal on the dashboard is accepted, stored and then
 * invisible. So the set has to be enumerable to be set up at all - `ALL_GOALS`
 * is the list to paste into Settings -> Goals, and the descriptions here are
 * what the goal means to somebody reading the dashboard in six months.
 *
 * ## Properties carry the dimensions
 *
 * The site is on a **Business** plan, so custom properties exist and can be
 * filtered and grouped by. That is why there is one `search:pick` with a `kind`
 * property rather than five goals with the kind spelled into the name, and one
 * `tabela:filter` rather than one goal per control on the filter bar. Each goal
 * declares the property keys it carries and `trackGoal` requires exactly those,
 * so a property cannot be quietly renamed at one call site and left behind at
 * another.
 *
 * Two things follow from properties being real stored data rather than
 * something the API drops:
 *
 * - **No free text.** A search query is somebody's name and a note is somebody's
 *   words; neither belongs in analytics. Properties here are closed sets, site
 *   data (a party, a teryt, a filter name) or buckets. `resultBucket` exists
 *   because the number of hits is interesting and the query is not.
 *
 *   One exception, by Szymon's decision of 2026-10-14: `search:settled`
 *   carries what a logged out reader searched for, once per search. Which
 *   names readers look for and do not find is a question only the query
 *   answers. Why, and the copy the site keeps itself, is in
 *   `shared/searchSession.ts`. Nothing else here takes a typed value.
 * - **Bounded values where it costs nothing.** A property with a few dozen
 *   values reads as a breakdown; one with ten thousand reads as a list.
 *
 * ## Interactive vs passive
 *
 * A custom event counts towards Plausible's bounce rate unless it is sent with
 * `interactive: false` - the tracker puts it in the payload as `i`. So an event
 * that fires because a page loaded, rather than because a reader did something,
 * has to be declared `passive` here or it un-bounces every single visitor and
 * the bounce rate becomes 0% and meaningless.
 *
 * Note what this means for `/eksploruj/tabela`, whose 76% entry bounce rate is
 * the reason half of this file exists: once its interactions are counted, that
 * number will fall, because a reader who filtered and left was always engaged
 * and only looked like a bounce. The rate before and after this ships is not
 * the same measurement, and the day it deploys is a discontinuity in the chart.
 */

import type { NodeType } from "./model";

/** One goal: what it means, what it carries, and whether a reader did it.
 *
 * `props` is the exact set of property keys the goal takes - not a minimum.
 * Empty means the goal takes none. */
type GoalSpec = {
  description: string;
  props: readonly string[];
  /** True when the event fires from a page load rather than from something the
   * reader did, or must leave the bounce rate alone for another reason (the
   * /oswiadczenia goals). Sent as `interactive: false`, so it does not touch
   * the bounce rate. Defaults to false, i.e. the reader did it. */
  passive?: true;
};

/** The naming rule: `<surface>:<what happened>`, kebab-case, and the surface is
 * where the reader was rather than which component fired it.
 * `home-explorer:tab` survives the component being renamed; `Explorer:tabChange`
 * would not. */
export const GOALS = {
  // --- The home page explorer -------------------------------------------
  // These exist to answer one question without splitting traffic: of the
  // people who land on `/` - 73% of all entrances - does anybody leave the map
  // for the other panel, and does either panel send them anywhere? The tab
  // strip is already there and already switchable, so the answer is observable
  // at full sample size, with no arm to divide by. `home-default` now splits
  // the *default* panel on top of that; these stay the cheaper measurement.
  "home-explorer:tab": {
    description:
      "Reader switched the home explorer's panel. Break down by `tab` for how many people ever leave the panel they landed on - and, filtered by `arm:home-default`, whether the arm they were put in is the one they wanted.",
    props: ["tab"],
  },
  "home-explorer:pick": {
    description:
      "Reader clicked through from the home explorer into the data: a powiat, off the map (`panel` map) or off the list beside it (`panel` map-list), `value` its teryt, or a way on from the declarations panel (`panel` oswiadczenia, `value` czytaj, postep or blog). One goal for both panels: add map and map-list, and they compare directly.",
    props: ["panel", "value"],
  },
  // The chart panel's two controls, counted apart from `home-explorer:tab` and
  // from each other. Opening the panel and then changing what it shows are
  // different acts: the first says the tab strip was noticed, the second says
  // the chart was read closely enough to ask it a second question.
  "home-timeline:grouping": {
    description:
      "Reader re-split the home timeline. `value` is `party`, `region` or `category` - which of the three cuts anybody actually wants, and so which one should be the default.",
    props: ["value"],
  },
  // The map's party chips (decision on 2026-11-18): which parties a reader
  // asks the map about, once it opens on the leading one.
  "home-map:party": {
    description:
      "Reader switched what the home map is coloured by. `value` is the party picked, or `all` for the leading party in each powiat. Which parties readers look up, and whether anybody leaves the default.",
    props: ["value"],
  },
  "home-timeline:range": {
    description:
      "Reader changed the home timeline's time range. `value` is `5`, `10` or `all`. Whether the twenty-five year default is read as too much.",
    props: ["value"],
  },

  // --- Search -----------------------------------------------------------
  // OmniSearch is the first thing on a phone and the site has no idea whether
  // anything came back or whether the reader took what it offered.
  "search:performed": {
    description:
      "A search query reached /api/search. `results` buckets how many came back; `none` against the total is the share of searches the index cannot answer. `unverified` is whether any of them were people nobody has published - `none`, `some` or `all` - and `all` is a reader whose answer, logged out, is a teaser rather than a page. The query is not sent here, keystroke by keystroke: `search:settled` carries it, once per search.",
    props: ["results", "unverified"],
  },
  "search:pick": {
    description:
      "Reader opened something from the search results. `kind` separates a real hit from „Lista wszystkich osób” and the party shortcuts - one is a reader with a name in mind, the other is a reader giving up on typing one.",
    props: ["kind"],
  },
  "search:propose": {
    description:
      "Reader started adding something the search could not find. Whether they finished is a different question, and the revision queue already answers it.",
    props: ["kind"],
  },
  "search:settled": {
    description:
      "A logged out reader's search, once it was over: the last query before they opened a result (`outcome: pick`), offered to add something (`propose`), or left the box (`abandon`). `query` is what they typed, lowercased - break down by it, filtered to `results: none`, for the names the site does not have, and to `unverified: all` for the people it has and does not show. `results` and `unverified` are bucketed as on search:performed. Signed in readers are not sent. The site keeps a copy of every search itself, signed in readers' included, on /admin/wyszukiwania.",
    props: ["query", "results", "unverified", "outcome"],
  },

  // --- Teasers ------------------------------------------------------------
  // What a logged out reader is shown where a page is not theirs to read yet,
  // and the way to sign in for it. One set of goals for every such surface,
  // `surface` and `kind` saying which: an unpublished person's page
  // (`osoba` / `profil`) and the parties of the unpublished people on a
  // company's board (`instytucja` / `partia`); the planned lock on hidden
  // candidacies (task login-teaser-hidden-politics) is meant to send these too -
  // a property-filtered goal tells them apart on the dashboard. Read in order:
  // search:pick -> teaser:shown -> teaser:click -> login:success, and against
  // teaser:continued for the readers who went on without signing in. Whoever
  // has none of the last three after teaser:shown stopped there.
  "teaser:shown": {
    description:
      "A logged out reader was shown a teaser in place of something only signed in readers see. `from` is how they got to it: `search` (picked it in the search box), `link` (from another page here) or `entry` (the first page of the visit - a shared or bookmarked link, or a search engine).",
    props: ["surface", "kind", "from"],
    // Fires on mount, because the page loaded.
    passive: true,
  },
  "teaser:click": {
    description:
      "Reader clicked one of the teaser's buttons: `mode` is `login` („Zaloguj się”) or `signup` („Rejestracja”). Against teaser:shown with the same `surface`, the share the offer convinces; against login:success, the share the form then loses.",
    props: ["surface", "kind", "mode"],
  },
  "teaser:continued": {
    description:
      "Reader went on to another page of the site from a teaser without signing in - they kept exploring rather than leaving. `via` is how: `back` (the browser's back button, mostly to their search results), `search` (searched again from the teaser) or `link`; `to` is where they went (`osoba`, `instytucja`, `region`, `tabela`, `home`, `inne`).",
    props: ["surface", "kind", "via", "to"],
  },

  // --- The person page ----------------------------------------------------
  // Folded to see whether anybody wants it (decision on 2026-12-23).
  "osoba:successions-opened": {
    description:
      "Reader opened „Zmiany na stanowisku” on a person page, folded until then. Against the pageviews of /osoba/*, how many readers want to know who held a post before and after.",
    props: [],
  },

  // --- Signing in ---------------------------------------------------------
  "login:success": {
    description:
      "Somebody signed in or created an account, on /login or in the sign-in dialog. `mode` is `login` or `signup`. `from` is the reason the link to /login carried (`powod`), or the sign-in dialog was opened with, from the closed list in `LOGIN_REASONS` - `profil-osoby` is a teaser on an unpublished person's page, `partie-w-skladzie` the hidden parties on a company's board, `oswiadczenia` the tally's „Zaloguj się” on /oswiadczenia - or `inne`. A session restored on page load does not count.",
    props: ["mode", "from"],
  },

  // --- /oswiadczenia ------------------------------------------------------
  // The reading funnel, decision on 2026-11-20: a visit, its first reading,
  // the reason to sign in, then login:success with `from` oswiadczenia. Both
  // passive by the same decision, though the reader does them: the page's
  // bounce rate stays the measurement it was.
  "oswiadczenia:first-reading": {
    description:
      "Reader sent the first date of a page view of /oswiadczenia. `signed-in` is `yes` or `no`: whether they have an account. Against the page's visitors, the share who read at all; with `no`, the first step of the sign-in funnel.",
    props: ["signed-in"],
    passive: true,
  },
  "oswiadczenia:ask-shown": {
    description:
      "A reader without an account was shown why to sign in, under the tally on a phone, where it waits behind the „?”. `how` is `auto-after-10` (opened by itself once the reader has ten readings) or `opened` (the reader tapped the „?”). Once a page view. On a wider screen the reason stands beside „Zaloguj się” from the first reading, so there the step is first-reading with `signed-in` `no`.",
    props: ["how"],
    passive: true,
  },

  // --- The contribution funnel -----------------------------------------
  // The volunteer form is an outbound Google Forms link and has been the site's
  // main ask since it launched. Nobody has ever been able to say whether one
  // person clicked it.
  "cta:volunteer-form": {
    description:
      "Reader clicked through to the volunteer Google Form. The site's primary conversion.",
    props: ["from"],
  },
  "cta:pomoc": {
    description: "Reader went to /pomoc from a call to action.",
    props: ["from"],
  },
  "cta:donate": {
    description: "Reader clicked through to Patronite or Zrzutka.",
    props: ["to"],
  },
  "cta:community": {
    description:
      "Reader clicked through to Slack, Facebook or GitHub. `to` is a stable slug rather than the card's title, so rewording a card does not split its history.",
    props: ["to"],
  },
  // The three below exist because every `cta:*` goal above was a numerator with
  // no denominator and no breakdown: they could say somebody clicked, never how
  // many were asked or which of the site's own tasks they took.
  "pomoc:path": {
    description:
      "Reader picked one of the six self-sort paths at the top of /pomoc. The breakdown by `path` is the page's whole reason to exist - it says which audience actually turns up, which is not answerable from an outbound-link count.",
    props: ["path"],
  },
  "cta:task": {
    description:
      "Reader started one of the contribution tasks the site hands out itself, rather than an outbound link. `task` is which one, `from` is which surface offered it - until now two of the three quick actions on the help page fired nothing at all, because their handler was guarded on the external href they do not have.",
    props: ["task", "from"],
  },
  "cta:shown": {
    description:
      "A call to action was scrolled into view. `surface` is `home` (the help section on „/”) or `osoba` (the ask above a person's history to read a few declaration scans, for signed-out readers; until the decision on 2026-12-09 only the `prosba` arm of the `osoba-skany` split had it). The denominator every cta:* goal has been missing - neither sits where every visitor sees it, so a page's visitor count is not one.",
    props: ["surface"],
    // Fires from an IntersectionObserver, not from a click. Interactive, it
    // would un-bounce every reader who scrolls past it.
    passive: true,
  },

  // --- /eksploruj/tabela -------------------------------------------------
  // The #2 page, 2,068 visitors, and 76% of the people who enter on it bounce.
  // Nothing could say why, and one detail makes that worse than it sounds: the
  // tracker fires a pageview only when `location.pathname` changes, and every
  // control on this page writes to the query string instead. A reader who spent
  // five minutes filtering, sorting and paging produced exactly one pageview.
  "tabela:open": {
    description:
      "Reader arrived at the table. `filtered` splits cold arrivals from arrivals with intent - from search, a party chip, the home map or a shared link - and `filters` says which ones they came with.",
    props: ["filtered", "filters"],
    // Fires on mount. Interactive, this would un-bounce every visitor to the
    // page and take the number it exists to explain down to zero.
    passive: true,
  },
  "tabela:filter": {
    description:
      "Reader changed one of the filters. Break down by `filter` for whether the bar earns the space it takes - note that visibility, voted and min-votes are only shown to a signed-in reader, so they measure the tagging workflow rather than the public.",
    props: ["filter"],
  },
  "tabela:filter-cleared": {
    description:
      "Reader emptied every filter at once with „Wyczyść”. One event, not one per filter dropped.",
    props: ["dropped"],
  },
  "tabela:sorted": {
    description: "Reader reordered the table.",
    props: ["by", "order"],
  },
  "tabela:paged": {
    description:
      "Reader went past the first page, or asked for more rows. On a table whose readers mostly bounce, getting to row 11 is the strongest engagement signal there is.",
    props: ["kind", "to"],
  },
  "tabela:row-opened": {
    description:
      "Reader opened a person's drawer from a row. The table's conversion - everything else on the page is in service of this.",
    props: [],
  },
  "tabela:no-results": {
    description:
      "A filter combination came back empty. The cheapest explanation for a reader who filters once and leaves.",
    props: ["filters"],
    // Passive because it also fires for an arrival whose incoming filter finds
    // nobody, and being shown an empty table is not something the reader did.
    passive: true,
  },
  "tabela:shared": {
    description: "Reader copied a link to the filtered table.",
    props: [],
  },

  // --- Mail ------------------------------------------------------------
  // The one-time question about the newsletter, put to a signed-in reader
  // outside the team who never answered it. With `utm_campaign` on every link
  // inside a campaign, these say whether the list grows, which of the places
  // that ask grows it, and whether mail brings anybody back.
  "mail-prompt:shown": {
    description:
      "A signed-in reader who never answered was asked whether they want the newsletter. `where` is `signup` (right after creating an account) or `login` (right after signing in, on /login or in the sign-in dialog); until the decision on 2026-12-23 also `prompt`, a card in the corner of the page. The denominator for `mail-prompt:answer`.",
    props: ["where"],
    // Shown because a page loaded, not because the reader did anything.
    passive: true,
  },
  "mail-prompt:answer": {
    description:
      "Reader answered the newsletter question. `answer` is `yes` or `no`; `where` as on `mail-prompt:shown`, or `home` for an address left in the home page's form for readers without an account (always `yes`; how many confirmed is counted in Firestore, not here).",
    props: ["answer", "where"],
  },

  // --- Experiments -------------------------------------------------------
  "experiment:assigned": {
    description:
      "Records which arm a reader was put in, once per session per experiment. The arm also rides as a property on every other goal, so this exists to give each arm a denominator.",
    props: ["experiment", "arm"],
    // Fires on mount, before the reader has done anything.
    passive: true,
  },
} as const satisfies Record<string, GoalSpec>;

export type AnalyticsGoal = keyof typeof GOALS;

/** The property keys `goal` carries. */
export type GoalPropKeys<G extends AnalyticsGoal> =
  (typeof GOALS)[G]["props"][number];

/** Every goal name, for pasting into Plausible -> Settings -> Goals.
 *
 * Sorted, because the dashboard lists goals in creation order and comparing an
 * unsorted list against it by eye is how one gets missed. */
export const ALL_GOALS: AnalyticsGoal[] = (
  Object.keys(GOALS) as AnalyticsGoal[]
).sort();

/** Whether `goal` fires from a page load rather than from a reader's action. */
export function isPassiveGoal(goal: AnalyticsGoal): boolean {
  return "passive" in GOALS[goal] && GOALS[goal].passive === true;
}

// --- the help funnel ----------------------------------------------------

/** The six paths a reader can pick themselves into at the top of /pomoc.
 *
 * Closed, and typed, because the value is also the anchor the tile scrolls to:
 * a path that does not match a section id scrolls nowhere, and the breakdown
 * would name a section that is not on the page. */
export const HELP_PATHS = [
  "minuta",
  "wiem-cos",
  "sprawdzanie",
  "zespol",
  "pieniadze",
  "kod",
] as const;
export type HelpPath = (typeof HELP_PATHS)[number];

/** Every task the site can hand a reader itself, for `cta:task`'s `task`.
 *
 * The distinction that earns this its own goal: these end on a page of ours
 * with the reader able to do the thing, where `cta:volunteer-form`,
 * `cta:donate` and `cta:community` all end on somebody else's domain. */
export const HELP_TASKS = [
  "kolejka",
  "oswiadczenia",
  "fakty",
  "fakty-osoby",
  "qa",
  "zrodla",
  "dodaj-osobe",
  "dodaj-spolke",
  "zglos",
  "tabela",
  "udostepnij",
  "kontakt",
  "narzedzia",
] as const;
export type HelpTask = (typeof HELP_TASKS)[number];

// --- search -------------------------------------------------------------

/** What a search result can be, for `search:pick`'s `kind`.
 *
 * Wider than the node types the endpoint returns: „Lista wszystkich osób”, the
 * parties and the company categories are entries OmniSearch builds itself and
 * never asks the server about. */
export const SEARCH_PICK_KINDS = [
  "person",
  "place",
  "region",
  "party",
  "list",
  "category",
] as const;
export type SearchPickKind = (typeof SEARCH_PICK_KINDS)[number];

/** Only these three: /api/search filters on `type in ["person", "place",
 * "region"]`, so an article or a topic reaching the results would be a change
 * to the search rather than a case to handle here. The `NodeType` constraint is
 * what keeps the keys honest if one of them is ever renamed. */
const SEARCH_KINDS_BY_NODE_TYPE = {
  person: "person",
  place: "place",
  region: "region",
} as const satisfies Partial<Record<NodeType, SearchPickKind>>;

/** Which `kind` a search hit of `nodeType` is.
 *
 * A runtime lookup rather than an indexed type, because the type arrives over
 * the wire as a plain string - the endpoint returns whatever Firestore holds,
 * and a document with an unexpected `type` should still show up under some kind
 * rather than crash the search box. */
export function searchPickKind(nodeType: string | undefined): SearchPickKind {
  return (
    (SEARCH_KINDS_BY_NODE_TYPE as Record<string, SearchPickKind>)[
      nodeType ?? ""
    ] ?? "place"
  );
}

/** Whether the people a search found include unpublished ones, for
 * `search:performed`'s `unverified`. `all` only when there was something to
 * find: a search that found nothing is `none`, which `results` already says. */
export function unverifiedShare(
  results: number,
  unverified: number,
): "none" | "some" | "all" {
  if (unverified <= 0) return "none";
  return unverified >= results ? "all" : "some";
}

/** The things OmniSearch offers to create when it finds nothing. */
export type SearchProposeKind = "person" | "place" | "article";

/** How many results a search returned, as something a dashboard can group by.
 *
 * Bucketed rather than exact: the interesting distinctions are "nothing",
 * "a short list the reader can read" and "too many to choose from", and a
 * property with one value per possible count is a list rather than a breakdown.
 */
export function resultBucket(count: number): string {
  if (count === 0) return "none";
  if (count <= 4) return "1-4";
  if (count <= 20) return "5-20";
  return "21+";
}

// --- teasers and signing in ----------------------------------------------

/** Where a teaser is, for the `teaser:*` goals' `surface`. */
export const TEASER_SURFACES = ["osoba", "instytucja"] as const;
export type TeaserSurface = (typeof TEASER_SURFACES)[number];

/** What a teaser stands in for, for their `kind`: `profil` is the whole page
 * of a person nobody has published, `partia` the party of one. */
export const TEASER_KINDS = ["profil", "partia"] as const;
export type TeaserKind = (typeof TEASER_KINDS)[number];

/** Which of a teaser's buttons was clicked, for `teaser:click`'s `mode` - the
 * same values `login:success` reports. */
export type TeaserClickMode = "login" | "signup";

/** How a reader reached a teaser, for `teaser:shown`'s `from`. */
export type TeaserArrival = "search" | "link" | "entry";

/** How a reader left a teaser for another page, for `teaser:continued`'s
 * `via`. */
export type TeaserExit = "back" | "search" | "link";

/** Where a reader went from a teaser, for `teaser:continued`'s `to`: the kind
 * of page, never the page - a person's url is their name. */
export function teaserDestination(path: string): string {
  if (path === "/" || path === "") return "home";
  if (path.startsWith("/eksploruj/tabela")) return "tabela";
  const first = path.split("/")[1] ?? "";
  if (first === "osoba" || first === "instytucja" || first === "region") {
    return first;
  }
  return "inne";
}

/** The reasons a link to /login may give in `powod`, or a sign-in dialog in
 * `reason`, as `login:success` reports them. Closed, because the parameter is
 * in the url and anybody can type anything into it; a reason that is not here
 * is reported as `inne`. Add one here with the link or dialog that sends it. */
export const LOGIN_REASONS = [
  "profil-osoby",
  "partie-w-skladzie",
  "oswiadczenia",
] as const;
export type LoginReason = (typeof LOGIN_REASONS)[number];

/** `powod` off a /login url, as `login:success`'s `from`. */
export function loginReason(powod: unknown): string {
  return typeof powod === "string" &&
    (LOGIN_REASONS as readonly string[]).includes(powod)
    ? powod
    : "inne";
}

// --- /eksploruj/tabela filters -------------------------------------------

/** The name each of the table's url parameters is reported under.
 *
 * Keyed by url parameter rather than by control, because that is where the page
 * keeps its filter state: every control on the bar is a writable computed over
 * `route.query`, so one watcher over these keys sees every filter, every chip's
 * close button and every legacy spelling, and cannot drift when a control is
 * added or moved.
 *
 * Two pairs map onto one name: `parties`/`party` and `krs`/`place` are the same
 * filter under an older spelling that links minted before the rename still
 * carry. Paging, sorting and row count are deliberately absent - they are the
 * table's own state, not filters, and they have goals of their own.
 */
export const TABELA_FILTER_NAMES = {
  party: "party",
  parties: "party",
  teryt: "region",
  companyTeryt: "company-region",
  place: "company",
  krs: "company",
  election: "election",
  electionResult: "election-result",
  category: "category",
  currentlyEmployed: "currently-employed",
  minEmploymentDate: "employed-since",
  visibility: "visibility",
  hideVoted: "voted",
  minVotes: "min-votes",
} as const satisfies Record<string, string>;

export type TabelaFilterKey = keyof typeof TABELA_FILTER_NAMES;

const TABELA_FILTER_KEYS = Object.keys(
  TABELA_FILTER_NAMES,
) as TabelaFilterKey[];

/** A url query as the router hands it over: a string, a list, or nothing. */
type QueryValue = string | null | undefined | (string | null)[];
export type TabelaQuery = Partial<Record<string, QueryValue>>;

/** Whether `value` means the filter is on.
 *
 * An empty string and an empty array are both "off": `stringFilter` leaves a
 * cleared text filter as `""` rather than removing the key, and a multi-select
 * emptied down to nothing does the same. Counting those as filters would report
 * every reader who cleared one chip as still filtering. */
function isSet(value: QueryValue): boolean {
  if (value == null) return false;
  if (Array.isArray(value)) return value.some((entry) => !!entry);
  return value !== "";
}

/** The filters carrying a value in `query`, by reported name and deduplicated.
 *
 * Used for the arrival split - a reader who lands with one of these came from
 * search, a chip or a shared link, and wanted something specific. */
export function activeTabelaFilters(query: TabelaQuery): string[] {
  const names = new Set<string>();
  for (const key of TABELA_FILTER_KEYS) {
    if (isSet(query[key])) names.add(TABELA_FILTER_NAMES[key]);
  }
  return [...names].sort();
}

/** Comparable form of a query value, so `["pis"]` and `"pis"` are one filter.
 *
 * The router gives a single-valued parameter as a string and a repeated one as
 * an array, and which of the two a filter arrives as depends on how the url was
 * written rather than on what it means. */
function normalise(value: QueryValue): string {
  if (value == null) return "";
  return (Array.isArray(value) ? value : [value])
    .filter((entry): entry is string => !!entry)
    .join(",");
}

/** The filters a move from `before` to `after` touched, deduplicated.
 *
 * Deduplicated because of the shared keys above: switching an employer from a
 * `krs` link to a picked `place` changes two parameters and is one thing the
 * reader did. Clearing counts as changing - dropping the one party chip is
 * using the party filter - which is why „Wyczyść” is not routed through here;
 * it would report eight filters used by somebody who used none.
 */
export function tabelaFiltersChanged(
  before: TabelaQuery,
  after: TabelaQuery,
): string[] {
  const names = new Set<string>();
  for (const key of TABELA_FILTER_KEYS) {
    if (normalise(before[key]) !== normalise(after[key])) {
      names.add(TABELA_FILTER_NAMES[key]);
    }
  }
  return [...names].sort();
}
