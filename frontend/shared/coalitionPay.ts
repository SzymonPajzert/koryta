import { createSlug } from "./slugs";
import { ink } from "./colors";
import { OTHER_PARTY, partyChipPaint, partyColors } from "./misc";

/** What 2025 pay the coalition people appointed to Treasury companies since
 * 13.12.2023 took home, as the home page sums it up: the people of
 * Rzeczpospolita's „Sami swoi” list plus those of the same profile found on
 * koryta.pl. The rows are hand-edited in `coalitionPay2025.ts` until the
 * figures move into the graph (decision on 2026-11-29); everything a page
 * shows is computed here from them. */

/** The party label a person is counted under. Rzeczpospolita's labels, which
 * the list's readers know: KO, Lewica and Trzecia Droga are not parties the
 * site's chips name, so `coalitionPartyPaint` says what they wear. KO takes
 * in Nowoczesna, which has run on its lists since 2019 (decision on
 * 2026-11-30). */
export type CoalitionParty =
  "KO" | "PSL" | "Lewica" | "Polska 2050" | "Trzecia Droga" | "Agrounia";

/** Where a seat's 2025 figure comes from. The first three are documents;
 * the rest are estimates. */
export type PayBasis =
  | "sprawozdanie"
  | "oświadczenie"
  | "uchwała"
  | "widełki"
  | "inny członek"
  | "ze sprawozdania"
  | "szacunek";

export const PAY_BASES: Record<
  PayBasis,
  { documented: boolean; label: string }
> = {
  sprawozdanie: {
    documented: true,
    label: "sprawozdanie spółki o wynagrodzeniach",
  },
  oświadczenie: { documented: true, label: "oświadczenie majątkowe" },
  uchwała: { documented: true, label: "uchwała o wynagrodzeniu rady" },
  widełki: { documented: false, label: "szacunek z widełek w uchwale" },
  "inny członek": {
    documented: false,
    label: "szacunek z oświadczenia innej osoby z tego organu",
  },
  // A board's total in the company's statement split by people and months,
  // or the pay multiples it gives: worked out, not read, so an estimate.
  "ze sprawozdania": {
    documented: false,
    label: "szacunek z danych w sprawozdaniu finansowym spółki",
  },
  szacunek: { documented: false, label: "szacunek z podobnych posad" },
};

/** Where a reader can check a seat's figure themselves (decision on
 * 2026-11-29: every figure on the page comes with its document). */
export interface PayEvidence {
  /** The document as a reader would name it: „Oświadczenie majątkowe za 2025”,
   * „Sprawozdanie o wynagrodzeniach za 2025, s. 10”, „Uchwała nr 6 ZWZ z
   * 11.06.2019”. */
  title: string;
  /** The document itself: the declaration on BIP, the company's report, the
   * resolution on gov.pl. */
  url: string;
  /** The page that lists the document, where it has one: a BIP page. */
  page?: string;
  /** The crop of the document that shows the figure: the id it is stored
   * under in Firestore, served at `payCropUrl(crop)` (shared/payEvidence.ts). */
  crop?: string;
  /** The crop's pixels, which the crop reader lays out by before it loads. */
  width?: number;
  height?: number;
  /** How the figure follows from the crop, where it is not printed as is:
   * „1 879 tys. zł, kolumna »Łączna wartość«”, „1,0 x 4 403,78 zł x 12”. */
  reading?: string;
}

export interface PaySeat {
  /** The company's KRS number, the key of `PAY_COMPANIES`. */
  krs: string;
  /** „prezes zarządu”, „członek zarządu”, „rada nadzorcza”, „prokurent”. */
  role: string;
  /** YYYY-MM-DD, as in KRS. */
  start: string;
  /** YYYY-MM-DD, absent while the seat is held. */
  end?: string;
  /** Gross pay for 2025 in zł. 0 for a seat that started in 2026, ended
   * before 2025, or whose pay is counted on another seat of the person's. */
  pay: number;
  basis: PayBasis;
  /** The document behind `pay`; absent for a figure no document gives. */
  evidence?: PayEvidence;
}

