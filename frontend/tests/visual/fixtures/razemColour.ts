import type { GraphLayout } from "../../../shared/graph/util";
import type { NodeStats } from "../../../shared/graph/model";
import { personNode } from "../../../shared/graph/nodes";
import { partyColors } from "../../../shared/misc";
import type { Person } from "../../../shared/model";

/** A Razem chip and a Razem dot. Shaped like Jacek Wezgraj's page (PO, Razem,
 * SLD), the one published person with Razem on 2026-11-28, beside a colleague
 * with Razem alone, whose dot is the only place the canvas paints the party.
 * The names are made up. */

/** The seed's published Jan Kowalski, so the page exists before the route
 * handlers dress it in these parties. */
export const RAZEM_PERSON = "1";
const COLLEAGUE = "razem-colleague";

const person = {
  id: RAZEM_PERSON,
  type: "person",
  name: "Jacek Przykładowy",
  parties: ["PO", "Razem", "SLD"],
  published: true,
} as Person;

const colleague = {
  id: COLLEAGUE,
  type: "person",
  name: "Marcin Przykładowy",
  parties: ["Razem"],
  published: true,
} as Person;

/** The node as /api/nodes answers it. */
export const razemNode: { node: Person } = { node: person };

const stats: NodeStats = { people: 1 };

/** /api/graph/local: the two of them and the connection between them, each
 * dot painted by the same `personNode` the server paints with. */
export function razemGraph(): GraphLayout {
  return {
    nodes: {
      [RAZEM_PERSON]: { ...personNode(person, partyColors), stats },
      [COLLEAGUE]: { ...personNode(colleague, partyColors), stats },
    },
    edges: [
      {
        id: "razem-connection",
        source: RAZEM_PERSON,
        target: COLLEAGUE,
        type: "connection",
        name: "znajomy",
        visibility: true,
      },
    ] as GraphLayout["edges"],
    nodeGroups: [],
  };
}
