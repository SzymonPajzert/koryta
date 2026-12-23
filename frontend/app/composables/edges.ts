import type {
  Node,
  Company,
  Edge,
  EdgeType,
  ElectionPosition,
  Person,
} from "~~/shared/model";
import type { TraversePolicy } from "~~/shared/graph/model";
import { isFormerOwner, isSmallStake } from "~~/shared/ownership";
import type { RoleSpell } from "~~/shared/rolelessSpells";

export type EdgeNode = {
  richNode: Node;
  type: EdgeType;
  /** What the row prints, which for a relation with no name of its own is the
   * edge type's Polish phrase - "Zatrudniony/a w" rather than a job title. */
  label: string;
  /** The relation's own name, as stored: the job title, the election. Distinct
   * from `label` above, which stands in for it when it is empty - anything
   * offering the value back for editing wants this one, or it would store the
   * fallback phrase as a real job title on the first save. */
  name?: string;
  source: string;
  target: string;
  id?: string;
  traverse?: TraversePolicy;
  /** Article ids the relation is cited to, as the local graph returns them.
   * The names behind them are only fetched when somebody opens the sources
   * dialog - here it is the count that matters, so a claim with nothing behind
   * it can be told apart from one that is sourced. */
  references?: string[];
  /** Whether the relation is on the public site, as the local graph answers it
   * - `pageIsPublic` of the stored edge, carried through `getEdges`. Only ever
   * false for a signed in reader: the same endpoint drops unpublished relations
   * before anyone else sees them. Read by `ChipEdgeDraftStatus`, which is what
   * marks such a row and offers an admin the way to publish it. */
  visibility?: boolean;
  start_date?: string;
  end_date?: string;
  party?: string;
  committee?: string;
  position?: ElectionPosition;
  elected?: boolean;
  /** The mandate a candidacy won or took over: the day it ended early and
   * why, and the day a seat was taken over from the list. See `Edge`. */
  mandate_end?: string;
  end_reason?: string;
  seat_from?: string;
  term?: string;
  by_election?: boolean;
  /** An `owns` edge from whoever set the other end up, not from a shareholder.
   * See `Edge.founder`. */
  founder?: boolean;
  /** An owner's stake in per cent, where somebody states it. See `Edge.share`. */
  share?: number;
  /** PKW's statements on a candidacy. See `Edge.party_member`. */
  party_member?: string;
  member_parties?: string[];
  supported_by?: string;
  backing_parties?: string[];
};

/** The row's other end, where that end is a company at all.
 *
 * `richNode` is the whole node document - see the spread in `useEdges` below -
 * so a caller that gets a company back has its categories and its public-sector
 * flags without a second fetch. Every chip that takes a company takes one that
 * may be undefined, which is what makes this safe to call on a row that turns
 * out to be a region or a person.
 */
export function edgeCompany(edge: EdgeNode): Company | undefined {
  return edge.richNode.type === "place"
    ? (edge.richNode as Company)
    : undefined;
}

/** Whether a relation could go live right now: the rule `/api/edges/publish`
 * enforces is that neither end is still a draft.
 *
 * Answered from what a row already holds - the far end is `richNode`, and the
 * page the rows belong to is the caller's own subject, which it passes in. A
 * caller that does not know its subject's state leaves it undefined and gets
 * `true`, which offers the action and lets the endpoint refuse it: the check
 * here only exists so that the common case - a draft page, whose every relation
 * is unpublishable until the page itself goes live - does not draw a row of
 * buttons that can only fail.
 */
export function edgeIsPublishable(
  edge: EdgeNode,
  subjectPublished?: boolean,
): boolean {
  return subjectPublished !== false && edge.richNode.visibility !== false;
}

/** The row's other end, where that end is a person at all.
 *
 * `edgeCompany`'s counterpart, and true of `richNode` for the same reason: the
 * whole node document is there, so the parties a card wants to chip come with
 * the row rather than costing a fetch per name.
 */
export function edgePerson(edge: EdgeNode): Person | undefined {
  return edge.richNode.type === "person"
    ? (edge.richNode as Person)
    : undefined;
}

/** One row per node at the other end, for a list whose rows name nodes rather
 * than relations: „Właściciele" on a company's page.
 *
 * One relation can be stored twice, and `CardConnectionList` keys its rows by
 * the node. A published copy wins, so a draft duplicate does not mark a live
 * relation „szkic".
 */
export function onePerNode(edges: EdgeNode[]): EdgeNode[] {
  const chosen = new Map<string, EdgeNode>();
  for (const edge of edges) {
    const key = edge.richNode.id ?? edge.id ?? `${edge.source}|${edge.target}`;
    const held = chosen.get(key);
    if (!held || (held.visibility === false && edge.visibility !== false)) {
      chosen.set(key, edge);
    }
  }
  return Array.from(chosen.values());
}

