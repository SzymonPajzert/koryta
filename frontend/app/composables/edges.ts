import type {
  Node,
  Company,
  Edge,
  EdgeType,
  ElectionPosition,
  Person,
} from "~~/shared/model";
import type { TraversePolicy } from "~~/shared/graph/model";
import type { GraphLayout } from "~~/shared/graph/util";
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
  term?: string;
  by_election?: boolean;
  /** An `owns` edge from whoever set the other end up, not from a shareholder.
   * See `Edge.founder`. */
  founder?: boolean;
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
 * than relations - „Właściciele" on a company's page, „Spółki zależne" on a
 * region's.
 *
 * Two relations between the same pair are ordinary there, and each used to be
 * a row: a gmina that both owns a company and is where it is registered holds a
 * `seat` and an `owns` edge, and was listed twice - 131 companies in the
 * 2026-09-27 export. 62 more carry a second copy of their seat from before
 * edge ids were derived. `CardConnectionList` keys its rows by the node, so the
 * two rows also shared a key.
 *
 * `preferred` says which relation stands for the node, most wanted first: the
 * row's remove button and its draft chip act on that edge, so under an owners
 * heading it is the `owns` one. Among equals a published copy wins, so a draft
 * duplicate does not mark a live relation „szkic". Order of first appearance is
 * kept; the list sorts its rows anyway.
 */
export function onePerNode(
  edges: EdgeNode[],
  preferred: EdgeType[] = [],
): EdgeNode[] {
  const rank = (edge: EdgeNode) => {
    const at = preferred.indexOf(edge.type);
    return (
      (at === -1 ? preferred.length : at) * 2 +
      (edge.visibility === false ? 1 : 0)
    );
  };
  const chosen = new Map<string, EdgeNode>();
  for (const edge of edges) {
    const key = edge.richNode.id ?? edge.id ?? `${edge.source}|${edge.target}`;
    const held = chosen.get(key);
    if (!held || rank(edge) < rank(held)) chosen.set(key, edge);
  }
  return Array.from(chosen.values());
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

/** The address of a node's local graph, which is also the key it is fetched
 * under. `useEdges` and the graph canvas (`useGraph`) both ask for the same
 * neighbourhood on a person's or a company's page; built here, the two ask
 * one question and share one answer. */
export function localGraphUrl(
  id: string,
  {
    latest,
    distance = 1,
    expand = [],
  }: {
    latest: boolean;
    distance?: number;
    expand?: string[];
  },
): string {
  let url = `/api/graph/local/${id}?latest=${latest}&distance=${distance}`;
  if (expand.length > 0) url += `&expand=${expand.join(",")}`;
  return url;
}

export async function useEdges(nodeID: MaybeRefOrGetter<string | undefined>) {
  const { user } = useAuthState();
  const url = computed(() =>
    localGraphUrl(toValue(nodeID) ?? "", { latest: !!user.value }),
  );
  // No id, no question: the table has no person open until a row is, and a
  // new page has no id yet. Asked anyway, it was /api/graph/local/undefined.
  const { data: localData, refresh: refreshLocal } = await authFetch<
    Pick<GraphLayout, "nodes" | "edges">
  >(url, {
    key: url,
    enabled: () => !!toValue(nodeID),
  });

  const nodes = computed(() => localData.value?.nodes || {});
  const edges = computed(() => localData.value?.edges || []);

  const sources = computed<EdgeNode[]>(() => {
    const id = toValue(nodeID);
    if (!id) return [];
    return (edges.value || [])
      .filter((e: Edge) => e.target == id && nodes.value[e.source])
      .map((e: Edge) => ({
        ...e,
        label: e.name || edgeTypeLabels[e.type] || e.type,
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
        label: e.name || edgeTypeLabels[e.type] || e.type,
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
        label: e.name || edgeTypeLabels[e.type] || e.type,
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
