/** The bytes of the crops behind the home page's 2025 pay figures, one
 * document per crop: `image` (WebP), `contentType`, `bytes`, `sha256`, `tag`,
 * `updatedAt`, `updatedBy`. Written by `/api/ingest/pay-evidence`, served by
 * `/api/pay-evidence/<id>`. Apart from the graph, like
 * `declarationExtractImages`, so that no listing ever loads image bytes. */
export const PAY_EVIDENCE_IMAGES = "payEvidenceImages";
