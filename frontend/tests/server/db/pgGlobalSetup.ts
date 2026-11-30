import { execFileSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import postgres from "postgres";
import { migrate } from "../../../server/db/migrate";

/** The Postgres of the `pg` project, made once per run.
 *
 * With `PG_TEST_DATABASE_URL` set, that server is used. Without it, a
 * container `koryta-test-pg` is started (or reused when it runs already):
 * its data on tmpfs, without fsync - a crash loses nothing a test needs.
 * The migrations run once into a template named after their hash; every
 * test file then clones it (`openTestDatabase`), which takes tens of
 * milliseconds against seconds of migrating. */

const CONTAINER = process.env.PG_TEST_CONTAINER ?? "koryta-test-pg";
const PORT = process.env.PG_TEST_PORT ?? "55432";
const IMAGE = "postgres:17.7-bookworm";
const MIGRATIONS = join(import.meta.dirname, "../../../server/db/migrations");

function docker(...args: string[]): string {
  return execFileSync("docker", args, {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();
}

/** Starts the test container unless it runs; its URL, or undefined when
 * there is no Docker. */
function ensureContainer(): string | undefined {
  try {
    const state = docker(
      "ps",
      "-a",
      "--filter",
      `name=^${CONTAINER}$`,
      "--format",
      "{{.State}}",
    );
    if (state === "") {
      docker(
        "run",
        "-d",
        "--name",
        CONTAINER,
        "-p",
        `127.0.0.1:${PORT}:5432`,
        "--tmpfs",
        "/var/lib/postgresql/data",
        "-e",
        "POSTGRES_PASSWORD=dev",
        IMAGE,
        "-c",
        "fsync=off",
        "-c",
        "synchronous_commit=off",
        "-c",
        "full_page_writes=off",
        "-c",
        "max_connections=500",
      );
    } else if (state !== "running") {
      docker("start", CONTAINER);
    }
  } catch (error) {
    console.warn(
      `[pg] no Docker (${(error as Error).message.split("\n")[0]}): the Postgres tests are skipped. Start Docker or set PG_TEST_DATABASE_URL.`,
    );
    return undefined;
  }
  return `postgres://postgres:dev@127.0.0.1:${PORT}/koryta_test`;
}

async function waitForServer(url: string): Promise<void> {
  const deadline = Date.now() + 30_000;
  for (;;) {
    const sql = postgres(url, {
      max: 1,
      onnotice: () => {},
      connect_timeout: 2,
    });
    try {
      await sql`SELECT 1`;
      return;
    } catch (error) {
      // The entrypoint restarts the server once after initdb; the first
      // answers can come from the one it stops.
      if (Date.now() > deadline) throw error;
      await new Promise((resolve) => setTimeout(resolve, 200));
    } finally {
      await sql.end();
    }
  }
}

export function migrationsHash(dir = MIGRATIONS): string {
  const hash = createHash("sha1");
  for (const name of readdirSync(dir).sort()) {
    if (!name.endsWith(".sql")) continue;
    hash
      .update(name)
      .update("\0")
      .update(readFileSync(join(dir, name)));
  }
  return hash.digest("hex").slice(0, 12);
}

/** The template for the migrations as they are now, made when missing.
 * Built under another name and renamed: a database that has a session on it
 * cannot be cloned, and a second run must never clone a half-made one. */
async function ensureTemplate(serverUrl: URL): Promise<string> {
  const base = serverUrl.pathname.slice(1);
  const template = `${base}_tpl_${migrationsHash()}`;
  const maintenance = new URL(serverUrl);
  maintenance.pathname = "/postgres";
  const admin = postgres(maintenance.toString(), {
    max: 1,
    onnotice: () => {},
  });
  try {
    await admin`SELECT pg_advisory_lock(hashtext('koryta_test_template'))`;
    const [found] = await admin`
      SELECT 1 FROM pg_database WHERE datname = ${template}`;
    if (!found) {
      const building = `${template}_building`;
      await admin.unsafe(`DROP DATABASE IF EXISTS "${building}" WITH (FORCE)`);
      await admin.unsafe(`CREATE DATABASE "${building}"`);
      const url = new URL(serverUrl);
      url.pathname = `/${building}`;
      const sql = postgres(url.toString(), { max: 1, onnotice: () => {} });
      try {
        await migrate(sql, MIGRATIONS);
      } finally {
        await sql.end();
      }
      await admin.unsafe(
        `ALTER DATABASE "${building}" RENAME TO "${template}"`,
      );
      await admin.unsafe(`ALTER DATABASE "${template}" IS_TEMPLATE true`);
    }
    // Templates of older migrations, which nothing clones any more.
    const stale = await admin<{ datname: string }[]>`
      SELECT datname FROM pg_database
      WHERE datname LIKE ${`${base}\\_tpl\\_%`} AND datname <> ${template}`;
    for (const { datname } of stale) {
      await admin.unsafe(`ALTER DATABASE "${datname}" IS_TEMPLATE false`);
      await admin.unsafe(`DROP DATABASE IF EXISTS "${datname}" WITH (FORCE)`);
    }
    await admin`SELECT pg_advisory_unlock(hashtext('koryta_test_template'))`;
  } finally {
    await admin.end();
  }
  return template;
}

/** The databases this run cloned and did not drop (a file that failed in
 * beforeAll, a run stopped halfway). */
async function dropClones(serverUrl: URL, run: string): Promise<void> {
  const maintenance = new URL(serverUrl);
  maintenance.pathname = "/postgres";
  const admin = postgres(maintenance.toString(), {
    max: 1,
    onnotice: () => {},
  });
  try {
    const left = await admin<{ datname: string }[]>`
      SELECT datname FROM pg_database WHERE datname LIKE ${`%\\_${run}`}`;
    for (const { datname } of left)
      await admin.unsafe(`DROP DATABASE IF EXISTS "${datname}" WITH (FORCE)`);
  } finally {
    await admin.end();
  }
}

export default async function setup(): Promise<
  (() => Promise<void>) | undefined
> {
  const url = process.env.PG_TEST_DATABASE_URL ?? ensureContainer();
  if (!url) return undefined;
  const started = performance.now();
  const serverUrl = new URL(url);
  await waitForServer(
    Object.assign(new URL(serverUrl), { pathname: "/postgres" }).toString(),
  );
  const template = await ensureTemplate(serverUrl);
  const run = randomBytes(3).toString("hex");
  // Read by tests/server/db/pgHarness.ts in the workers, which inherit it.
  process.env.PG_TEST_DATABASE_URL = url;
  process.env.PG_TEST_TEMPLATE = template;
  process.env.PG_TEST_RUN = run;
  if (process.env.PG_TEST_VERBOSE)
    console.log(
      `[pg] ${template} ready in ${Math.round(performance.now() - started)} ms`,
    );
  return () => dropClones(serverUrl, run);
}
