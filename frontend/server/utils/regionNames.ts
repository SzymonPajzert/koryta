import type { Firestore } from "firebase-admin/firestore";
import { chunksOf } from "~~/server/utils/parallel";

/** What each of these regions is told apart by, by its id: the name of its
 * powiat, for a gmina whose name another region has too (`nameInPowiat`). One
 * whose name is its own is left out.
 *
 * Asked by name rather than looked up in the whole region list, which is 2,894
 * documents: a read for each region of these names, and one for each powiat.
 */
export async function powiatOfNamesakes(
  db: Firestore,
  regions: { id: string; name: string; teryt?: string }[],
): Promise<Map<string, string>> {
  const gminy = regions.filter((region) => region.teryt?.length === 7);
  const carriers = new Map<string, number>();
  for (const names of chunksOf(
    [...new Set(gminy.map((gmina) => gmina.name))],
    30,
  )) {
    const { docs } = await db
      .collection("nodes")
      .where("type", "==", "region")
      .where("name", "in", names)
      .select("name", "deleted")
      .get();
    for (const doc of docs) {
      if (doc.get("deleted") === true) continue;
      const name = doc.get("name") as string;
      carriers.set(name, (carriers.get(name) ?? 0) + 1);
    }
  }

  const shared = gminy.filter((gmina) => (carriers.get(gmina.name) ?? 0) > 1);
  if (shared.length === 0) return new Map();
  const powiatId = (gmina: { teryt?: string }) =>
    `teryt${gmina.teryt!.slice(0, 4)}`;
  const powiaty = await db.getAll(
    ...[...new Set(shared.map(powiatId))].map((id) =>
      db.collection("nodes").doc(id),
    ),
    { fieldMask: ["name"] },
  );
  const nameOf = new Map(powiaty.map((doc) => [doc.id, doc.get("name")]));
  return new Map(
    shared.flatMap((gmina) => {
      const powiat = nameOf.get(powiatId(gmina)) as string | undefined;
      return powiat ? [[gmina.id, powiat] as const] : [];
    }),
  );
}
