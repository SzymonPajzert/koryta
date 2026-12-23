/** Who runs publicly owned hospitals and who sits on their supervisory boards,
 * by party.
 *
 * The pure half of /api/stats/hospitals: everything here takes rows and returns
 * rows, so the rules can be tested without a Firestore. The handler does the
 * reading.
 *
 * THE DISTINCTION THIS EXISTS FOR. A hospital run as a spółka has a rada
 * nadzorcza, whose members may be paid - KSH art. 222(1) § 1 says a
 * wynagrodzenie "może zostać przyznane", the uchwała wspólników sets it, and
 * the ustawa z 9 czerwca 2016 r. caps it. A hospital run as a samodzielny
 * publiczny zakład opieki zdrowotnej has a rada społeczna instead, and the
 * ustawa o działalności leczniczej gives its members neither wynagrodzenie nor
 * dieta - art. 48 ust. 9-10 allow only a reimbursement of wages a member
 * actually lost by attending, and only when their employer gave them unpaid
 * leave for it. Counting the two together would report a few thousand unpaid
 * seats as paid ones.
 *
 * The register is the only thing that can tell them apart, and rejestr.io -
 * where the edges come from - cannot: it labels every supervisory connection
 * KRS_SUPERVISION, which the scrapers map to the literal role "Rada Nadzorcza",
 * rada społeczna members included. So the edge says *that* somebody supervises
 * and the company's `supervisoryOrgan` says *what they sit on*. Both are needed.
 *
 * `supervisoryOrgan`, not `supervisoryBody`. The two are different readings of
 * the register and only this one is fine enough for a page that reports boards:
 * `supervisoryBody` comes from the legal form and answers a yes/no about pay,
 * which is what the employment counters need, while this comes from
 * `dzial2.organNadzoru` and can name a komisja rewizyjna or say the entry filed
 * nothing. See `shared/companyOrgans.ts`.
 *
 * WHY THE RULE IS AN ALLOWLIST. Most SPZOZ file no organ with KRS at all - the
 * rada społeczna is created by statute, not by the entry - so "everything
 * except a rada społeczna" would quietly readmit hundreds of unpaid boards.
 * Only `supervisoryOrgan === "rada_nadzorcza"` counts as paid; everything else,
 * absent included, is reported separately and left out of the breakdown.
 *
 * WHO RUNS IT is a group of its own, at every one of these hospitals: somebody
 * is paid to run it whatever supervises it. See `isManagementRole`.
 *
 * Seats, not money. Nothing in the database holds a remuneration: the 2016 act
 * sets a ceiling and the actual figure lives in each spółka's uchwała. What can
 * be counted is who holds a seat that is paid at all.
 */

import { asArray, pageIsPublic } from "~~/shared/model";
import { canonicalParty, OTHER_PARTY } from "~~/shared/misc";
import {
  supervisoryOrgans,
  type SupervisoryOrgan,
} from "~~/shared/companyOrgans";
import { wojewodztwoLabel, wojewodztwoOf } from "~~/shared/teryt";

/** A place node, as much of it as this endpoint reads.
 *
 * `region` is not on the node. A company's seat is an edge from the region that
 * holds it, so the handler resolves it and hands it in here - which keeps this
 * half of the endpoint a pure function of rows, the way the rest of it is. */
export type HospitalPlaceRow = {
  id: string;
  name?: string;
  categories?: string[] | Record<string, string>;
  legalForm?: string;
  supervisoryOrgan?: string;
  isPublic?: boolean;
  published?: unknown;
  deleted?: unknown;
  /** TERYT of the region this hospital is seated in, at whatever depth the
   * register gave - a gmina, a powiat, or a województwo. Rolled up to the
   * two-digit województwo here. */
  regionTeryt?: string;
};

/** An `employed` edge: `source` is the person, `target` the institution, and
 * `name` the role, which is where the person ingest puts it. */
export type BoardEdgeRow = {
  source?: string;
  target?: string;
  name?: string;
  end_date?: string;
  published?: unknown;
  deleted?: unknown;
};

