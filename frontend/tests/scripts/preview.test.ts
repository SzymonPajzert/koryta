// @vitest-environment node
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { scripts } from "../../package.json";

const env = fileURLToPath(
  new URL("../../scripts/preview.env", import.meta.url),
);

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "preview-"));
  cpSync(env, join(dir, "scripts/preview.env"));
  mkdirSync(join(dir, ".output/server"), { recursive: true });
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

/** Runs the command over a build whose server is `server`, in an environment
 * that names nothing but the path to node. */
function preview(server: string) {
  writeFileSync(join(dir, ".output/server/index.mjs"), server);
  return spawnSync(scripts.preview, {
    shell: true,
    cwd: dir,
    env: { PATH: dirname(process.execPath) },
    encoding: "utf8",
  });
}

describe("npm run preview", () => {
  it("runs the built server in production mode, on the emulators", () => {
    const run = preview(`
      const { NODE_ENV, FIRESTORE_EMULATOR_HOST, FIREBASE_AUTH_EMULATOR_HOST } =
        process.env;
      console.log(
        JSON.stringify([
          NODE_ENV, FIRESTORE_EMULATOR_HOST, FIREBASE_AUTH_EMULATOR_HOST,
        ]),
      );
    `);
    expect(JSON.parse(run.stdout)).toEqual([
      "production",
      "127.0.0.1:8080",
      "127.0.0.1:9099",
    ]);
  });

  // It rewrites the server's entry while the server starts from it.
  it("is the only way a script serves a build", () => {
    expect(Object.values(scripts).join("\n")).not.toContain("nuxt preview");
  });
});