export interface PayPerson {
  /** The koryta.pl person id. */
  id: string;
  /** As on the person's page. */
  name: string;
  party: CoalitionParty;
  /** The person's number on Rzeczpospolita's list; absent for the people
   * koryta.pl found beyond it. */
  rz?: number;
  /** The page is a draft: the person is left out of everything a browser
   * gets (`publicPayPeople`). */
  draft?: boolean;
  seats: PaySeat[];
}

export interface PayCompany {
  /** Short, as a reader knows it: „PKO BP”, not the KRS name. */
  name: string;
  /** The koryta.pl company id, for a link. */
  id?: string;
}

/** The day the rows describe: who holds a seat „now” is decided against it,
 * not against the clock, so a cached page and a test agree. */
export const PAY_AS_OF = "2026-11-29";

/** The day the government changed hands; seats taken from it on count. */
export const PAY_SINCE = "2023-12-13";

/** The site party whose colours a label wears. Agrounia gets the „Inne”
 * grey: the site has no colour of its own for it. Trzecia Droga is drawn
 * apart (`TRZECIA_DROGA`). */
const PAINTED_AS: Record<CoalitionParty, string> = {
  KO: "PO",
  PSL: "PSL",
  Lewica: "Nowa Lewica",
  "Polska 2050": "Polska 2050",
  "Trzecia Droga": OTHER_PARTY,
  Agrounia: OTHER_PARTY,
};

/** How a label is painted: a chip, a tile, a bar. `background` is a CSS
 * background, a colour or a pattern. */
export interface CoalitionPaint {
  background: string;
  color: string;
}

/** Trzecia Droga was PSL and Polska 2050 together, so it wears both: their
 * colours in diagonal stripes (decision on 2026-11-30). Dark ink reads on
 * either. */
const TRZECIA_DROGA: CoalitionPaint = {
  background: `repeating-linear-gradient(45deg, ${partyColors.PSL} 0 6px, ${partyColors["Polska 2050"]} 6px 12px)`,
  color: ink.strong,
};

/** A label's paint, as `PartyChip` takes it in `paint`. */
export function coalitionPartyPaint(party: CoalitionParty): CoalitionPaint {
  if (party === "Trzecia Droga") return TRZECIA_DROGA;
  const chip = partyChipPaint(PAINTED_AS[party]);
  return {
    background: chip?.backgroundColor ?? partyColors[OTHER_PARTY]!,
    color: chip?.color ?? ink.strong,
  };
}

/** What stands for the figure of someone unpaid in 2025: their seat came
 * after the year, or ended before it. */
export function unpaidLabel(person: PayPerson): string {
  const { seats } = person;
  if (seats.every((seat) => seat.start >= "2026")) return "od 2026";
  if (seats.every((seat) => seat.end && seat.end < "2025")) return "do 2024";
  return "bez pensji w\u00a02025";
}

export function isDocumented(seat: PaySeat): boolean {
  return PAY_BASES[seat.basis].documented;
}

/** Whether a seat is held on `PAY_AS_OF`. */
export function heldNow(seat: PaySeat): boolean {
  return !seat.end || seat.end >= PAY_AS_OF;
}

/** The person's page. */
export function payPersonHref(person: PayPerson): string {
  return `/osoba/${createSlug(person.name)}-${person.id}`;
}

export function payCompanyHref(company: PayCompany): string | undefined {
  return company.id
    ? `/instytucja/${createSlug(company.name)}-${company.id}`
    : undefined;
}

/** One person in the ranking. */
export interface PayRow {
  person: PayPerson;
  href: string;
  /** 2025 pay over all their seats. */
  pay: number;
  /** How much of `pay` comes from documents. */
  documentedPay: number;
  /** Every złoty of `pay` comes from documents. */
  documented: boolean;
  /** The seat that paid most in 2025; for someone unpaid in 2025, their
   * latest. What a one-line row names. */
  seat: PaySeat;
  company: PayCompany;
  /** The person holds a seat on `PAY_AS_OF`. */
  onBoard: boolean;
  /** 1-based, by `pay`; people with equal pay share a rank. */
  rank: number;
}