/** A person node, as much of it as this endpoint reads. */
export type BoardPersonRow = {
  id: string;
  name?: string;
  parties?: string[] | Record<string, string>;
  published?: unknown;
  deleted?: unknown;
};

/** The sentinel the rest of the site already uses for "no party", so a link
 * built out of this response lands on the filter the table understands - see
 * `applyPartiesFilter` in server/utils/fetch.ts. */
export const NO_PARTY = "__NONE__";

/** What a breakdown sorts parties on first, ahead of their seats: the parties
 * the site names, then „Inne”, then the sentinel. The last two are the
 * breakdown's greys - a tie to some party, and none on record - so a chart
 * drawn straight off the list opens with the parties it names and ends with
 * its greys side by side, whatever their sizes. */
const partyTail = (party: string) =>
  party === NO_PARTY ? 2 : party === OTHER_PARTY ? 1 : 0;

/** Where a hospital goes when the register does not place it in any region.
 *
 * Not two digits, deliberately: `/eksploruj/tabela?companyTeryt=` would take
 * this value and answer with an empty table, so the composable can tell the
 * difference and omit the link rather than offering a dead one. Production has
 * no such hospital today - all 482 resolve - but a newly ingested one has no
 * seat edge until the region pass runs, and it must not vanish from a page
 * whose whole point is what is missing. */
export const NO_REGION = "__NOREGION__";

export type PartySeats = {
  /** A party as it is stored on the person node, or `NO_PARTY`. */
  party: string;
  /** Seats held by somebody carrying this party. A person with two parties is
   * counted under both, so these sum to more than the group's `seats`;
   * `seatsWithParty` is the honest denominator for a share. */
  seats: number;
  people: number;
  hospitals: number;
};

export type HospitalRow = {
  id: string;
  name: string;
  /** Null when the scrapers have not looked at this company since the field was
   * added, as opposed to `"brak"`, which means KRS names no organ. */
  supervisoryOrgan: SupervisoryOrgan | null;
  legalForm: string | null;
  seats: number;
  /** People the register seats on this board whom nobody has reviewed. A count,
   * for the same reason `SupervisoryGroup.unreviewed` is - and the reason a
   * hospital with no reviewed seat is still worth a row: it is the work. */
  unreviewed: number;
  /** Parties seated on this board, most seats first. Describes `seats` only. */
  parties: string[];
  /** Seats by party, so one chart can break a hospital down the way it breaks a
   * województwo down. `parties` is this list's keys, kept for callers that only
   * want the chips. */
  byParty: PartySeats[];
};

/** One województwo's share of a group, as /eksploruj/szpitale draws it.
 *
 * THE RULE THIS TYPE ENFORCES. `byParty` describes `seats` and only `seats` -
 * the seats an editor has published. `unreviewed` is a bare count and carries
 * no breakdown of any kind, because the party on an unreviewed person comes
 * from a name match nobody approved. There is deliberately no `unreviewedByParty`
 * here: the numbers do not exist on this object, so no view built on it can
 * leak them, however it is drawn.
 */
export type RegionRow = {
  /** Two digits. The województwo is the coarsest TERYT level and the only one
   * the register fills in for every hospital. */
  teryt: string;
  name: string;
  /** Publicly owned hospitals seated here, whatever supervises them. */
  hospitals: number;
  /** ...of which are supervised by the organ this group counts. */
  groupHospitals: number;
  /** ...of which have at least one published seat. */
  hospitalsWithSeats: number;
  /** Seats an editor has published. What `byParty` breaks down. */
  seats: number;
  /** People the register puts on these boards whom nobody has reviewed.
   * A COUNT, and nothing else - see the note on this type. */
  unreviewed: number;
  /** Of `seats`, those held by somebody with a party on their published node. */
  seatsWithParty: number;
  /** Party breakdown of `seats`. Never of `unreviewed`. */
  byParty: PartySeats[];
};

