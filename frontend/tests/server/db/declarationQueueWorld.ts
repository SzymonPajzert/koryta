import { afterAll, beforeAll, beforeEach, describe, expect, vi } from "vitest";
import type postgres from "postgres";
import { confirmedDeclarations } from "~~/server/utils/declarationMatch";
import {
  drainPublicationsPg,
  matchAndDrainPg,
  matchPagesPg,
  publishPagePg,
  readingsOfAnotherDayPg,
} from "~~/server/db/declarationPublish";
import { requeueCropsPg } from "~~/server/db/readingQueue";
import { DECLARATION_ACTOR } from "~~/shared/declarations";
import {
  closeTestDatabase,
  emptyTables,
  openTestDatabase,
  PG_TEST_DATABASE_URL,
} from "./pgHarness";
import { PathMirror } from "./pathMirror";

/**
 * What a settled reading does to its pages, on Postgres: the comparison,
 * the publication queue and its passes, an admin's press, the readers'
 * queue after a reading: the world the three declarationQueue*.pg.test.ts
 * files share, split by subject so that none runs long. The cases of the
 * Firestore double they replace (tests/server/utils/declarationPublish.test.ts), unchanged in
 * what they arrange and assert: the documents are arranged by
 * `collection/id` in memory, written to their tables before each call to
 * server/db/declarationPublish.ts and read back after it (`PathMirror`), and
 * `writes` counts the rows a call wrote.
 *
 *   npx vitest run --project pg tests/server/db/declarationQueue
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
(globalThis as any).createError = (err: any) =>
  Object.assign(new Error(err.message), err);

type Data = Record<string, unknown>;

/** What the files of the queue share and change: the database, the rows
 * the calls wrote, and how the people import stands. */
export const world = {
  sql: undefined as unknown as postgres.Sql,
  writes: 0,
  /** Whether a people import is running, as ops.job_runs says: `unknown` is
   * a table that cannot be read. */
  peopleImport: "idle" as "idle" | "running" | "unknown",
};
export const mirror = new PathMirror(() => world.sql);
export const stored = mirror.stored;

/** A call against the documents as arranged, with what it wrote read back. */
export async function run<T>(call: () => Promise<T>): Promise<T> {
  const result = await mirror.around(call, {
    jobRuns:
      world.peopleImport === "running"
        ? {
            "run-1": {
              job: "people_import",
              state: "running",
              startedAt: NOON.toISOString(),
              heartbeatAt: NOON.toISOString(),
            },
          }
        : {},
    unreadable: world.peopleImport === "unknown" ? ["ops.job_runs"] : [],
  });
  world.writes += mirror.lastWrites;
  return result;
}

export const matchPages = (id: string, now: Date) =>
  run(() => matchPagesPg(id, now));
export const drainPublications = (
  now: Date,
  limit: number,
  options: { maxPages?: number; pressedBy?: string } = {},
) => run(() => drainPublicationsPg(now, limit, options));
export const matchAndDrain = (ids: string[], now: Date, limit: number) =>
  run(() => matchAndDrainPg(ids, now, limit));
export const publishPage = (id: string, now: Date) =>
  run(() => publishPagePg(id, now));
export const readingsOfAnotherDay = (id: string, born: string) =>
  run(() => readingsOfAnotherDayPg(id, born));
export const requeueCrops = (ids: string[]) => run(() => requeueCropsPg(ids));

/** An instant as the documents store it. */
export const iso = (date: Date) => date.toISOString();

export function put(path: string, data: Data) {
  stored.set(path, data);
}

/** `confirmedDeclarations` over the record's crops as the store holds them
 * now, in the record's order, each once - what server/db/declarationPages.ts
 * reads for it. */
export function confirmedFromStore(record: Data | undefined, page: Data) {
  const ids = Array.isArray(record?.extractIds)
    ? [...new Set(record.extractIds as string[])]
    : [];
  return confirmedDeclarations(
    ids.flatMap((id) => read(`declarationExtracts/${id}`) ?? []),
    page,
  );
}

export function read(path: string): Data | undefined {
  return stored.get(path);
}

/** Every document, keys sorted: what a second run must leave exactly as it
 * was. */
export function state(): string {
  return mirror.state();
}

// ---------------------------------------------------------------------------
// The world: Anna Kowalska, a draft councillor of gmina Strzelin since 2024,
// whose 2023 declaration readers have read.
// ---------------------------------------------------------------------------

