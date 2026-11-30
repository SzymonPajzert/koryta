/** The section, its endpoint and helpers that the PersonFacts*.test.ts files
 * share, split by subject so that no file runs long. Each file mocks auth,
 * votes and notes itself (vi.mock is hoisted per test file) onto
 * PersonFactsState.ts. */
import { mountSuspended, registerEndpoint } from "@nuxt/test-utils/runtime";
import { flushPromises } from "@vue/test-utils";
import { clearNuxtData } from "#app";
import { getQuery } from "h3";
import PersonFacts from "../../../app/components/extraction/PersonFacts.vue";
import type { ExtractionFact } from "../../../shared/model";
import { currentUser } from "./PersonFactsState";

export const world = {
  /** What the endpoint answers with, set by each test before it mounts. */
  response: {
    facts: [],
    total: 0,
  } as { facts: ExtractionFact[]; total: number } | null,
  /** The query the component actually sent — the whole point of the section is
   * that it asks by node id and not by name, and that a logged out reader's
   * request never asks for the facts themselves. */
  lastQuery: {} as Record<string, unknown>,
};

registerEndpoint("/api/extractions", (event) => {
  world.lastQuery = getQuery(event);
  if (world.response === null) throw new Error("index missing");
  // The real handler returns no facts for a count-only request; mirroring that
  // here is what makes the logged out assertions mean anything.
  if (world.lastQuery.countOnly)
    return { facts: [], total: world.response.total };
  return world.response;
});

export function fact(fields: Partial<ExtractionFact> = {}): ExtractionFact {
  return {
    id: "fact-1",
    url: "example.com/a",
    articleUrl: "example.com/a",
    articleDomain: "example.com",
    justification: "radny PiS Piotr Gajda",
    fact_type: "party_membership",
    person: "Piotr Gajda",
    party: "Prawo i Sprawiedliwość",
    personNodeId: "abc123",
    personNodeName: "Piotr Gajda",
    tag: "v26",
    ...fields,
  } as ExtractionFact;
}

export async function mount() {
  const section = await mountSuspended(PersonFacts, {
    props: { nodeId: "abc123" },
  });
  await flushPromises();
  return section;
}

/** The closed lines, one per claim. */
export const lines = (section: Awaited<ReturnType<typeof mount>>) =>
  section.findAll("[data-testid='person-fact']");

/** Opens every line on the page, the way a reader clicks one. */
export async function openAll(section: Awaited<ReturnType<typeof mount>>) {
  for (const toggle of section.findAll("[data-row-toggle]")) {
    await toggle.trigger("click");
  }
  await flushPromises();
}

/** The world as each test starts from it. */
export function reset() {
  clearNuxtData();
  world.response = { facts: [], total: 0 };
  world.lastQuery = {};
  currentUser.value = { uid: "reader" };
}
