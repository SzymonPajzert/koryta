import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const root = dirname(fileURLToPath(import.meta.url));

/** Rules tests, Firestore's and Storage's, and who reads what of the site
 * (tests/rules/access.rules.test.ts), which asks the API routes too.
 *
 * Plain node, not the nuxt environment the other suites use: these talk to the
 * emulators over the wire and never load the app. They need the emulators
 * around them, which `npm run test:rules` provides.
 */
export default defineConfig({
  resolve: { alias: { "~~": root, "#shared": `${root}/shared` } },
  test: {
    environment: "node",
    include: ["tests/rules/**/*.test.ts"],
    // One emulator, one rules deployment, one shared datastore - parallel
    // files would clear each other's fixtures mid-test.
    fileParallelism: false,
    testTimeout: 20_000,
    hookTimeout: 30_000,
  },
});
