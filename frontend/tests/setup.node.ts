import { getContext } from "unctx";
import { inject } from "vitest";

/** The `unit` and `pg` projects run without the Nuxt app. The server code
 * they test calls `useRuntimeConfig`, auto-imported in tests as the Nuxt
 * app's, which reads the app from its context: one is put there, holding
 * the runtime config of nuxt.config.ts. Tests change fields of it, as they
 * did on the app's, so each file gets its own copy. */
(globalThis as Record<string, unknown>).__NUXT_ASYNC_CONTEXT__ = false;
getContext("nuxt-app").set(
  { $config: structuredClone(inject("nuxtRuntimeConfig")) } as never,
  true,
);

declare module "vitest" {
  export interface ProvidedContext {
    nuxtRuntimeConfig: Record<string, unknown>;
  }
}
