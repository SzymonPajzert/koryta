import { getFirestore } from "firebase-admin/firestore";
import { getApp } from "firebase-admin/app";
import { PAY_EVIDENCE_IMAGES } from "~~/server/utils/payEvidence";
import { PAY_CROP_ID } from "~~/shared/payEvidence";

/**
 * One crop behind a 2025 pay figure, as an image. Public and cacheable, unlike
 * a BIP crop on a draft's page (`/api/declarations/<id>/images`): these are
 * the parts of published documents that show a figure the home page prints,
 * a declaration's section VII without the name, the address or the signature,
 * so that anybody can check a figure (decision on 2026-11-29). A day in the
 * CDN: a crop is re-cut rarely, and a fixed one reaches readers by the next.
 */
export default defineEventHandler(async (event) => {
  const id = getRouterParam(event, "id") ?? "";
  if (!PAY_CROP_ID.test(id)) {
    throw createError({
      statusCode: 404,
      message: "Nie ma takiego dokumentu.",
    });
  }
  const doc = await getFirestore(getApp(), "koryta-pl")
    .collection(PAY_EVIDENCE_IMAGES)
    .doc(id)
    .get();
  const image = doc.get("image") as Uint8Array | undefined;
  if (!doc.exists || !image) {
    throw createError({
      statusCode: 404,
      message: "Nie ma takiego dokumentu.",
    });
  }
  setResponseHeaders(event, {
    "Content-Type": "image/webp",
    "Cache-Control": "public, max-age=3600, s-maxage=86400",
  });
  return Buffer.isBuffer(image) ? image : Buffer.from(image);
});