export interface PayGroup {
  people: number;
  /** People with pay in 2025. */
  paid: number;
  /** People holding a seat on `PAY_AS_OF`. */
  onBoard: number;
  total: number;
  documentedTotal: number;
}

export interface PayPartyRow extends PayGroup {
  party: CoalitionParty;
  /** `total` per paid person. */
  average: number;
}

export interface PayOrganRow {
  organ: "zarząd" | "rada nadzorcza" | "prokura";
  /** Seats with pay in 2025. */
  seats: number;
  total: number;
  /** `total` per paid seat. */
  average: number;
}

export interface PayCompanyRow {
  krs: string;
  company: PayCompany;
  people: number;
  total: number;
}

export interface PaySummary extends PayGroup {
  /** Share of `total` that comes from documents, 0..1. */
  documentedShare: number;
  /** The people Rzeczpospolita listed. */
  rz: PayGroup;
  /** The people koryta.pl found beyond the list. */
  found: PayGroup;
  /** By `total`, largest first. */
  parties: PayPartyRow[];
  organs: PayOrganRow[];
  /** By people, then `total`. */
  companies: PayCompanyRow[];
  /** Seats taken per month since `PAY_SINCE`: "YYYY-MM" -> count. */
  startsByMonth: { month: string; seats: number }[];
  /** Everybody, by 2025 pay, largest first. */
  rows: PayRow[];
}

export function organOf(seat: PaySeat): PayOrganRow["organ"] {
  if (seat.role === "rada nadzorcza") return "rada nadzorcza";
  if (seat.role === "prokurent") return "prokura";
  return "zarząd";
}

/** The people as a browser may get them: the published ones. A person
 * whose page is still a draft is left out, counts and sums too, rather than
 * shown without a party (decision on 2026-11-30). */
export function publicPayPeople(people: PayPerson[]): PayPerson[] {
  return people.filter((person) => !person.draft);
}

function emptyGroup(): PayGroup {
  return { people: 0, paid: 0, onBoard: 0, total: 0, documentedTotal: 0 };
}

function addTo(group: PayGroup, row: PayRow) {
  group.people += 1;
  if (row.pay > 0) group.paid += 1;
  if (row.onBoard) group.onBoard += 1;
  group.total += row.pay;
  group.documentedTotal += row.documentedPay;
}

const UNKNOWN_COMPANY: PayCompany = { name: "spółka" };

function rowOf(
  person: PayPerson,
  companies: Record<string, PayCompany>,
): Omit<PayRow, "rank"> {
  const pay = person.seats.reduce((sum, seat) => sum + seat.pay, 0);
  const documentedPay = person.seats
    .filter(isDocumented)
    .reduce((sum, seat) => sum + seat.pay, 0);
  const seat =
    pay > 0
      ? person.seats.reduce((best, s) => (s.pay > best.pay ? s : best))
      : person.seats.reduce((latest, s) =>
          s.start > latest.start ? s : latest,
        );
  return {
    person,
    href: payPersonHref(person),
    pay,
    documentedPay,
    documented: pay > 0 && documentedPay === pay,
    seat,
    company: companies[seat.krs] ?? UNKNOWN_COMPANY,
    onBoard: person.seats.some(heldNow),
  };
}

