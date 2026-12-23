import type { Page } from "@playwright/test";
import type { AdminSummary } from "../../../server/api/admin/summary.get";
import type { AdminWaiting } from "../../../server/api/admin/waiting.get";
import type { LookedUpUser } from "../../../server/api/users/lookup.get";
import type { WaitingPerson } from "../../../server/utils/waitingWork";
import { daysAgo } from "../clock";

/** /api/admin/waiting and the rest of what /admin asks for, for the visual
 * tests: nothing in the seed waits for an admin. The piles add up to
 * production's of 2026-12-09, and the people behind them are made up. */

const person = (
  uid: string | null,
  since: string,
  piles: Partial<Pick<WaitingPerson, "proposals" | "reports" | "trusted">>,
): WaitingPerson => ({
  uid,
  proposals: 0,
  reports: 0,
  trusted: false,
  ...piles,
  since,
});

/** Two more than the list shows before „Pokaż wszystkich”. */
const people: WaitingPerson[] = [
  person("wizcz1", daysAgo(140), { proposals: 23, reports: 2 }),
  person("wizcz2", daysAgo(128), { proposals: 2 }),
  person(null, daysAgo(105), { reports: 27 }),
  person("wizcz3", daysAgo(101), { proposals: 1, reports: 14, trusted: true }),
  person("wizcz4", daysAgo(100), { proposals: 3 }),
  person("wizcz5", daysAgo(95), { proposals: 124 }),
  person("wizcz6", daysAgo(83), { proposals: 3 }),
  person("wizcz7", daysAgo(82), { proposals: 1, reports: 3 }),
  person("wizcz8", daysAgo(50), { proposals: 18 }),
  person("wizcz9", daysAgo(1), { proposals: 12, reports: 2 }),
];

const total = (kind: "proposals" | "reports") =>
  people.reduce((sum, one) => sum + one[kind], 0);

export const adminWaiting: AdminWaiting = {
  proposals: total("proposals"),
  reports: total("reports"),
  decisions: 248,
  people,
};

const named = (displayName: string): LookedUpUser => ({
  displayName,
  email: null,
  photoURL: null,
});

const users: Record<string, LookedUpUser> = {
  wizcz1: named("Barbara Przykładowa"),
  wizcz2: named("Marek Szablonowy"),
  wizcz3: named("Zofia Próbna"),
  // An account that never gave its name.
  wizcz4: {
    displayName: null,
    email: "czytelnik@example.com",
    photoURL: null,
  },
  wizcz5: named("Aleksandra Przykładowa-Szablonowa"),
  wizcz6: named("Piotr Atrapowy"),
  wizcz7: named("Ewa Szkicowa"),
  wizcz8: named("Adam Próbny"),
  wizcz9: named("Hanna Atrapowa"),
};

export const adminSummary: AdminSummary = {
  feedback: {
    needsAction: 12,
    sample: [
      {
        id: "wizcz-fb1",
        kind: "data",
        message: "Pani Barbara Przykładowa nie jest już w radzie nadzorczej.",
        route: "/osoba/barbara-przykladowa-wizos1",
        pageTitle: "Barbara Przykładowa - koryta.pl",
        createdAt: daysAgo(1),
      },
      {
        id: "wizcz-fb2",
        kind: "idea",
        message: "Przydałby się filtr po województwie w tabeli osób.",
        route: "/eksploruj/tabela",
        pageTitle: "Eksploruj - Tabela",
        createdAt: daysAgo(3),
      },
    ],
  },
  notes: {
    needsAction: 1,
    uncategorized: 3,
    sample: [
      {
        noteId: "wizcz-note",
        nodeId: "wizos1",
        name: "Barbara Przykładowa",
        url: null,
        note: "Brakuje kadencji w radzie miasta sprzed 2019 roku.",
        kind: "missing",
        adminType: null,
      },
    ],
  },
  revisions: {
    unapproved: 5,
    unapprovedManual: 1,
    inspected: 5,
    truncated: false,
    sample: [
      {
        kind: "node",
        id: "wizrew1",
        name: "Wodociągi Przykładowo sp. z o.o.",
        type: "place",
      },
    ],
  },
};

/** Answers what the bar and „Czekają na odpowiedź” ask for. */
export async function answerWaiting(page: Page) {
  await page.route("**/api/admin/waiting**", (route) =>
    route.fulfill({ json: adminWaiting }),
  );
  await page.route("**/api/users/lookup**", (route) =>
    route.fulfill({ json: { users } }),
  );
}
