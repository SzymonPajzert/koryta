import type { GraphLayout } from "../../../shared/graph/util";
import type { Edge } from "../../../shared/graph/model";
import { companyNode, regionNode } from "../../../shared/graph/nodes";
import type { Company, Region } from "../../../shared/model";

/** What /api/graph/local/[id] answers for a company nobody is known to work at:
 * the company, its owner, its subsidiary and the powiat it is registered in,
 * each painted by the server's own node builders. The seed's one company with
 * nobody at it has no relations either. */
export function unstaffedGraph(subjectId: string): GraphLayout {
  const owner = "visunstaffedowner";
  const held = "visunstaffedheld";
  const seat = "visunstaffedseat";
  /** `depth` steps from the page's company, with nobody of its own. */
  const stands = (depth: number) => ({ depth, stats: { people: 0 } });
  const company = (id: string, name: string) =>
    companyNode({ id, type: "place", name, visibility: true } as Company);
  const powiat = { id: seat, type: "region", name: "Powiat przykładowy" };
  const relation = (
    source: string,
    target: string,
    type: "owns" | "seat",
  ): Edge => ({
    id: `${source}-${target}`,
    source,
    target,
    type,
    visibility: true,
  });

  return {
    nodes: {
      [subjectId]: {
        ...company(subjectId, "Wojewódzki Zakład Testowy"),
        ...stands(0),
      },
      [owner]: { ...company(owner, "GRUPA TESTOWA (Warszawa)"), ...stands(1) },
      [held]: {
        ...company(held, "SPÓŁKA ZALEŻNA TESTOWA (Kraków)"),
        ...stands(1),
      },
      [seat]: { ...regionNode(powiat as Region), ...stands(1) },
    },
    edges: [
      relation(owner, subjectId, "owns"),
      relation(subjectId, held, "owns"),
      relation(seat, subjectId, "seat"),
    ],
    nodeGroups: [],
  };
}
