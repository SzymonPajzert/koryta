import { createHash } from "node:crypto";
import { getFirestore, Timestamp } from "firebase-admin/firestore";
import { getApp } from "firebase-admin/app";
import { getUser, requireDatascience } from "~~/server/utils/auth";
import { PAY_EVIDENCE_IMAGES } from "~~/server/utils/payEvidence";
import {
  isWebp,
  MAX_PAY_CROP_BYTES,
  MAX_PAY_CROP_REQUEST_BYTES,
  payEvidenceIngestSchema,
  type PayEvidenceIngestResult,
} from "~~/shared/payEvidence";

/**
 * The crops behind the home page's 2025 pay figures, from the job on
 * predator, scoped like `/api/ingest/declarations`: a datascience caller and
 * fixed ids, so a resent batch overwrites instead of doubling. A crop whose
 * bytes are already stored is left alone, which keeps a rerun from touching
 * every document and every `updatedAt`.
 */
export default defineEventHandler(
  async (event): Promise<PayEvidenceIngestResult> => {
    const user = requireDatascience(await getUser(event));
    const body = await readValidatedBody(event, (raw) =>
      payEvidenceIngestSchema.parse(raw),
    );

    const crops = body.crops.map(({ id, webp }) => ({
      id,
      bytes: Buffer.from(webp, "base64"),
    }));
    const total = crops.reduce((sum, crop) => sum + crop.bytes.length, 0);
    if (total > MAX_PAY_CROP_REQUEST_BYTES) {
      throw createError({
        statusCode: 413,
        statusMessage: "Payload Too Large",
        message: `${total} bytes of crops; send at most ${MAX_PAY_CROP_REQUEST_BYTES} a request`,
      });
    }
    const bad = crops.filter(
      (crop) => !isWebp(crop.bytes) || crop.bytes.length > MAX_PAY_CROP_BYTES,
    );
    if (bad.length) {
      throw createError({
        statusCode: 400,
        message: `not a WebP of at most ${MAX_PAY_CROP_BYTES} bytes: ${bad.map((crop) => crop.id).join(", ")}`,
      });
    }

    const db = getFirestore(getApp(), "koryta-pl");
    const refs = crops.map((crop) =>
      db.collection(PAY_EVIDENCE_IMAGES).doc(crop.id),
    );
    const existing = await db.getAll(...refs);
    const result: PayEvidenceIngestResult = { stored: [], unchanged: [] };
    const batch = db.batch();
    const now = Timestamp.now();
    crops.forEach((crop, i) => {
      const sha256 = createHash("sha256").update(crop.bytes).digest("hex");
      if (existing[i]?.get("sha256") === sha256) {
        result.unchanged.push(crop.id);
        return;
      }
      batch.set(refs[i]!, {
        image: crop.bytes,
        contentType: "image/webp",
        bytes: crop.bytes.length,
        sha256,
        tag: body.tag,
        updatedAt: now,
        updatedBy: user.uid,
      });
      result.stored.push(crop.id);
    });
    if (result.stored.length) await batch.commit();
    return result;
  },
);
