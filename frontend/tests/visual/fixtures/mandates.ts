import type { GraphLayout } from "../../../shared/graph/util";
import type { Edge, Node, NodeStats } from "../../../shared/graph/model";
import { NODE_COLORS } from "../../../shared/graph/nodes";
import type { ElectionPosition, Person } from "../../../shared/model";

/** Two people whose candidacies came to a mandate in every way a page tells
 * one: held to the end of its term or held still, given up on a day KBW gives
 * or on one nobody does, taken over from the list, and left for another seat.
 * The people, their company and the voters' committees are made up; the days of
 * the terms and the wording of the reasons are real. */

/** The seed's published Jan Kowalski, so the page exists before the route
 * handlers dress it in one of the careers. */
export const MANDATES_PERSON = "1";

type Career = { name: string; slug: string; edges: Edge[] };

const POWIAT = "teryt1434";
const MAZOWIECKIE = "teryt14";
const COMPANY = "visprzykladowo";

/** A candidacy the way the API serves one: its election's day at both ends. */
const run = (
  id: string,
  target: string,
  day: string,
  position: ElectionPosition,
  fields: Partial<Edge> = {},
): Edge => ({
  id,
  source: MANDATES_PERSON,
  target,
  type: "election",
  name: "kandydatura",
  start_date: day,
  end_date: day,
  position,
  elected: true,
  visibility: true,
  ...fields,
});

/** A councillor: the seat of this term given up for a post in a company, the
 * one before it taken over from the list in a row with no committee, one that
 * ended on a day nobody gives, for the longest of the reasons, one held for a
 * whole term, and a run that won nothing. */
export const councillor: Career = {
  name: "Halina Przykładowa",
  slug: "halina-przykladowa",
  edges: [
    {
      id: "vismandatpraca",
      source: MANDATES_PERSON,
      target: COMPANY,
      type: "employed",
      name: "Zarząd",
      start_date: "2024-11-04",
      visibility: true,
    },
    run("vismandat2024", POWIAT, "2024-04-07", "Rada powiatu", {
      party: "PO",
      committee: "KKW KOALICJA OBYWATELSKA",
      mandate_end: "2024-10-31",
      end_reason: "zrzeczenie się mandatu",
    }),
    run("vismandat2018", POWIAT, "2018-10-21", "Rada powiatu", {
      seat_from: "2023-03-23",
    }),
    run("vismandat2014", POWIAT, "2014-11-16", "Rada gminy", {
      committee: "KOMITET WYBORCZY WYBORCÓW WSPÓLNE PRZYKŁADOWO",
      end_reason:
        "naruszenie zakazu łączenia mandatu z funkcją lub działalnością",
    }),
    run("vismandat2010", POWIAT, "2010-11-21", "Rada gminy", {
      committee: "KOMITET WYBORCZY WYBORCÓW WSPÓLNE PRZYKŁADOWO",
    }),
    run("vismandat2006", POWIAT, "2006-11-12", "Rada gminy", {
      committee: "KOMITET WYBORCZY WYBORCÓW WSPÓLNE PRZYKŁADOWO",
      elected: undefined,
    }),
  ],
};

/** A politician of the national lists: a seat held now, the Sejm's left for it,
 * a whole term of the Sejm and one of the Senate, a town hall lost in a
 * referendum with the council seat left for it on the day of the vote, and a
 * seat taken over and given up in one term. */
export const deputy: Career = {
  name: "Zenon Przykładowy",
  slug: "zenon-przykladowy",
  edges: [
    run("vismandateuro", MAZOWIECKIE, "2024-06-09", "Parlament Europejski", {
      party: "PSL",
      committee: "KKW TRZECIA DROGA PSL-PL2050 SZYMONA HOŁOWNI",
    }),
    run("vismandatsejm2023", MAZOWIECKIE, "2023-10-15", "Sejm", {
      party: "PSL",
      committee: "KKW TRZECIA DROGA PSL-PL2050 SZYMONA HOŁOWNI",
    }),
    run("vismandatsejm2019", MAZOWIECKIE, "2019-10-13", "Sejm", {
      party: "PSL",
      committee: "KOMITET WYBORCZY POLSKIE STRONNICTWO LUDOWE",
    }),
    run("vismandatburmistrz", POWIAT, "2018-10-21", "Burmistrz", {
      committee: "KWW ZENONA PRZYKŁADOWEGO",
      mandate_end: "2019-06-16",
      end_reason: "odwołanie w referendum",
    }),
    run("vismandatrada", POWIAT, "2018-10-21", "Rada miasta", {
      committee: "KWW ZENONA PRZYKŁADOWEGO",
    }),
    run("vismandatpowiat", POWIAT, "2014-11-16", "Rada powiatu", {
      party: "PSL",
      committee: "KOMITET WYBORCZY POLSKIE STRONNICTWO LUDOWE",
      seat_from: "2015-01-19",
      mandate_end: "2015-03-23",
      end_reason: "zrzeczenie się mandatu",
    }),
    run("vismandatsenat", MAZOWIECKIE, "2005-09-25", "Senat", {
      party: "PSL",
      committee: "KOMITET WYBORCZY POLSKIE STRONNICTWO LUDOWE",
    }),
  ],
};

/** The page's node, as /api/nodes answers it. */
export const mandatesNode = ({ name }: Career): { node: Person } => ({
  node: {
    id: MANDATES_PERSON,
    type: "person",
    name,
    published: true,
  } as Person,
});

const stats: NodeStats = { people: 1 };

const node = (
  id: string,
  name: string,
  entityType: "person" | "place" | "region",
): Node & { stats: NodeStats } => ({
  id,
  name,
  entityType,
  type: entityType === "person" ? "circle" : "document",
  color: NODE_COLORS[entityType],
  visibility: true,
  stats,
});

/** The page's relations, as /api/graph/local answers them. */
export const mandatesGraph = ({ name, edges }: Career): GraphLayout => ({
  nodes: {
    [MANDATES_PERSON]: node(MANDATES_PERSON, name, "person"),
    [POWIAT]: node(POWIAT, "Powiat wołomiński", "region"),
    [MAZOWIECKIE]: node(MAZOWIECKIE, "Województwo mazowieckie", "region"),
    [COMPANY]: node(COMPANY, "Wodociągi Przykładowo sp. z o.o.", "place"),
  },
  edges,
  nodeGroups: [],
});
