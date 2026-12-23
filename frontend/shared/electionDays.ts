/** The day of the election a candidacy was in, for a page to show.
 *
 * The pipeline stores a candidacy under its year alone, as „2019-01-01” - the
 * year is all of its date a payload carries, and the date is part of what the
 * ingest recognises the candidacy by (see `createElection` in
 * server/api/ingest/person.post.ts), so it stays that way. The day is looked up
 * when the edge is read (`edgeFromDB` in server/utils/fetch.ts).
 *
 * It used to be looked up by the year alone, and three years held two of the
 * elections the site records: 2014 and 2024 a local and a European one, 2019 a
 * European one and the Sejm's. Every European candidacy of those years was
 * shown on the other election's day - Paweł Kobyliński's 2019 run on 13
 * October, the Sejm's, rather than on 26 May. And 2010's day was the
 * presidential election's, which the site holds no candidacy in, so all 2010
 * local candidacies were shown five months early.
 */

/** The elections the site holds candidacies in, as far as their day goes: the
 * Sejm and the Senate are elected together, and every local office together. */
export type ElectionKind = "parliament" | "european" | "local";

/** Each election's first round - the one a candidacy stands in. A mayor's
 * run-off is the same candidacy's second day, not a candidacy of its own, as
 * PKW's lists have it.
 *
 * The site holds no presidential candidacy - „Prezydent” among its offices is
 * a city's - so there are no presidential elections here. */
const ELECTION_DAYS: Record<ElectionKind, Readonly<Record<string, string>>> = {
  parliament: {
    "1989": "1989-06-04",
    "1991": "1991-10-27",
    "1993": "1993-09-19",
    "1997": "1997-09-21",
    "2001": "2001-09-23",
    "2005": "2005-09-25",
    "2007": "2007-10-21",
    "2011": "2011-10-09",
    "2015": "2015-10-25",
    "2019": "2019-10-13",
    "2023": "2023-10-15",
  },
  european: {
    "2004": "2004-06-13",
    "2009": "2009-06-07",
    "2014": "2014-05-25",
    "2019": "2019-05-26",
    "2024": "2024-06-09",
  },
  local: {
    "1990": "1990-05-27",
    "1994": "1994-06-19",
    "1998": "1998-10-11",
    "2002": "2002-10-27",
    "2006": "2006-11-12",
    "2010": "2010-11-21",
    "2014": "2014-11-16",
    "2018": "2018-10-21",
    "2024": "2024-04-07",
  },
};

/** The last day of the term each election opened. One without a day here is
 * running: its day is added with the next election's above.
 *
 * - Local: four years from the vote, five since 2018 (ustawa o samorządzie
 *   gminnym, art. 16; a town head's term ends with the council's, art. 26 ust.
 *   2). The one of 2018 was prolonged by statute (Dz.U. 2022 poz. 2418, art. 1).
 * - The Sejm and the Senate: the day before the next Sejm first sits
 *   (Konstytucja, art. 98 ust. 1), off „Kadencje Senatu w latach 1989-2026” of
 *   the Kancelaria Senatu, which has the terms from before 1997 too.
 * - The European Parliament: the day before the next one first sits (Act of 20
 *   September 1976, art. 5), as its pages of members date a term. */
const TERM_ENDS: Record<ElectionKind, Readonly<Record<string, string>>> = {
  parliament: {
    "1989": "1991-11-25",
    "1991": "1993-05-31",
    "1993": "1997-10-20",
    "1997": "2001-10-18",
    "2001": "2005-10-18",
    "2005": "2007-11-04",
    "2007": "2011-11-07",
    "2011": "2015-11-11",
    "2015": "2019-11-11",
    "2019": "2023-11-12",
  },
  european: {
    "2004": "2009-07-13",
    "2009": "2014-06-30",
    "2014": "2019-07-01",
    "2019": "2024-07-15",
  },
  local: {
    "1990": "1994-05-27",
    "1994": "1998-06-19",
    "1998": "2002-10-11",
    "2002": "2006-10-27",
    "2006": "2010-11-12",
    "2010": "2014-11-21",
    "2014": "2018-11-16",
    "2018": "2024-04-30",
  },
};

