import { computed } from "vue";
import { authRequest } from "~/composables/auth";
import { polishCounting } from "~/composables/polish";
import type { AdminWaiting } from "~~/server/api/admin/waiting.get";

/** How old an answer the bar shows before asking again: as long as the server
 * keeps its own. */
const FRESH_MS = 60_000;

export const PROPOSAL = ["propozycja", "propozycje", "propozycji"] as const;
export const REPORT = ["zgłoszenie", "zgłoszenia", "zgłoszeń"] as const;
const DECISION = ["decyzja", "decyzje", "decyzji"] as const;

/** The waiting work in words, by the page that lists it. */
export type WaitingWords = {
  /** /admin: „187 propozycji”, „48 zgłoszeń”, only those there are any of. */
  panel: string[];
  /** /admin/zadania: „248 decyzji”. */
  tasks: string | undefined;
};

export function waitingWords(waiting: AdminWaiting | null): WaitingWords {
  const count = (n: number, forms: readonly [string, string, string]) =>
    n > 0 ? [polishCounting(n, ...forms)] : [];
  return {
    panel: [
      ...count(waiting?.proposals ?? 0, PROPOSAL),
      ...count(waiting?.reports ?? 0, REPORT),
    ],
    tasks: count(waiting?.decisions ?? 0, DECISION)[0],
  };
}

/** What waits for the signed-in admin's answer (`/api/admin/waiting`), shared
 * by the number on „Admin” in the bar and „Czekają na odpowiedź” on /admin, so
 * that the two say the same where both are in sight. */
export function useAdminWaiting() {
  const waiting = useState<AdminWaiting | null>("admin-waiting", () => null);
  /** The newest request: its number, whose it was and when it was sent. */
  const asked = useState("admin-waiting-asked", () => ({
    id: 0,
    uid: "",
    at: 0,
  }));
  /** Whether /admin's own request came back empty-handed. */
  const failed = useState("admin-waiting-failed", () => false);

  /** Asks what waits for `uid`.
   *
   * The bar asks on the way into every page, which goes nowhere while the last
   * answer is fresh. /admin asks for the people as well and on every visit, so
   * that a pile just decided on is gone from the list, and what it is told
   * replaces an answer the bar is still waiting for. */
  async function load(uid: string, { people = false } = {}) {
    if (import.meta.server) return;
    const last = asked.value;
    // Somebody else has signed in on this tab since.
    if (last.uid !== uid) waiting.value = null;
    else if (!people && Date.now() - last.at < FRESH_MS) return;

    const id = last.id + 1;
    asked.value = { id, uid, at: Date.now() };
    if (people) failed.value = false;
    try {
      const answer = await authRequest<AdminWaiting>("/api/admin/waiting", {
        method: "GET",
        query: { people },
      });
      if (asked.value.id !== id) return;
      // The bar's answer names nobody, and leaves the list on /admin standing.
      waiting.value = { ...waiting.value, ...answer };
    } catch (err) {
      console.error("Failed to load the waiting work", err);
      if (asked.value.id !== id) return;
      // Asked again on the next page rather than in a minute.
      asked.value = { id, uid, at: 0 };
      if (people) failed.value = true;
    }
  }

  /** The number on „Admin”: what others sent and nobody has answered (decision
   * on 2026-12-23). The owner's own decisions are in the menu, not in it. */
  const total = computed(
    () => (waiting.value?.proposals ?? 0) + (waiting.value?.reports ?? 0),
  );

  const words = computed(() => waitingWords(waiting.value));

  return { waiting, failed, load, total, words };
}