export function summarisePay(
  people: PayPerson[],
  companies: Record<string, PayCompany>,
): PaySummary {
  // By the figure as printed, an estimate by its rounded one, so rows that
  // print alike sit together and share a rank below; a document's figure
  // before an estimate printed the same.
  const printed = (row: Omit<PayRow, "rank">) =>
    row.documented ? row.pay : roundEstimate(row.pay);
  const sorted = people
    .map((person) => rowOf(person, companies))
    .sort(
      (a, b) =>
        printed(b) - printed(a) ||
        Number(b.documented) - Number(a.documented) ||
        b.pay - a.pay ||
        a.person.name.localeCompare(b.person.name, "pl"),
    );
  const rows: PayRow[] = [];
  sorted.forEach((row, index) => {
    const previous = rows[index - 1];
    // Equal only where the printed figures are: „696 404 zł” from a
    // declaration and „ok. 696 000 zł” estimated from it are two ranks.
    const same =
      previous &&
      formatPay(previous.pay, previous.documented) ===
        formatPay(row.pay, row.documented);
    const rank = same ? previous.rank : index + 1;
    rows.push({ ...row, rank });
  });

  const all = emptyGroup();
  const rz = emptyGroup();
  const found = emptyGroup();
  const byParty = new Map<CoalitionParty, PayGroup>();
  for (const row of rows) {
    addTo(all, row);
    addTo(row.person.rz === undefined ? found : rz, row);
    const group = byParty.get(row.person.party) ?? emptyGroup();
    addTo(group, row);
    byParty.set(row.person.party, group);
  }

  const parties = [...byParty.entries()]
    .map(([party, group]) => ({
      party,
      ...group,
      average: group.paid ? Math.round(group.total / group.paid) : 0,
    }))
    .sort((a, b) => b.total - a.total || b.people - a.people);

  const organTotals = new Map<PayOrganRow["organ"], [number, number]>();
  const companyRows = new Map<string, PayCompanyRow>();
  const months = new Map<string, number>();
  for (const person of people) {
    const seenHere = new Set<string>();
    for (const seat of person.seats) {
      if (seat.pay > 0) {
        const organ = organOf(seat);
        const [count, total] = organTotals.get(organ) ?? [0, 0];
        organTotals.set(organ, [count + 1, total + seat.pay]);
      }
      const company = companyRows.get(seat.krs) ?? {
        krs: seat.krs,
        company: companies[seat.krs] ?? UNKNOWN_COMPANY,
        people: 0,
        total: 0,
      };
      if (!seenHere.has(seat.krs)) company.people += 1;
      seenHere.add(seat.krs);
      company.total += seat.pay;
      companyRows.set(seat.krs, company);
      if (seat.start >= PAY_SINCE) {
        const month = seat.start.slice(0, 7);
        months.set(month, (months.get(month) ?? 0) + 1);
      }
    }
  }

  const organs = (["zarząd", "rada nadzorcza", "prokura"] as const)
    .map((organ) => {
      const [seats, total] = organTotals.get(organ) ?? [0, 0];
      return {
        organ,
        seats,
        total,
        average: seats ? Math.round(total / seats) : 0,
      };
    })
    .filter((row) => row.seats > 0);

  return {
    ...all,
    documentedShare: all.total ? all.documentedTotal / all.total : 0,
    rz,
    found,
    parties,
    organs,
    companies: [...companyRows.values()].sort(
      (a, b) => b.people - a.people || b.total - a.total,
    ),
    startsByMonth: [...months.entries()]
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([month, seats]) => ({ month, seats })),
    rows,
  };
}

const PLN = new Intl.NumberFormat("pl-PL");

/** An estimate printed no finer than it is known: to the thousand, or the
 * hundred under 10 000 zł. */
export function roundEstimate(pay: number): number {
  const step = pay >= 10_000 ? 1_000 : 100;
  return Math.round(pay / step) * step;
}

/** No-break space: a figure never wraps away from „ok.” or its „zł”, and
 * Intl already groups the thousands with it. */
const NBSP = "\u00a0";

/** „1 879 000 zł” for a documented figure, „ok. 581 000 zł” for an
 * estimate. */
export function formatPay(pay: number, documented: boolean): string {
  return documented
    ? `${PLN.format(pay)}${NBSP}zł`
    : `ok.${NBSP}${PLN.format(roundEstimate(pay))}${NBSP}zł`;
}

/** „36,4 mln zł”: one decimal, which is as fine as a sum that is half
 * estimates is known. */
export function formatMillions(pay: number, decimals = 1): string {
  return `${new Intl.NumberFormat("pl-PL", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(pay / 1_000_000)}${NBSP}mln${NBSP}zł`;
}

/** „145 tys. zł”. */
export function formatThousands(pay: number): string {
  return `${PLN.format(Math.round(pay / 1_000))}${NBSP}tys.${NBSP}zł`;
}