/** The seats of one kind at a set of hospitals. */
export type SeatGroup = {
  hospitals: number;
  /** Hospitals in this group with at least one seat on record. The rest are the
   * denominator that stops a party looking clean when it is only unobserved. */
  hospitalsWithSeats: number;
  /** Seats currently held. One person on one board is one seat, however many
   * spells the database records for them. */
  seats: number;
  /** Seats the database says somebody has left. Reported rather than counted:
   * an odpis aktualny only ever names the sitting board. */
  endedSeats: number;
  /** Of `seats`, those held by somebody with a party on their node. */
  seatsWithParty: number;
  /** People the register puts on these boards whom nobody has reviewed - the
   * seats that exist in the database but are not visible on the site.
   *
   * A COUNT. It is never broken down, here or anywhere downstream: the party
   * stored against an unreviewed person is an unapproved name match, and
   * publishing a party breakdown of it would state as fact the very thing an
   * editor has not yet checked. `buildHospitalStats` reads `parties` only from
   * people passing `pageIsPublic`, so those attributions never leave the
   * server, and this field is the only thing said about them.
   */
  unreviewed: number;
  byParty: PartySeats[];
  rows: HospitalRow[];
  /** The same group split by województwo, most seats known first. */
  byRegion: RegionRow[];
};

export type SupervisoryGroup = SeatGroup & {
  /** The organ kinds counted here, so the page can name what it shows without
   * hardcoding the split a second time. */
  kinds: SupervisoryOrgan[];
};

export type HospitalStats = {
  /** When the numbers were computed, so a cached page can say how fresh it is. */
  generatedAt: string;
  /** Every publicly owned hospital in the database, whatever supervises it. */
  hospitals: number;
  /** Who runs them: the zarząd of a spółka, the director of an SPZOZ. `rows` is
   * only the hospitals with a published one. Nearly every other has a single
   * person nobody has reviewed, and `byRegion` counts those. */
  management: SeatGroup;
  /** Boards whose seats are, as a rule, paid. This is the breakdown the page is
   * about. */
  paid: SupervisoryGroup;
  /** Boards whose seats are not paid. Counted and returned so that the
   * exclusion can be shown rather than silently applied. */
  unpaid: SupervisoryGroup;
  /** Everything else: a hospital KRS records no supervisory organ for, one the
   * scrapers have not read since the field was added, and the few whose organ
   * is neither. Out of both breakdowns because there is no evidence either
   * way, so the page gets their number and no rows. */
  other: Pick<SupervisoryGroup, "kinds" | "hospitals">;
};

const PAID_KINDS: SupervisoryOrgan[] = ["rada_nadzorcza"];
const UNPAID_KINDS: SupervisoryOrgan[] = ["rada_spoleczna"];
const OTHER_KINDS: SupervisoryOrgan[] = supervisoryOrgans.filter(
  (kind) => !PAID_KINDS.includes(kind) && !UNPAID_KINDS.includes(kind),
);

/** Whether a place is a hospital this page counts.
 *
 * `isPublic === true` rather than `publicSectorKnown`: only `true` asserts
 * public ownership, and this page is a claim about public money. It costs
 * coverage - KRS does not publish the shareholders of a spółka akcyjna unless
 * there is exactly one, so some genuinely samorządowe hospitals read as unknown
 * and are missing here. That is the right way round for a page that names
 * people.
 */
export function isPublicHospital(place: HospitalPlaceRow): boolean {
  if (!pageIsPublic(place)) return false;
  if (place.isPublic !== true) return false;
  return asArray<string>(place.categories).includes("szpitale");
}

/** Whether an employment role is a seat on a supervisory board.
 *
 * The roles the KRS pipeline writes are "Zarząd", "Rada Nadzorcza", "Prokurent"
 * and "Pełnomocnik"; a human filling in the relation form can type anything.
 * Matched on the front of the string, with case and spacing folded, so that
 * "Rada Nadzorcza (przewodniczący)" and a stray double space both count.
 *
 * "Rada Społeczna" is accepted against the day the scrapers start labelling
 * those correctly. Today they do not, which is precisely why the paid/unpaid
 * split is decided by the company's `supervisoryOrgan` and not here.
 */
export function isSupervisoryRole(role: string | undefined): boolean {
  if (!role) return false;
  const folded = role.toUpperCase().replace(/\s+/g, " ").trim();
  return (
    folded.startsWith("RADA NADZORCZA") ||
    folded.startsWith("RADA SPOŁECZNA") ||
    folded.startsWith("RADA SPOLECZNA")
  );
}

