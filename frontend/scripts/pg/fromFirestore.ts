import { isDeepStrictEqual } from "node:util";
import type { Firestore } from "firebase-admin/firestore";
import type { Db } from "../../server/db/client";
import {
  collectionTables,
  droppedCollections,
  opsCollectionTables,
} from "../../server/db/collections";
import { TableLoader, type TableReport } from "../../server/db/load";
import {
  emptyReport,
  normalizeDocument,
  type NormalizeReport,
} from "../../server/db/normalize";
import { textArray } from "../../server/db/textArray";

export interface CollectionReport extends TableReport {
  table: string;
  /** `count()` in Firestore before the copy. */
  firestore: number;
  /** Rows in the table after it. */
  postgres: number;
  /** Ids in the table that Firestore no longer has; removed with `prune`. */
  stale: number;
  /** Documents re-read after the copy that do not match their row. */
  sampleMismatches: string[];
}

export interface MigrationReport {
  startedAt: string;
  seconds: number;
  collections: Record<string, CollectionReport>;
  dropped: Record<string, number>;
  normalize: NormalizeReport;
  /** Every collection's three counts agree and no sample differs. */
  ok: boolean;
}

const SAMPLE = 50;

async function copyCollection(
  sql: Db,
  db: Firestore,
  collection: string,
  table: string,
  normalize: NormalizeReport,
  prune: boolean,
): Promise<CollectionReport> {
  const ref = db.collection(collection);
  const firestore = (await ref.count().get()).data().count;
  const loader = new TableLoader(sql, collection, table, normalize);
  const seen = new Set<string>();
  for await (const doc of ref.stream() as AsyncIterable<FirebaseFirestore.QueryDocumentSnapshot>) {
    seen.add(doc.id);
    await loader.add(doc.id, doc.data());
  }
  await loader.flush();

  const stored = await sql<{ id: string }[]>`SELECT id FROM ${sql(table)}`;
  const staleIds = stored.map((r) => r.id).filter((id) => !seen.has(id));
  if (prune && staleIds.length > 0) {
    await sql`DELETE FROM ${sql(table)} WHERE id = ANY(${staleIds}::text[])`;
  }
  const [counted] = await sql<{ n: number }[]>`
    SELECT count(*)::int AS n FROM ${sql(table)}`;
  const postgres = counted?.n ?? 0;

  // Read a few documents again and compare them with their rows.
  const sampleIds = [...seen].sort(() => Math.random() - 0.5).slice(0, SAMPLE);
  const sampleMismatches: string[] = [];
  if (sampleIds.length > 0) {
    const snaps = await db.getAll(...sampleIds.map((id) => ref.doc(id)));
    const rows = await sql<{ id: string; data: unknown }[]>`
      SELECT id, data FROM ${sql(table)} WHERE id = ANY(${sampleIds}::text[])`;
    const byId = new Map(rows.map((r) => [r.id, r.data]));
    for (const snap of snaps) {
      if (!snap.exists) continue;
      const expected = normalizeDocument(
        collection,
        snap.id,
        snap.data()!,
        emptyReport(),
      );
      // A fact the store had no `createdAt` for is given one (0901).
      const row = byId.get(snap.id) as Record<string, unknown> | undefined;
      if (table === "extractions" && expected.createdAt === undefined && row)
        expected.createdAt = row.createdAt;
      if (!isDeepStrictEqual(expected, row)) sampleMismatches.push(snap.id);
    }
  }

  return {
    ...loader.report,
    table,
    firestore,
    postgres,
    stale: prune ? 0 : staleIds.length,
    sampleMismatches,
  };
}

/** The crops behind the home page's 2025 pay figures: typed rows with the
 * WebP as `bytea` (0955), not a document, so copied here rather than by the
 * `TableLoader`. A row whose bytes are already stored is left alone. */
export const PAY_EVIDENCE_COLLECTION = "payEvidenceImages";