/** Where to look for the day of a candidacy stored without its office: 1,549
 * of the 16,880 live ones on the 2026-10-15 export, from the uploads before
 * the ingest wrote one, and hand-made ones whose form left it empty.
 *
 * The European election comes last because, in every year it shares, it is
 * the smaller list by far: of the 42 such candidacies of 2019, 35 are in PKW's
 * Sejm or Senate lists and 3 to 5 in the European one. In a year with one
 * election, the order makes no difference. */
const UNNAMED_OFFICE_ORDER: readonly ElectionKind[] = [
  "parliament",
  "local",
  "european",
];

export function electionKind(
  position: string | null | undefined,
): ElectionKind | null {
  if (!position) return null;
  if (position === "Sejm" || position === "Senat") return "parliament";
  if (position === "Parlament Europejski") return "european";
  // Every other office the site names is a local one - „Samorząd”, the
  // pipeline's word for any of them, too (`LOCAL_OFFICES` in
  // server/utils/edges.ts).
  return "local";
}

/** Every kind of election held in `year`: one in most years, two in 2014 and
 * 2024 (local and European) and in 2019 (European and parliamentary), none in
 * a year with no election the site records.
 *
 * What says which election a candidacy stored without its office was for, when
 * nothing else does: in 2023 there was only the Sejm's and the Senate's, so a
 * 2023 candidacy is a parliamentary one, while a 2019 one could be either
 * (`misfiledRunOf` in server/utils/edges.ts). */
export function electionKindsIn(year: string): ElectionKind[] {
  return (Object.keys(ELECTION_DAYS) as ElectionKind[]).filter(
    (kind) => ELECTION_DAYS[kind][year] !== undefined,
  );
}

/** The year of a date that says nothing finer: the ingest's „2019-01-01”, or a
 * bare „2019” from the edit form. No election is held on New Year's Day, so
 * the first can only be the ingest's. Null for a date that names a month or a
 * day. */
function yearOnly(startDate: string): string | null {
  return /^(\d{4})(?:-01-01)?$/.exec(startDate)?.[1] ?? null;
}

/** The day to show for a candidacy whose `start_date` is `startDate`.
 *
 * A date that names a day is somebody's - a reviewer's correction in the edit
 * dialog, a by-election typed in by hand - and is shown as it is; only a year
 * is turned into a day. A year with no day known for it, and a by-election's,
 * stays a year: the first of January is never right. */
export function candidacyDay(
  startDate: string,
  position?: string | null,
  byElection?: boolean | null,
): string {
  const year = yearOnly(startDate);
  if (!year) return startDate;
  if (byElection) return year;
  const kind = electionKind(position);
  for (const each of kind ? [kind] : UNNAMED_OFFICE_ORDER) {
    const day = ELECTION_DAYS[each][year];
    if (day) return day;
  }
  return year;
}

/** The dates a stored relation is served with. A candidacy's are its
 * election's day at both ends; the day the mandate it won ended is not one of
 * them (`mandateEnd`), and the days it was held are drawn by the history card
 * alone (`mandateSpell`). */
export function shownDates(edge: {
  type?: string;
  start_date?: string;
  end_date?: string;
  position?: string;
  by_election?: boolean;
}): { start_date?: string; end_date?: string } {
  if (edge.type !== "election") {
    return { start_date: edge.start_date, end_date: edge.end_date };
  }
  const day = edge.start_date
    ? candidacyDay(edge.start_date, edge.position, edge.by_election)
    : undefined;
  return { start_date: day, end_date: day };
}

/** The day the mandate won in a candidacy ended before its term did
 * (`Edge.end_date`), or null where the edge says none did.
 *
 * An end on or before the candidacy's own day is no mandate's: it is the day
 * the edit form saved back from a row that drew it as the end, as 10 of the 13
 * live candidacies with an end did on the 2026-11-29 export. */