/** Whether an employment role is a post running the hospital.
 *
 * "Zarząd" is what the KRS pipeline writes for whoever represents an entry: the
 * board of a spółka and the director of an SPZOZ alike. The other words are the
 * same posts typed by a person. A bare "dyrektor" is the head of the hospital;
 * a "dyrektor ds. administracyjnych" or a "wicedyrektor" runs a part of it and
 * does not count.
 */
export function isManagementRole(role: string | undefined): boolean {
  const folded = (role ?? "").toUpperCase().replace(/\s+/g, " ").trim();
  return /^((CZŁONEK )?ZARZ[ĄA]DU?|(WICE)?PREZES)( |$)|^DYREKTOR$/.test(folded);
}

function supervisoryOrganOf(place: HospitalPlaceRow): SupervisoryOrgan | null {
  const value = place.supervisoryOrgan as SupervisoryOrgan | undefined;
  return value && supervisoryOrgans.includes(value) ? value : null;
}

type Seat = { placeId: string; personId: string };

/** The seats an edge set describes, deduplicated: those on a supervisory board,
 * or those whose role `counts` picks.
 *
 * One person on one board is one seat: the database can hold two `employed`
 * edges for the same person and hospital - a spell recorded twice, or a
 * re-appointment after a break - and counting both would inflate a board past
 * its own size. An ended spell is returned separately rather than counted: an
 * odpis aktualny only names the sitting board, so somebody with an end date has
 * left. If they also hold an open spell, the open one wins.
 *
 * `unreviewed` is the third bucket and the one /eksploruj/szpitale is mostly
 * made of: a sitting seat the register asserts and no editor has published.
 * It is deliberately a list of the same `Seat` shape rather than a number, so
 * that the caller can attribute it to a hospital and a region - but nothing
 * downstream ever reads a party off it, because the person behind it has not
 * been checked. A pair holding both a draft and a published open spell counts
 * as reviewed, not as backlog.
 */
export function boardSeats(
  edges: BoardEdgeRow[],
  today: string,
  counts: (role: string | undefined) => boolean = isSupervisoryRole,
): { current: Seat[]; ended: Seat[]; unreviewed: Seat[] } {
  const current = new Map<string, Seat>();
  const ended = new Map<string, Seat>();
  const unreviewed = new Map<string, Seat>();

  for (const edge of edges) {
    if (!edge.source || !edge.target) continue;
    if (!counts(edge.name)) continue;
    // An approved removal is not backlog - there is nothing left to review.
    if (edge.deleted === true) continue;

    const key = `${edge.target}|${edge.source}`;
    const seat = { placeId: edge.target, personId: edge.source };
    const over = !!edge.end_date && edge.end_date < today;

    if (!pageIsPublic(edge)) {
      // A spell the register says is over is not work waiting to be done.
      if (!over) unreviewed.set(key, seat);
      continue;
    }
    if (over) ended.set(key, seat);
    else current.set(key, seat);
  }

  for (const key of current.keys()) {
    ended.delete(key);
    unreviewed.delete(key);
  }

  return {
    current: [...current.values()],
    ended: [...ended.values()],
    unreviewed: [...unreviewed.values()],
  };
}

/** What to call a województwo row.
 *
 * The region nodes spell the sixteen inconsistently - some carry the
 * "Województwo" prefix and some are the bare adjective - so the name goes
 * through the same normaliser the explore filters use. A code with no node
 * behind it keeps its digits: a row that cannot be named is still a real
 * backlog, and dropping it would quietly shrink the totals. */
function regionName(
  teryt: string,
  names: Record<string, string> | undefined,
): string {
  if (teryt === NO_REGION) return "Bez regionu w bazie";
  const name = names?.[teryt];
  return name ? wojewodztwoLabel(name) : `Województwo ${teryt}`;
}

/** Seats by party while they are being counted. Sets rather than counters
 * because a person can hold three seats and the same party can reach one
 * hospital through several of them. */
type Tally = Map<
  string,
  { seats: number; people: Set<string>; hospitals: Set<string> }
