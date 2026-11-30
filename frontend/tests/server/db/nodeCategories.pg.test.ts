import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type postgres from "postgres";
import {
  closeTestDatabase,
  openTestDatabase,
  PG_TEST_DATABASE_URL,
} from "./pgHarness";

/** The sectors a write recounts (`node_category_rows(ids)`, 0952) are the
 * rows the full recount has for those nodes, and the incremental refresh
 * leaves node_categories as the full one would.
 *
 *   PG_TEST_DATABASE_URL=postgres://postgres:dev@127.0.0.1:5432/koryta_test \
 *     npx vitest run tests/server/db/nodeCategories.pg.test.ts
 */
let sql: postgres.Sql;

describe.runIf(PG_TEST_DATABASE_URL)("node_category_rows of some nodes", () => {
  beforeAll(async () => {
    sql = await openTestDatabase("node_categories");
    const nodes: [string, Record<string, unknown>][] = [
      [
        "szpital",
        {
          type: "place",
          name: "Szpital",
          categories: ["szpitale"],
          published: true,
        },
      ],
      [
        "spolka",
        {
          type: "place",
          name: "Spółka",
          categories: { energetyka: true, paliwa: true },
          published: true,
        },
      ],
      ["urzad", { type: "place", name: "Urząd", published: true }],
      ["anna", { type: "person", name: "Anna", published: true }],
      ["jan", { type: "person", name: "Jan", published: true }],
      ["ewa", { type: "person", name: "Ewa" }],
    ];
    for (const [id, data] of nodes) {
      await sql`INSERT INTO nodes (id, data) VALUES (${id}, ${sql.json(data as never)})`;
    }
    const edges: [string, Record<string, unknown>][] = [
      [
        "e1",
        {
          type: "employed",
          source: "anna",
          target: "szpital",
          published: true,
        },
      ],
      [
        "e2",
        { type: "employed", source: "anna", target: "spolka", published: true },
      ],
      [
        "e3",
        {
          type: "employed",
          source: "jan",
          target: "spolka",
          end_date: "2020-01-01",
          published: true,
        },
      ],
      ["e4", { type: "employed", source: "ewa", target: "urzad" }],
    ];
    for (const [id, data] of edges) {
      await sql`INSERT INTO edges (id, data) VALUES (${id}, ${sql.json(data as never)})`;
    }
    await sql`SELECT refresh_node_stats()`;
  }, 120_000);
  afterAll(async () => {
    await closeTestDatabase(sql);
  });

  const rows = (ids: string[] | null) => sql`
    SELECT to_jsonb(r) AS row FROM node_category_rows(${ids}::text[]) r
    ORDER BY node_id, category`;

  it("are the full recount's rows of those nodes", async () => {
    const full = (await rows(null)).map((r) => r.row);
    expect(full.length).toBeGreaterThan(2);
    for (const ids of [["anna"], ["jan", "ewa"], ["anna", "jan", "nobody"]]) {
      expect((await rows(ids)).map((r) => r.row)).toEqual(
        full.filter((row) => ids.includes(row.node_id)),
      );
    }
  });

  it("leave node_categories as the full recount after a sector moves", async () => {
    await sql`UPDATE nodes SET data = data || '{"categories": ["szpitale", "zdrowie"]}'
      WHERE id = 'spolka'`;
    await sql`SELECT refresh_node_stats_for(ARRAY['spolka'], ARRAY['spolka'])`;
    const [diff] = await sql<{ n: number }[]>`
      SELECT count(*)::int AS n FROM (
        (SELECT * FROM node_category_rows() EXCEPT SELECT * FROM node_categories)
        UNION ALL
        (SELECT * FROM node_categories EXCEPT SELECT * FROM node_category_rows())) x`;
    expect(diff!.n).toBe(0);
    const [zdrowie] = await sql<{ n: number }[]>`
      SELECT count(*)::int AS n FROM node_categories WHERE category = 'zdrowie'`;
    expect(zdrowie!.n).toBeGreaterThan(0);
  });
});