export function mandateEnd(
  endDate: unknown,
  startDate: unknown,
  position?: unknown,
  byElection?: unknown,
): string | null {
  if (typeof endDate !== "string" || !endDate) return null;
  if (typeof startDate === "string" && startDate) {
    const day = candidacyDay(
      startDate,
      typeof position === "string" ? position : null,
      byElection === true,
    );
    if (endDate <= startDate || endDate <= day) return null;
  }
  return endDate;
}

/** The `end_reason` of a seat KBW lists as given up with neither a day nor a
 * reason: it was not held to the end of its term, and there is no more to say
 * of it. Mirrors `UNKNOWN_END_REASON` in data/pipelines/src/entities/kbw.py. */
export const UNKNOWN_END_REASON = "nieznany";

/** One general election, the way /eksploruj/tabela filters people by it:
 * `parliament-2023`, `local-2024`, `european-2019`.
 *
 * A kind and a year and nothing finer. The Sejm and the Senate are elected on
 * one day and every local office on another, so „who ran in 2023” is one
 * question whichever chamber the answer stood for - and an office is not a
 * reliable thing to split on anyway, with 11,255 of the 19,518 live candidacies
 * on the 2026-10-26 export still filed under the pipeline's bare „Samorząd”. */
export type ElectionKey = `${ElectionKind}-${string}`;

/** The election a candidacy stood in, or null where there is none to name: a
 * by-election, which is a contest of its own; a date with no year; a year in
 * which no election of the candidacy's kind was held.
 *
 * Read the way `candidacyDay` reads it, so that a person listed under an
 * election is one whose page dates the run to that election's day: the office
 * settles the kind, and a candidacy stored without one goes to the first kind
 * in `UNNAMED_OFFICE_ORDER` held that year. Unlike `candidacyDay`, a date that
 * names a day still counts by its year - it is somebody's correction of the
 * same run, like the 21 April 2024 of a mayor's run-off. */
export function candidacyElection(
  startDate: string | null | undefined,
  position?: string | null,
  byElection?: boolean | null,
): ElectionKey | null {
  if (byElection) return null;
  const year = /^(\d{4})/.exec(startDate ?? "")?.[1];
  if (!year) return null;
  const kind = electionKind(position);
  for (const each of kind ? [kind] : UNNAMED_OFFICE_ORDER) {
    if (ELECTION_DAYS[each][year]) return `${each}-${year}`;
  }
  return null;
}

/** A candidacy as a page is served it, as much of it as `mandateSpell` reads. */
type ServedRun = {
  type?: string;
  /** Whose run it is. */
  source?: string;
  start_date?: string;
  position?: string | null;
  by_election?: boolean | null;
  elected?: boolean | null;
  seat_from?: string;
  mandate_end?: string;
  end_reason?: string;
};

/** The days a mandate was held: from the election, or the day the seat was
 * taken over from the list, to the day it ended. Where nothing says that it
 * ended early, that is the end of its term, and no end while the term runs.
 *
 * Undefined for any other relation, and for a seat that ended early on a day
 * nobody recorded: one with a reason and no day, or one the person left for
 * another of `runs` (`leftFor`).
 *
 * For drawing only. Whatever counts posts reads a relation's own dates, and a
 * candidacy's are its election's day at both ends (`shownDates`). */
export function mandateSpell(
  run: ServedRun,
  runs: readonly ServedRun[],
): { start?: string; end?: string } | undefined {
  if (run.type !== "election" || run.elected !== true) return undefined;
  const start = run.seat_from || run.start_date;
  if (run.mandate_end) return { start, end: run.mandate_end };
  if (run.end_reason) return undefined;
  const term = termOf(run);
  if (!term || runs.some((other) => leftFor(run, term, other))) {
    return undefined;
  }
  return { start, end: term.end };
}

type Term = { kind: ElectionKind; year: string; end?: string };

/** The term a candidacy stood for, or null for an election the site has no day
 * for (`candidacyElection`). */
