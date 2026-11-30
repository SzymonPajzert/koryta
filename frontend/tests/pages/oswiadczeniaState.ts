/** What the vi.mock factories of the oswiadczenia*.test.ts files hand the
 * page: in a module of its own, with no app code, so that a factory can
 * import it while the page is still loading. */
import { vi } from "vitest";
import { ref } from "vue";

/** Every request the page makes for a signed-in reader goes through
 * `authRequest`, which is what puts the token on it. */
export const mockAuthRequest = vi.fn();
/** A signed-in reader, with the `metadata` the app's sign-in counter reads
 * (app/plugins/login-tracking.client.ts): it watches the same user. */
export const READER = { uid: "me", metadata: {} };

/** Who is signed in. A ref, because the page watches it: signing in from the
 * app bar's dialog changes the reader under a page that is already open.
 * `getIdToken(true)` is Firebase being asked for a fresh token. */
export const currentUser = ref<
  | (typeof READER & {
      getIdToken?: (forceRefresh?: boolean) => Promise<string>;
    })
  | null
>(null);
