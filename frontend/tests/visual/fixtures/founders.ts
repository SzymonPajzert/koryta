import type { GraphLayout } from "../../../shared/graph/util";
import type { Edge, Node, NodeStats } from "../../../shared/graph/model";
import { NODE_COLORS } from "../../../shared/graph/nodes";

/** Stand-ins for `/api/graph/local/[id]` with owners in them, for the
 * captures of how a company page lists them - `CardConnectionList`, for a
 * founder with a `founderLabel`.
 *
 * WHY A FIXTURE AND NOT THE SEED. A founder's relation is an `owns` edge marked
 * `founder`, which only the company ingest writes, from the pipelines' list of
 * public founders. No seeded edge has it, no seeded company has an owner at
 * all, and giving one to a seeded company would redraw `instytucja-strona` and
 * every other shot of that company for a change none of them is about. A route
 * handler answers this page in this browser context and no other, as in
 * ./draftRelations.ts.
 *
 * WHAT IT IS SHAPED FOR. Both ends of the relation:
 *
 *   - the foundation's page, whose „Właściciele” list its founder, „Fundator”
 *     on a line of its own, and not the region it is registered in;
 *   - the founder's page, whose „Spółki zależne” hold a company it owns and two
 *     bodies it set up: „założona” under a foundation, „założone” under a
 *     sports association, nothing under the company.
 *
 * Long names, so the phone shot shows the name giving way to an ellipsis and
 * the label kept under it.
 */

const stats: NodeStats = { people: 1 };

function place(
  id: string,
  name: string,
  legalForm?: string,
): Node & { stats: NodeStats; legalForm?: string } {
  return {
    id,
    name,
    entityType: "place",
    type: "rect",
    color: NODE_COLORS.place,
    visibility: true,
    stats,
    ...(legalForm ? { legalForm } : {}),
  };
}

function region(id: string, name: string): Node {
  return {
    id,
    name,
    entityType: "region",
    type: "circle",
    color: NODE_COLORS.region,
    visibility: true,
  };
}

const FOUNDER = "visfounderco";
const SEAT = "visfounderseat";

/** The foundation's page: its founder, marked, and its seat. */
export function foundationGraph(subjectId: string): GraphLayout {
  return {
    nodes: {
      [subjectId]: place(subjectId, "Wojewódzki Zakład Testowy", "FUNDACJA"),
      [FOUNDER]: place(
        FOUNDER,
        "AGENCJA ROZWOJU PRZEMYSŁU SPÓŁKA TESTOWA (Warszawa)",
      ),
      [SEAT]: region(SEAT, "Miasto Warszawa"),
    },
    edges: [
      {
        id: "visfounderedge",
        source: FOUNDER,
        target: subjectId,
        type: "owns",
        label: "fundator",
        visibility: true,
        founder: true,
      },
      {
        id: "visfounderseatedge",
        source: SEAT,
        target: subjectId,
        type: "seat",
        label: "siedziba",
        visibility: true,
      },
    ],
  };
}

/** A company's page: a company and a gmina own it, and it is registered in a
 * town that does not. */
export function ownedGraph(subjectId: string): GraphLayout {
  const parent = "visownerco";
  const gmina = "visownergmina";
  const town = "visownerseat";
  const relation = (source: string, type: "owns" | "seat", label: string) => ({
    id: `${source}edge`,
    source,
    target: subjectId,
    type,
    label,
    visibility: true,
  });
  return {
    nodes: {
      [subjectId]: place(subjectId, "Wojewódzki Zakład Testowy"),
      [parent]: place(parent, "SPÓŁKA MATKA TESTOWA (Warszawa)"),
      [gmina]: region(gmina, "Gmina Przykładowa"),
      [town]: region(town, "Miasto Testowe"),
    },
    edges: [
      relation(parent, "owns", "właściciel"),
      relation(gmina, "owns", "właściciel"),
      relation(town, "seat", "siedziba"),
    ],
  };
}

/** An owner's relation, with what the site knows beside it: the stake, and the
 * day a former owner left. */
const owns = (
  source: string,
  target: string,
  known: { share?: number; end_date?: string },
): Edge => ({
  id: `${source}edge${target}`,
  source,
  target,
  type: "owns",
  label: "właściciel",
  visibility: true,
  ...known,
});

/** A company's page where the stakes are known: one company holds it, one has
 * 5% of it, and one sold it in 2023, which would come first by its name. */
export function stakesGraph(subjectId: string): GraphLayout {
  const parent = "visstakeparent";
  const small = "visstakesmall";
  const former = "visstakeformer";
  // With a sector, which shares its line with the year.
  const formerOwner = {
    ...place(former, "DAWNA SPÓŁKA MATKA TESTOWA (Płock)"),
    categories: ["energetyka"],
  };
  return {
    nodes: {
      [subjectId]: place(subjectId, "Wojewódzki Zakład Testowy"),
      [parent]: place(parent, "SPÓŁKA MATKA TESTOWA (Warszawa)"),
      [small]: place(small, "FUNDUSZ TESTOWY (Warszawa)"),
      [former]: formerOwner,
    },
    edges: [
      owns(parent, subjectId, { share: 95 }),
      owns(small, subjectId, { share: 5 }),
      owns(former, subjectId, { end_date: "2023-06-30" }),
    ],
    nodeGroups: [],
  };
}

/** The other end: the page of an owner that holds one company, has 5% of
 * another and sold a third. */
export function holdingsGraph(subjectId: string): GraphLayout {
  const held = "visheldco";
  const small = "vissmallco";
  const sold = "vissoldco";
  return {
    nodes: {
      [subjectId]: place(subjectId, "Wojewódzki Zakład Testowy"),
      [held]: place(held, "SPÓŁKA ZALEŻNA TESTOWA (Kraków)"),
      [small]: place(small, "ZAKŁAD TESTOWY (Łódź)"),
      [sold]: place(sold, "DAWNA SPÓŁKA ZALEŻNA TESTOWA (Gdynia)"),
    },
    edges: [
      owns(subjectId, held, { share: 100 }),
      owns(subjectId, small, { share: 5 }),
      owns(subjectId, sold, { end_date: "2023-06-30" }),
    ],
    nodeGroups: [],
  };
}

const OWNED = "visownedco";
const FOUNDATION = "visfoundation";
const CLUB = "visclub";

/** The founder's page: one company it owns and two bodies it set up. */
export function founderGraph(subjectId: string): GraphLayout {
  return {
    nodes: {
      [subjectId]: place(subjectId, "Orlen"),
      [OWNED]: place(OWNED, "SPÓŁKA ZALEŻNA TESTOWA (Płock)"),
      [FOUNDATION]: place(
        FOUNDATION,
        "FUNDACJA TESTOWA IM. BARDZO DŁUGIEGO PATRONA (Warszawa)",
        "FUNDACJA",
      ),
      [CLUB]: place(
        CLUB,
        'MIEJSKI KLUB SPORTOWY "TESTOWY" PŁOCK',
        "STOWARZYSZENIE KULTURY FIZYCZNEJ",
      ),
    },
    edges: [
      {
        id: "visownededge",
        source: subjectId,
        target: OWNED,
        type: "owns",
        label: "właściciel",
        visibility: true,
      },
      {
        id: "visfoundationedge",
        source: subjectId,
        target: FOUNDATION,
        type: "owns",
        label: "fundator",
        visibility: true,
        founder: true,
      },
      {
        id: "visclubedge",
        source: subjectId,
        target: CLUB,
        type: "owns",
        label: "fundator",
        visibility: true,
        founder: true,
      },
    ],
  };
}