async function copyPayEvidence(
  sql: Db,
  db: Firestore,
  prune: boolean,
): Promise<CollectionReport> {
  const ref = db.collection(PAY_EVIDENCE_COLLECTION);
  const firestore = (await ref.count().get()).data().count;
  const report: CollectionReport = {
    read: 0,
    inserted: 0,
    updated: 0,
    unchanged: 0,
    invalid: 0,
    issues: {},
    invalidExamples: [],
    unknownCategories: {},
    table: "pay_evidence_images",
    firestore,
    postgres: 0,
    stale: 0,
    sampleMismatches: [],
  };
  const seen = new Set<string>();
  for await (const doc of ref.stream() as AsyncIterable<FirebaseFirestore.QueryDocumentSnapshot>) {
    report.read++;
    seen.add(doc.id);
    const image = doc.get("image") as Uint8Array | undefined;
    const at = doc.get("updatedAt") as { toDate?: () => Date } | undefined;
    if (!image) {
      report.invalid++;
      report.issues["image: missing"] =
        (report.issues["image: missing"] ?? 0) + 1;
      if (report.invalidExamples.length < 10)
        report.invalidExamples.push(doc.id);
      continue;
    }
    const [row] = await sql<{ inserted: boolean }[]>`
      INSERT INTO pay_evidence_images AS stored (id, image, tag, updated_at, updated_by)
      VALUES (${doc.id}, ${Buffer.from(image)}, ${String(doc.get("tag") ?? "")},
              ${at?.toDate?.() ?? new Date()}, ${String(doc.get("updatedBy") ?? "")})
      ON CONFLICT (id) DO UPDATE SET
        image = EXCLUDED.image, tag = EXCLUDED.tag,
        updated_at = EXCLUDED.updated_at, updated_by = EXCLUDED.updated_by
      WHERE stored.sha256 <> encode(sha256(EXCLUDED.image), 'hex')
      RETURNING (xmax = 0) AS inserted`;
    if (!row) report.unchanged++;
    else if (row.inserted) report.inserted++;
    else report.updated++;
  }
  const stored = await sql<
    { id: string }[]
  >`SELECT id FROM pay_evidence_images`;
  const staleIds = stored.map((r) => r.id).filter((id) => !seen.has(id));
  if (prune && staleIds.length > 0) {
    await sql`DELETE FROM pay_evidence_images WHERE id = ANY(${textArray(staleIds)}::text[])`;
  }
  report.stale = prune ? 0 : staleIds.length;
  const [counted] = await sql<{ n: number }[]>`
    SELECT count(*)::int AS n FROM pay_evidence_images`;
  report.postgres = counted?.n ?? 0;
  return report;
}

/** Copies every collection of `koryta-pl` (and of `agent-tasks`, when given)
 * into its table, upserting, so a second run against a later export writes
 * only what changed; then refreshes the derived stats. Reads with the admin
 * SDK, from the emulator or from a project with application default
 * credentials. */
export async function migrateFromFirestore(
  sql: Db,
  main: Firestore,
  options: {
    ops?: Firestore;
    prune?: boolean;
    only?: string[];
    log?: (line: string) => void;
  } = {},
): Promise<MigrationReport> {
  const started = Date.now();
  const log = options.log ?? (() => {});
  const normalize = emptyReport();
  const collections: Record<string, CollectionReport> = {};
  const jobs: [Firestore, string, string][] = [
    ...Object.entries(collectionTables).map(
      ([c, t]) => [main, c, t] as [Firestore, string, string],
    ),
    ...(options.ops
      ? Object.entries(opsCollectionTables).map(
          ([c, t]) => [options.ops!, c, t] as [Firestore, string, string],
        )
      : []),
  ];
  for (const [db, collection, table] of jobs) {
    if (options.only && !options.only.includes(collection)) continue;
    const t0 = Date.now();
    const report = await copyCollection(
      sql,
      db,
      collection,
      table,
      normalize,
      options.prune ?? false,
    );
    collections[collection] = report;
    log(
      `${collection}: firestore ${report.firestore}, read ${report.read}, ` +
        `postgres ${report.postgres} (+${report.inserted} ~${report.updated} ` +
        `=${report.unchanged}), invalid ${report.invalid}, stale ${report.stale}, ` +
        `sample mismatches ${report.sampleMismatches.length}, ${Date.now() - t0} ms`,
    );
  }
  if (!options.only || options.only.includes(PAY_EVIDENCE_COLLECTION)) {
    const t0 = Date.now();
    const report = await copyPayEvidence(sql, main, options.prune ?? false);
    collections[PAY_EVIDENCE_COLLECTION] = report;
    log(
      `${PAY_EVIDENCE_COLLECTION}: firestore ${report.firestore}, read ${report.read}, ` +
        `postgres ${report.postgres} (+${report.inserted} ~${report.updated} ` +
        `=${report.unchanged}), invalid ${report.invalid}, stale ${report.stale}, ` +
        `${Date.now() - t0} ms`,
    );
  }
  const dropped: Record<string, number> = {};
  for (const name of droppedCollections) {
    dropped[name] = (await main.collection(name).count().get()).data().count;
  }
  await sql`SELECT refresh_node_stats()`;
  const ok = Object.values(collections).every(
    (c) =>
      c.firestore === c.read &&
      c.read === c.postgres &&
      c.sampleMismatches.length === 0,
  );
  return {
    startedAt: new Date(started).toISOString(),
    seconds: (Date.now() - started) / 1000,
    collections,
    dropped,
    normalize,
    ok,
  };
}