/** 13:00 in Warsaw: outside the people import's window. */
export const NOON = new Date("2026-10-29T12:00:00Z");
/** Ten minutes later, when the next pass comes. */
export const LATER = new Date("2026-10-29T12:10:00Z");
/** Long enough before NOON for a claim to count as a pass that died. */
export const LONG_AGO = new Date(NOON.getTime() - 16 * 60_000);
export const DAY = "2026-10-29";
export const BORN = "1979-07-15";
export const UNIT = {
  teryt: "021704",
  unitName: "Strzelin (gmina miejsko-wiejska)",
  level: "gmina",
  office: "Rada gminy",
  year: 2024,
};

export function revision(nodeId: string, collection: string, data: Data) {
  return {
    node_id: nodeId,
    collection,
    data,
    status: "pending",
    update_user: "pipeline-people-import",
    update_automatic: true,
    update_time: "2026-10-01T02:00:00.000Z",
  };
}

/** A draft written by the people import: the page holds its revision. */
export function person(id: string, page: Data = {}, content: Data = {}) {
  const data = {
    type: "person",
    name: "Anna Kowalska",
    birthDate: BORN,
    ...content,
  };
  put(`nodes/${id}`, { ...data, published: false, ...page });
  put(`revisions/rev-${id}`, revision(id, "nodes", data));
}

/** An edge the import wrote and nobody reviewed, holding its revision. */
export function edge(id: string, data: Data, own: Data = {}) {
  put(`edges/${id}`, { ...data, published: false });
  put(`revisions/rev-${id}`, { ...revision(id, "edges", data), ...own });
}

export function candidacy(id: string, source: string, fields: Data = {}) {
  edge(id, {
    type: "election",
    name: "kandydatura",
    source,
    target: "teryt0217",
    position: "Rada gminy",
    start_date: "2024-01-01",
    elected: true,
    ...fields,
  });
}

export function job(
  id: string,
  source: string,
  company: string,
  fields: Data = {},
) {
  edge(id, {
    type: "employed",
    name: "Rada Nadzorcza",
    source,
    target: company,
    start_date: "2020-03-01",
    ...fields,
  });
}

export function extract(id: string, fields: Data = {}) {
  put(`declarationExtracts/${id}`, {
    status: "agreed",
    agreed: { value: BORN, kind: "date", by: "readers", readers: 2 },
    agreedName: null,
    personIds: ["kowalska"],
    units: [UNIT],
    url: `https://bip.strzelin.pl/download/${id}`,
    declarationYear: 2023,
    page: 1,
    pageMatch: null,
    ...fields,
  });
}

/** Her page, her 2024 run in Strzelin, a job at a public company, and her
 * crop - settled, not yet compared. */
export function kowalska(id = "kowalska") {
  person(id);
  candidacy(`${id}-run`, id);
  job(`${id}-job`, id, "wodociagi");
  extract(`${id}-crop`, { personIds: [id] });
}

/** The same, queued for publication. */
export async function queued(id = "kowalska") {
  kowalska(id);
  await matchPages(`${id}-crop`, NOON);
  expect(read(`declarationPublications/${id}`)).toMatchObject({
    status: "queued",
  });
}

export const drain = (limit = 3, now = NOON) => drainPublications(now, limit);

/** Who presses „Opublikuj z kolejki” on /admin/oswiadczenia. */
export const ADMIN = "admin-uid";

/** Her press, as /api/declarations/publish-queued sends it: under whatever
 * limit is set, 0 as it ships. */
export const press = (
  limit = 0,
  now = NOON,
  options: { maxPages?: number } = {},
) => drainPublications(now, limit, { pressedBy: ADMIN, ...options });

/** A reader's request, through /api/revisions/create, to take her page down:
 * the page's data with `deleted`, waiting for a reviewer. */
export function removalRequest() {
  put("revisions/removal-by-reader", {
    ...revision("kowalska", "nodes", {
      type: "person",
      name: "Anna Kowalska",
      birthDate: BORN,
      deleted: true,
      delete_reason: "osoba prywatna",
    }),
    update_user: "reader-uid",
    update_automatic: false,
    update_time: "2026-10-20T10:00:00.000Z",
  });
}

