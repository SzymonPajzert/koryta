import type { ElectionPosition } from "../model";

export interface Node {
  name: string;
  prettyURL?: string;
  /** The node's own id, the same string the layout files it under.
   *
   * Carried off the database record by `parseNodeDoc` and spread through by
   * `shared/graph/nodes.ts`, so it is there on every node the canvas ever
   * sees - and the canvas needs it, because v-network-graph hands a config
   * callback the node object and nothing else. Optional because the graph
   * models are also built by hand in tests. */
  id?: string;

  type: "circle" | "rect" | "document";
  color: string;
  sizeMult?: number;
  hide?: boolean;
  parties?: string[];
  /** See `Person.mainParty` and `Person.connectedParties`. */
  mainParty?: string;
  connectedParties?: string[];
  visibility?: boolean;
  entityType?: string;
  /** Only on company nodes, see `Company.isPublic`. */
  isPublic?: boolean;
  /** Only on company nodes, see `Company.supervisoryBody` and
   * `Company.supervisoryOrgan`: what a line to the company calls a seat on
   * its supervisory organ. */
  supervisoryBody?: string;
  supervisoryOrgan?: string;
  /** How many relations away from the page's subject this node sits: 0 for the
   * subject itself, 1 for something it is directly related to, 2 for a relation
   * of one of those.
   *
   * Set by `getGraphBFS`, so it is absent on a layout that has no subject to
   * count from - an article's, a topic's. The canvas draws the outer ring
   * smaller and paler than the inner one, which is what keeps a two hop graph
   * readable: without it a colleague's other employer looks exactly as much
   * this person's business as their own. */
  depth?: number;
}

export interface NodeStats {
  people: number;
}

export interface NodeGroup {
  id: string;
  name: string;
  connected: string[];
  stats: NodeStats;
}

type TraverseState = "active" | "dead_end";
export const SPLIT = "*split*" as const;

export interface TraversePolicy {
  // When filterting by place, should this relation be included?
  // What to do if you connect from this -> node
  forward?: TraverseState;
  // What to do if you connect from node -> this
  backward?: TraverseState;
}

export interface Edge {
  id?: string;
  source: string;
  target: string;
  label?: string;
  type:
    | "employed"
    | "connection"
    | "mentions"
    | "owns"
    | "seat"
    | "comment"
    | "election"
    | "tagged";

  traverse?: TraversePolicy;
  content?: string;
  name?: string;
  references?: string[];
  visibility?: boolean;
  party?: string;
  committee?: string;
  position?: ElectionPosition;
  elected?: boolean;
  term?: string;
  by_election?: boolean;
  start_date?: string;
  end_date?: string;
  /** The mandate a candidacy won or took over; see `Edge` in
   * shared/model.ts. */
  mandate_end?: string;
  end_reason?: string;
  seat_from?: string;
  /** See `Edge.founder` in shared/model.ts. */
  founder?: boolean;
  /** See `Edge.share` in shared/model.ts. */
  share?: number;
  /** PKW's statements on a candidacy; see `Edge.party_member` in
   * shared/model.ts. */
  party_member?: string;
  member_parties?: string[];
  supported_by?: string;
  backing_parties?: string[];
}