>;

function addSeat(tally: Tally, party: string, seat: Seat) {
  const entry = tally.get(party) ?? {
    seats: 0,
    people: new Set<string>(),
    hospitals: new Set<string>(),
  };
  entry.seats++;
  entry.people.add(seat.personId);
  entry.hospitals.add(seat.placeId);
  tally.set(party, entry);
}

/** A tally as the response carries it.
 *
 * The sentinel sorts last whatever its size, so that a chart drawn straight
 * off this list opens with parties rather than with the bucket for everyone we
 * could not place - and „Inne” just before it. */
function partySeats(tally: Tally): PartySeats[] {
  return [...tally.entries()]
    .map(([party, entry]) => ({
      party,
      seats: entry.seats,
      people: entry.people.size,
      hospitals: entry.hospitals.size,
    }))
    .sort(
      (a, b) =>
        partyTail(a.party) - partyTail(b.party) ||
        b.seats - a.seats ||
        a.party.localeCompare(b.party),
    );
}

/** The województwo a hospital is seated in, or `NO_REGION`. */
const wojOf = (place: HospitalPlaceRow): string =>
  wojewodztwoOf(place.regionTeryt ?? "") ?? NO_REGION;

/** One group of seats, counted by party, by województwo and by hospital - all
 * from the same loops, so no row can drift from the total it belongs to.
 *
 * `places` are the hospitals the group covers; a seat anywhere else is left
 * out. */
function countGroup(
  places: HospitalPlaceRow[],
  seats: ReturnType<typeof boardSeats>,
  known: {
    /** Each published person's parties, by person id. */
    parties: Map<string, string[]>;
    /** Public hospitals per województwo, whatever supervises them. */
    hospitalsPerWoj: Map<string, number>;
    wojewodztwoNames?: Record<string, string>;
  },
): SeatGroup {
  const group: SeatGroup = {
    hospitals: places.length,
    hospitalsWithSeats: 0,
    seats: 0,
    endedSeats: 0,
    seatsWithParty: 0,
    unreviewed: 0,
    byParty: [],
    rows: [],
    byRegion: [],
  };
  const groupTally: Tally = new Map();
  const regions = new Map<string, { row: RegionRow; tally: Tally }>();
  const boards = new Map<
    string,
    { row: HospitalRow; tally: Tally; region: { row: RegionRow; tally: Tally } }
  >();

  for (const place of places) {
    const teryt = wojOf(place);
    const region = regions.get(teryt) ?? {
      row: {
        teryt,
        name: regionName(teryt, known.wojewodztwoNames),
        hospitals: known.hospitalsPerWoj.get(teryt) ?? 0,
        groupHospitals: 0,
        hospitalsWithSeats: 0,
        seats: 0,
        unreviewed: 0,
        seatsWithParty: 0,
        byParty: [],
      },
      tally: new Map(),
    };
    region.row.groupHospitals++;
    regions.set(teryt, region);
    boards.set(place.id, {
      row: {
        id: place.id,
        name: place.name ?? place.id,
        supervisoryOrgan: supervisoryOrganOf(place),
        legalForm: place.legalForm ?? null,
        seats: 0,
        unreviewed: 0,
        parties: [],
        byParty: [],
      },
      tally: new Map(),
      region,
    });
  }

  for (const seat of seats.current) {
    const board = boards.get(seat.placeId);
    if (!board) continue;
    const { row, region } = board;
    if (row.seats === 0) {
      group.hospitalsWithSeats++;
      region.row.hospitalsWithSeats++;
    }
    group.seats++;
    region.row.seats++;
    row.seats++;

    const held = known.parties.get(seat.personId) ?? [];
    if (held.length > 0) {
      group.seatsWithParty++;
      region.row.seatsWithParty++;
    }
    // A person with no party still holds the seat, so it is counted under the
    // sentinel rather than dropped: a breakdown showing only the seats it could
    // attribute would overstate every party's share of the board.
    for (const party of held.length > 0 ? held : [NO_PARTY]) {
      addSeat(groupTally, party, seat);
      addSeat(region.tally, party, seat);
      addSeat(board.tally, party, seat);
    }
  }

  for (const seat of seats.ended) {
    if (boards.has(seat.placeId)) group.endedSeats++;
  }
  // Counted, never attributed. `known.parties` is not consulted here and must
  // not be: the person behind an unreviewed seat is a draft, and their stored
  // party is an unapproved match.
  for (const seat of seats.unreviewed) {
    const board = boards.get(seat.placeId);
    if (!board) continue;
    group.unreviewed++;
    board.region.row.unreviewed++;
    board.row.unreviewed++;
  }

  group.byParty = partySeats(groupTally);
  group.rows = [...boards.values()]
    .map(({ row, tally }) => {
      const byParty = partySeats(tally);
      return { ...row, parties: byParty.map(({ party }) => party), byParty };
    })
    .sort((a, b) => b.seats - a.seats || a.name.localeCompare(b.name));
  group.byRegion = [...regions.values()]
    .map(({ row, tally }) => ({ ...row, byParty: partySeats(tally) }))
    // Everything known first, biggest backlog at the top of it - the page
    // sorts for itself, but an unsorted list would make the default arbitrary.
    .sort(
      (a, b) =>
        Number(a.teryt === NO_REGION) - Number(b.teryt === NO_REGION) ||
        b.seats + b.unreviewed - (a.seats + a.unreviewed) ||
        a.name.localeCompare(b.name, "pl"),
    );
  return group;
}

