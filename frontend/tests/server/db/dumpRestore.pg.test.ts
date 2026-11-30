import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import postgres from "postgres";
import {
  closeTestDatabase,
  openTestDatabase,
  PG_TEST_DATABASE_URL,
} from "./pgHarness";

/** A backup made with `pg_dump` restores with `pg_restore`: the restore runs
 * with an empty search_path, so every SQL function a generated column, an
 * index or a view calls has to name what it calls with its schema
 * (0950_search_functions_schema.sql).
 *
 * Needs pg_dump and pg_restore of the server's major version, on PATH or in
 * PG_BIN_DIR:
 *
 *   PG_TEST_DATABASE_URL=postgres://postgres:dev@127.0.0.1:5432/koryta_test \
 *     npx vitest run tests/server/db/dumpRestore.pg.test.ts
 */

const BIN = process.env.PG_BIN_DIR;
const tool = (name: string) => (BIN ? join(BIN, name) : name);
const hasTools = (() => {
  try {
    execFileSync(tool("pg_restore"), ["--version"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
})();

let sql: postgres.Sql;
let restored: postgres.Sql | undefined;
let restoredUrl: string;

describe.runIf(PG_TEST_DATABASE_URL && hasTools)(
  "pg_dump and pg_restore",
  () => {
    beforeAll(async () => {
      sql = await openTestDatabase("dump_restore");
      const nodes: [string, Record<string, unknown>][] = [
        ["p1", { type: "person", name: "Jan Nowak-Kowalski" }],
        ["p2", { type: "person", name: "Anna Maria Wiśniewska" }],
        ["c1", { type: "place", name: "Szpital Miejski (Kraków)" }],
        ["c2", { type: "place", name: "KOSIŃSKI-BARTNIK SP. Z O.O." }],
        [
          "r1",
          {
            type: "region",
            name: "Strzelin (gmina miejsko-wiejska)",
            teryt: "021704",
          },
        ],
      ];
      for (const [id, data] of nodes) {
        await sql`INSERT INTO nodes (id, data) VALUES (${id}, ${sql.json(data as never)})`;
      }
      const edges: [string, Record<string, unknown>][] = [
        [
          "e1",
          { type: "employed", source: "p1", target: "c1", name: "Prezes" },
        ],
        ["e2", { type: "employed", source: "p2", target: "c2" }],
        ["e3", { type: "seat", source: "c1", target: "r1" }],
      ];
      for (const [id, data] of edges) {
        await sql`INSERT INTO edges (id, data) VALUES (${id}, ${sql.json(data as never)})`;
      }
      await sql`SELECT refresh_node_stats()`;
      await sql`SELECT refresh_node_derived(now())`;

      const source = new URL(process.env.DATABASE_URL!);
      const dump = execFileSync(tool("pg_dump"), ["-Fc", "-d", `${source}`], {
        maxBuffer: 64 * 1024 * 1024,
      });
      const target = new URL(source);
      target.pathname = `${source.pathname}_restored`;
      restoredUrl = target.toString();
      const admin = postgres(PG_TEST_DATABASE_URL!, {
        max: 1,
        onnotice: () => {},
      });
      const name = target.pathname.slice(1);
      await admin.unsafe(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
      await admin.unsafe(`CREATE DATABASE "${name}"`);
      await admin.end();
      // --exit-on-error: a statement that fails is the finding, not noise to
      // count past.
      execFileSync(
        tool("pg_restore"),
        ["--exit-on-error", "--no-owner", "-d", restoredUrl],
        { input: dump, stdio: ["pipe", "ignore", "pipe"] },
      );
      restored = postgres(restoredUrl, { max: 1, onnotice: () => {} });
    }, 120_000);

    afterAll(async () => {
      await restored?.end();
      if (restoredUrl) {
        const admin = postgres(PG_TEST_DATABASE_URL!, {
          max: 1,
          onnotice: () => {},
        });
        await admin.unsafe(
          `DROP DATABASE IF EXISTS "${new URL(restoredUrl).pathname.slice(1)}" WITH (FORCE)`,
        );
        await admin.end();
      }
      await closeTestDatabase(sql);
    });

    const nodeRows = (db: postgres.Sql) => db`
      SELECT id, data, type, search_whole, search_words, search_town
      FROM nodes ORDER BY id`;

    it("restores nodes with their generated search columns", async () => {
      const before = await nodeRows(sql);
      expect(before).toHaveLength(5);
      expect(await nodeRows(restored!)).toEqual(before);
      expect(before.find((row) => row.id === "c1")!.search_town).toContain(
        "kraków",
      );
    });

    it("restores the derived tables and computes new rows' columns", async () => {
      const counts = (db: postgres.Sql) => db`
        SELECT (SELECT count(*) FROM edges)::int AS edges,
          (SELECT count(*) FROM node_stats)::int AS stats,
          (SELECT count(*) FROM schema_migrations)::int AS migrations`;
      expect(await counts(restored!)).toEqual(await counts(sql));
      const insert = (db: postgres.Sql) => db`
        INSERT INTO nodes (id, data)
        VALUES ('c3', '{"type": "place", "name": "Przychodnia (Nowy Sącz)"}')
        RETURNING search_whole, search_words, search_town`;
      const [row] = await insert(restored!);
      expect(row!.search_town).toContain("nowy sącz");
      expect(row).toEqual((await insert(sql))[0]);
    });
  },
);