function termOf(run: ServedRun): Term | null {
  const election = candidacyElection(
    run.start_date,
    run.position,
    run.by_election,
  );
  if (!election) return null;
  const [kind, year] = election.split("-") as [ElectionKind, string];
  return { kind, year, end: TERM_ENDS[kind][year] };
}

const TOWN_HEADS: ReadonlySet<string> = new Set([
  "Wójt",
  "Burmistrz",
  "Prezydent",
]);

/** Whether the seat of `run` was left for the one the same person won in
 * `other`, since nobody may hold two: the town hall, for a councillor elected to
 * both on one day, or a seat won inside this one's term in an election of
 * another kind. */
function leftFor(run: ServedRun, term: Term, other: ServedRun): boolean {
  if (other.source !== run.source) return false;
  if (other.type !== "election" || other.elected !== true) return false;
  const next = termOf(other);
  if (!next) return false;
  if (next.kind === term.kind) {
    return (
      next.year === term.year &&
      TOWN_HEADS.has(other.position ?? "") &&
      !TOWN_HEADS.has(run.position ?? "")
    );
  }
  const won = other.start_date ?? "";
  const since = run.seat_from || run.start_date || "";
  return won > since && (!term.end || won < term.end);
}

/** What each kind of election is called: by what it elected where that is
 * one body or two, and by its usual name where it is every local office at
 * once. Szymon picked these over „Parlamentarne 2023” with „Sejm i Senat” on a
 * second line (board round election-filter-r1, 2026-10-27): the chamber is
 * what a reader looks for. */
const KIND_NAMES: Record<ElectionKind, string> = {
  parliament: "Sejm i Senat",
  local: "Samorządowe",
  european: "Parlament Europejski",
};

export interface ElectionOption {
  value: ElectionKey;
  /** „Sejm i Senat 2023”: the entry in the menu, and the chip once picked. */
  title: string;
}

/** Every election `candidacyElection` can name, newest first - the order a
 * reader looks for them in, since the last two are what most searches are
 * about.
 *
 * All of them, including the few no page holds a candidacy in yet: the night's
 * payloads on 2026-10-26 carried runs from 1991, 1993, 1994 and 1997 for pages
 * the site has not sent them to, so an election with nobody under it today is
 * one the backlog has not reached, not one the site does not cover. */
export const electionOptions: readonly ElectionOption[] = (
  Object.keys(ELECTION_DAYS) as ElectionKind[]
)
  .flatMap((kind) =>
    Object.entries(ELECTION_DAYS[kind]).map(([year, day]) => ({
      day,
      option: {
        value: `${kind}-${year}` as ElectionKey,
        title: `${KIND_NAMES[kind]} ${year}`,
      },
    })),
  )
  .sort((a, b) => b.day.localeCompare(a.day))
  .map(({ option }) => option);

/** „Sejm i Senat 2023” for a key, as the menu names it; null for anything
 * that is not one - a key typed into a url by hand, or one from a later
 * version of the list. */
export function electionName(key: string): string | null {
  const match = /^(parliament|local|european)-(\d{4})$/.exec(key);
  if (!match) return null;
  const kind = match[1] as ElectionKind;
  if (!ELECTION_DAYS[kind][match[2]!]) return null;
  return `${KIND_NAMES[kind]} ${match[2]}`;
}

/** What became of a person in an election: a seat won with any of their runs
 * in it, or every run they stood in lost. */
export type ElectionResult = "won" | "lost";

/** The key for a result, stored beside the bare one in
 * `NodeEdgeStats.elections` - „parliament-2023:won” - so that one
 * `array-contains-any` answers „ran”, „won” and „lost” alike. */
export function electionResultKey(key: string, result: ElectionResult): string {
  return `${key}:${result}`;
}

/** The three answers the filter offers, in the order it offers them. `all` is
 * the default and never reaches the url. */
export const electionResultOptions = [
  { value: "all", title: "Kandydowali" },
  { value: "won", title: "Wygrali" },
  { value: "lost", title: "Przegrali" },
] as const;