/** Her page put up by a pass of this automation, as the audit log says. */
export function upHere() {
  put("nodes/kowalska", { ...read("nodes/kowalska")!, published: true });
  put("audit/ours", {
    action: "publish",
    collection: "nodes",
    target_id: "kowalska",
    user: DECLARATION_ACTOR,
    at: "2026-10-29T11:40:00.000Z",
  });
}

/** Every publication of her page in the audit log, in the order filed: who
 * filed it, and whose press it went up at. */
export function pagePublications(id = "kowalska") {
  return [...stored.entries()]
    .filter(
      ([path, row]) =>
        path.startsWith("audit/") &&
        row.action === "publish" &&
        row.collection === "nodes" &&
        row.target_id === id,
    )
    .map(([, row]) => ({ user: row.user, pressedBy: row.pressed_by }));
}

/** An admin's decision on a crop, as /admin/oswiadczenia writes it
 * (server/db/declarationHolds.ts, decideExtractPg): the crop settled on the
 * admin's date, or taken back, and left to be compared again. */
export function adminDecides(id: string, value: string | null) {
  const at = iso(NOON);
  put(`declarationExtracts/${id}`, {
    ...read(`declarationExtracts/${id}`)!,
    status: value ? "agreed" : "withdrawn",
    agreed: value ? { value, kind: "date", by: "admin", uid: ADMIN, at } : null,
    decision: {
      verdict: value ? "date" : "withdraw",
      value,
      uid: ADMIN,
      at,
    },
    pageMatch: null,
    pageRecheck: false,
  });
}

/** The queue's tests under `name`, each file on a database of its own, the
 * world above arranged afresh before every test. */
export function declarationQueueSuite(
  name: string,
  database: string,
  body: () => void,
) {
  describe.runIf(PG_TEST_DATABASE_URL)(name, () => {
    beforeAll(async () => {
      world.sql = await openTestDatabase(database);
      // What other writers do in the middle of a call, switched on by a row of
      // test_flags: a second pass claiming the page a pass is publishing, and a
      // database that refuses to move a crop in the readers' queue.
      await world.sql.unsafe(`
  CREATE TABLE test_flags (name text PRIMARY KEY, value text);
  CREATE FUNCTION test_second_pass() RETURNS trigger LANGUAGE plpgsql AS $$
  DECLARE claimed text;
  BEGIN
    DELETE FROM test_flags WHERE name = 'second_pass' RETURNING value INTO claimed;
    IF claimed IS NOT NULL AND NEW.data ->> 'status' = 'publishing' THEN
      NEW.data := jsonb_set(NEW.data, '{claimedAt}', to_jsonb(claimed));
    END IF;
    RETURN NEW;
  END $$;
  CREATE TRIGGER test_second_pass BEFORE UPDATE ON declaration_publications
    FOR EACH ROW EXECUTE FUNCTION test_second_pass();
  CREATE FUNCTION test_queue_down() RETURNS trigger LANGUAGE plpgsql AS $$
  BEGIN
    IF NEW.data -> 'priority' IS DISTINCT FROM OLD.data -> 'priority'
      AND EXISTS (SELECT 1 FROM test_flags WHERE name = 'queue_down') THEN
      RAISE EXCEPTION 'unavailable';
    END IF;
    RETURN NEW;
  END $$;
  CREATE TRIGGER test_queue_down BEFORE UPDATE ON declaration_extracts
    FOR EACH ROW EXECUTE FUNCTION test_queue_down();`);
    }, 120_000);
    afterAll(async () => {
      await closeTestDatabase(world.sql);
    });

    beforeEach(async () => {
      await emptyTables(world.sql, ["test_flags"]);
      stored.clear();
      world.writes = 0;
      world.peopleImport = "idle";
      for (const [id, name] of [
        ["teryt0217", "powiat strzeliński"],
        ["teryt0401", "powiat aleksandrowski"],
        ["teryt1465", "Warszawa"],
      ]) {
        put(`nodes/${id}`, { type: "region", name, published: true });
      }
      // The gmina's own water company: the register names the gmina as its
      // shareholder, so a seat on its board is the paid public post every page
      // the automation publishes has to have (`no_public_post`).
      put("nodes/wodociagi", {
        type: "place",
        name: "Wodociągi Strzelin",
        published: true,
        isPublic: true,
      });
      put("nodes/draftco", {
        type: "place",
        name: "Spółka X",
        published: false,
        isPublic: true,
      });
    });

    // Every approval and publication says so in the log.
    vi.spyOn(console, "info").mockImplementation(() => {});

    body();
  });
}
