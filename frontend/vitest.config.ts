import { defineVitestConfig } from "@nuxt/test-utils/config";
import { fileURLToPath } from "node:url";
import type { ViteUserConfig as UserConfig } from "vitest/config";

/** Tests that mount components or pages: they need the Nuxt app in a DOM.
 * Also the few that sit beside their component in app/. */
const NUXT = [
  "tests/{components,pages,layouts,plugins,composables,middleware}/**/*.{test,spec}.ts",
  "app/**/*.{test,spec}.ts",
];
/** Tests that run SQL: each file gets its own copy of a migrated template
 * database (tests/server/db/pgGlobalSetup.ts). */
const PG = ["tests/server/db/**/*.pg.test.ts"];
const EXCLUDE = [
  "node_modules",
  "functions/node_modules",
  "tests/integration/**",
  "tests/e2e/**",
  "tests/visual/**",
];

// CI and the images run Node 24 (.nvmrc); the suite also passes on newer
// Node, but a failure seen only there is not one CI will see.
const nodeMajor = Number(process.versions.node.split(".")[0]);
if (nodeMajor !== 24)
  console.warn(
    `[vitest] Node ${process.versions.node}: this project runs on Node 24 (.nvmrc, CI). Run \`nvm use\` before reporting a failure.`,
  );

const shared = defineVitestConfig({
  // `functions/` installs its own dependencies, so `firebase-functions` is on
  // disk twice - 7.3.2 here and 7.3.0 under functions/node_modules - and a
  // module imported by `functions/src/*.ts` resolved to the copy beside it.
  // `vi.mock("firebase-functions/v2/firestore")` in a test under tests/
  // resolves to the one here, so the two ids never met and the mock was
  // silently not applied: the real `onDocumentWritten` wrapped the handler
  // and refused the plain object the test hands it ("Cannot determine payload
  // type"). Deduping makes both sides one module, which is also what the
  // deployed function gets - there is only ever one copy in its bundle.
  resolve: { dedupe: ["firebase-functions"] },
  test: {
    // `node` makes defineVitestConfig split the run into a `nuxt` and a
    // `node` project sharing one loaded Nuxt config; they are renamed and
    // given their files below.
    environment: "node",
    // Booting the Nuxt environment costs seconds per file on a loaded
    // machine; a genuine hang is still caught, just reported later.
    hookTimeout: 60_000,
    testTimeout: 60_000,
    // Node 25 and later define a global `localStorage` that is undefined
    // without a backing file, and it shadows happy-dom's.
    execArgv: ["--no-experimental-webstorage"],
    setupFiles: ["./tests/polyfill.ts", "./tests/setup.ts"],
    exclude: EXCLUDE,
    // Coverage only on request: `npm run test:coverage`.
    coverage: { enabled: false },
    server: {
      deps: {
        inline: ["vuefire", "nuxt-vuefire", "firebase"],
      },
    },
    alias: {
      "@plausible-analytics/tracker": fileURLToPath(
        new URL("./tests/plausible-mock.js", import.meta.url),
      ),
    },
  },
});

type Project = UserConfig & { test: NonNullable<UserConfig["test"]> };

export default async () => {
  const config = (await (shared as () => Promise<UserConfig>)()) as Project;
  const [nuxt, node] = config.test.projects as [Project, Project];
  const withoutNuxt = {
    setupFiles: [
      ...(node.test.setupFiles as string[]),
      "./tests/setup.node.ts",
    ],
    provide: {
      nuxtRuntimeConfig: node.test.environmentOptions?.nuxtRuntimeConfig,
    },
  };
  nuxt.test.include = NUXT;
  nuxt.test.exclude = EXCLUDE;
  const unit: Project = {
    ...node,
    test: {
      ...node.test,
      ...withoutNuxt,
      name: "unit",
      include: ["tests/**/*.{test,spec}.ts"],
      exclude: [...EXCLUDE, ...NUXT, ...PG],
    },
  };
  const pg: Project = {
    ...node,
    test: {
      ...node.test,
      ...withoutNuxt,
      name: "pg",
      include: PG,
      exclude: EXCLUDE,
      globalSetup: ["./tests/server/db/pgGlobalSetup.ts"],
    },
  };
  config.test.projects = [unit, nuxt, pg];
  return config;
};