/** Sorts what a list of owners or subsidiaries names: by name, and after them
 * the former ones, the last to part first. */
export function currentFirst(a: EdgeNode, b: EdgeNode): number {
  return (
    Number(isFormerOwner(a)) - Number(isFormerOwner(b)) ||
    (isFormerOwner(a)
      ? (b.end_date ?? "").localeCompare(a.end_date ?? "")
      : 0) ||
    (a.richNode.name || "").localeCompare(b.richNode.name || "", "pl")
  );
}

/** An employment row as `withoutRedundantRoleless` reads it, or nothing for a
 * row of any other kind - which the rule then leaves alone.
 *
 * `name` and not `label`: a row whose role nobody recorded is labelled with the
 * edge type's own phrase, „Zatrudniony/a w", and that is not a role. Source and
 * target as stored, whichever page the row is drawn on - an employment runs
 * person -> place, so the person is the source on the company's page and on
 * their own alike.
 */
export function employmentSpell(edge: EdgeNode): RoleSpell | undefined {
  if (edge.type !== "employed") return undefined;
  return {
    personId: edge.source,
    companyId: edge.target,
    role: edge.name,
    start: edge.start_date,
    end: edge.end_date,
  };
}

/** "1 powiązanie", "2 powiązania", "5 powiązań".
 *
 * Polish counts three ways, and the admin surfaces report counts often enough
 * that getting it wrong reads as machine-written every time. */
export function relationsPlural(count: number): string {
  if (count === 1) return "powiązanie";
  const tens = count % 100;
  const units = count % 10;
  if (units >= 2 && units <= 4 && (tens < 12 || tens > 14)) return "powiązania";
  return "powiązań";
}

/** What a relation is called on screen, when it has no name of its own. Shared
 * with the admin views, which list edges outside any graph. */
export const edgeTypeLabels: Record<string, string> = {
  employed: "Zatrudniony/a w",
  owns: "Właściciel",
  seat: "Siedziba",
  connection: "Powiązanie z",
  mentions: "Wspomina o",
  comment: "Komentarz",
  election: "Kandydował/a w",
  tagged: "Dotyczy tematu",
};

/** What a relation is called on its own row: its name, or its type's word,
 * where an owner of 10% or less has a „Udział”. */
function rowLabel(edge: Edge): string {
  if (edge.name) return edge.name;
  if (isSmallStake(edge)) return "Udział";
  return edgeTypeLabels[edge.type] || edge.type;
}

export async function useEdges(nodeID: MaybeRefOrGetter<string | undefined>) {
  const { user } = useAuthState();
  const { data: localData, refresh: refreshLocal } = await authFetch(
    () => `/api/graph/local/${toValue(nodeID)}`,
    {
      query: computed(() => ({
        latest: !!user.value,
        distance: 1,
        center: toValue(nodeID),
      })),
      watch: [toRef(nodeID)],
      // Nothing to fetch until a node is chosen: the table's drawer starts
      // with none.
      enabled: () => !!toValue(nodeID),
    },
  );

  const nodes = computed(() => localData.value?.nodes || {});
  const edges = computed(() => localData.value?.edges || []);

  const sources = computed<EdgeNode[]>(() => {
    const id = toValue(nodeID);
    if (!id) return [];
    return (edges.value || [])
      .filter((e: Edge) => e.target == id && nodes.value[e.source])
      .map((e: Edge) => ({
        ...e,
        label: rowLabel(e),
        richNode: {
          ...nodes.value[e.source],
          type: nodes.value[e.source]?.entityType,
        } as Node,
      }));
  });
  const targets = computed<EdgeNode[]>(() => {
    const id = toValue(nodeID);
    if (!id) return [];
    return (edges.value || [])
      .filter((e: Edge) => e.source == id && nodes.value[e.target])
      .map((e: Edge) => ({
        ...e,
        label: rowLabel(e),
        richNode: {
          ...nodes.value[e.target],
          type: nodes.value[e.target]?.entityType,
        } as Node,
      }));
  });
  const referencedIn = computed<EdgeNode[]>(() => {
    const id = toValue(nodeID);
    if (!id) return [];
    return (edges.value || [])
      .filter((e: Edge) => e.references?.includes(id))
      .map((e: Edge) => ({
        ...e,
        label: rowLabel(e),
        richNode: {
          ...nodes.value[e.source],
          type: nodes.value[e.source]?.entityType,
        } as Node, // We show source node for referenced edges
      }));
  });

  async function refresh() {
    await refreshLocal();
  }

  return { sources, targets, referencedIn, refresh };
}
