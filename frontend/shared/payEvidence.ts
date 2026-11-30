import { z } from "zod";

/** The crops that prove the home page's 2025 pay figures: the part of a pay
 * report, an asset declaration or a pay resolution that shows a figure. They
 * are stored beside the BIP declaration crops (decision on 2026-11-29), in a
 * table of their own (`pay_evidence_images`) so that nothing that lists the
 * graph loads their bytes, and are public: a reader checks a figure without
 * an account. */

/** Ascii letters, digits, hyphens and underscores, as the job names its
 * files: „sprawozdanie-orlen_2025-s10-soszynski”, „oswiadczenie-<personId>-2025”. */
export const PAY_CROP_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{2,119}$/;

/** A crop is a strip of a page at 1200 px; 150 KB is what the job aims for,
 * twice that is the ceiling. */
export const MAX_PAY_CROP_BYTES = 300_000;

/** Under the ingest's 10 MiB body, with base64's third on top. */
export const MAX_PAY_CROP_REQUEST_BYTES = 6_000_000;

export const payEvidenceIngestSchema = z.object({
  /** What made the batch, for the log: „home-pay-evidence 2026-11-29”. */
  tag: z.string().min(1).max(120),
  crops: z
    .array(
      z.object({
        id: z.string().regex(PAY_CROP_ID),
        /** The WebP file, base64. */
        webp: z.string().min(1),
      }),
    )
    .min(1)
    .max(200),
});

export type PayEvidenceIngest = z.infer<typeof payEvidenceIngestSchema>;

export interface PayEvidenceIngestResult {
  stored: string[];
  unchanged: string[];
}

/** RIFF....WEBP: the only format the endpoint keeps, and the one it serves. */
export function isWebp(bytes: Uint8Array): boolean {
  return (
    bytes.length > 12 &&
    String.fromCharCode(...bytes.subarray(0, 4)) === "RIFF" &&
    String.fromCharCode(...bytes.subarray(8, 12)) === "WEBP"
  );
}

/** Where a page loads a crop from. */
export function payCropUrl(id: string): string {
  return `/api/pay-evidence/${id}`;
}
