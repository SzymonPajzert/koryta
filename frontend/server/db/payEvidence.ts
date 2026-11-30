import { useDb } from "./client";
import { textArray } from "./textArray";
import type { PayEvidenceIngestResult } from "../../shared/payEvidence";

/** The crops behind the home page's 2025 pay figures (0955). */

/** Stores each crop whose bytes differ from the stored ones, in one
 * statement; a crop with the same hash keeps its row and its `updated_at`,
 * so a rerun writes nothing. The same id twice in a batch: the last wins, as
 * a Firestore batch's last `set` did. */
export async function storePayEvidencePg(
  crops: { id: string; bytes: Buffer }[],
  meta: { tag: string; uid: string; now: Date },
): Promise<PayEvidenceIngestResult> {
  const last = new Map(crops.map((crop) => [crop.id, crop.bytes]));
  const ids = [...last.keys()];
  const sql = useDb();
  const written = await sql<{ id: string }[]>`
    INSERT INTO pay_evidence_images AS stored (id, image, tag, updated_at, updated_by)
    SELECT id, decode(webp, 'base64'), ${meta.tag}, ${meta.now}, ${meta.uid}
    FROM unnest(${textArray(ids)}::text[],
                ${textArray(ids.map((id) => last.get(id)!.toString("base64")))}::text[])
      AS crop(id, webp)
    ON CONFLICT (id) DO UPDATE SET
      image = EXCLUDED.image,
      tag = EXCLUDED.tag,
      updated_at = EXCLUDED.updated_at,
      updated_by = EXCLUDED.updated_by
    WHERE stored.sha256 <> encode(sha256(EXCLUDED.image), 'hex')
    RETURNING id`;
  const stored = new Set(written.map((row) => row.id));
  return {
    stored: ids.filter((id) => stored.has(id)),
    unchanged: ids.filter((id) => !stored.has(id)),
  };
}

/** One crop's WebP bytes, or null when there is none. */
export async function payEvidenceImagePg(id: string): Promise<Buffer | null> {
  const [row] = await useDb()<{ image: Buffer }[]>`
    SELECT image FROM pay_evidence_images WHERE id = ${id}`;
  return row?.image ?? null;
}