/** The whole response, from the three collections it takes to build it.
 *
 * `today` is passed in rather than read off the clock, so that a test can say
 * which spells are over.
 */
export function buildHospitalStats(input: {
  places: HospitalPlaceRow[];
  edges: BoardEdgeRow[];
  people: BoardPersonRow[];
  generatedAt: string;
  today: string;
  /** Województwo name by two-digit TERYT. The handler reads the sixteen region
   * nodes; a code missing from here falls back to its own digits rather than
   * dropping the row, because a nameless region is still a real backlog. */
  wojewodztwoNames?: Record<string, string>;
}): HospitalStats {
  const hospitals = input.places.filter(isPublicHospital);
  const hospitalsPerWoj = new Map<string, number>();
  for (const place of hospitals) {
    const woj = wojOf(place);
    hospitalsPerWoj.set(woj, (hospitalsPerWoj.get(woj) ?? 0) + 1);
  }

  // Only people who have a page of their own are attributed. An unpublished
  // person node is a draft nobody has checked; the seat still counts, it just
  // lands under "no party" rather than under a party read off a draft.
  const parties = new Map<string, string[]>();
  for (const person of input.people) {
    if (!pageIsPublic(person)) continue;
    // A Set, and canonicalised before it: somebody whose node carries both
    // "SLD" and "Nowa Lewica" holds ONE seat and must add one to the merged
    // key, not two. See `partyAliases`.
    parties.set(person.id, [
      ...new Set(
        asArray<string>(person.parties)
          .filter((party) => !!party)
          .map(canonicalParty),
      ),
    ]);
  }

  const known = {
    parties,
    hospitalsPerWoj,
    wojewodztwoNames: input.wojewodztwoNames,
  };
  const councils = boardSeats(input.edges, input.today);
  const supervisedBy = (kinds: SupervisoryOrgan[]): SupervisoryGroup => ({
    kinds,
    ...countGroup(
      hospitals.filter((place) => {
        const organ = supervisoryOrganOf(place);
        return organ !== null && kinds.includes(organ);
      }),
      councils,
      known,
    ),
  });
  const paid = supervisedBy(PAID_KINDS);
  const unpaid = supervisedBy(UNPAID_KINDS);
  const management = countGroup(
    hospitals,
    boardSeats(input.edges, input.today, isManagementRole),
    known,
  );

  return {
    generatedAt: input.generatedAt,
    hospitals: hospitals.length,
    management: {
      ...management,
      rows: management.rows.filter((row) => row.seats > 0),
    },
    paid,
    unpaid,
    other: {
      kinds: OTHER_KINDS,
      hospitals: hospitals.length - paid.hospitals - unpaid.hospitals,
    },
  };
}
