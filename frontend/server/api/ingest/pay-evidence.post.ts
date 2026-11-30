import { getUser, requireDatascience } from "~~/server/utils/auth";
import { storePayEvidencePg } from "~~/server/db/payEvidence";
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
 * every row and every `updated_at`.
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

    return await storePayEvidencePg(crops, {
      tag: body.tag,
      uid: user.uid,
      now: new Date(),
    });
  },
);
