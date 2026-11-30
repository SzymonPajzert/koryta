import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
// Before the world, which loads the section: the mocks below hand it these.
import { currentUser, saveNote, userNote, useVotes } from "./PersonFactsState";
import { ref } from "vue";
import { flushPromises } from "@vue/test-utils";
import type { ExtractionFact } from "../../../shared/model";
import { fact, lines, mount, reset, world } from "./PersonFactsWorld";

vi.mock("~/composables/auth", async (importOriginal) => ({
  ...(await importOriginal<typeof import("~/composables/auth")>()),
  useAuthState: () => ({ user: currentUser }),
}));

vi.mock("~/composables/votes", async (importOriginal) => ({
  ...(await importOriginal<typeof import("~/composables/votes")>()),
  useVotes,
}));

vi.mock("~/composables/notes", async (importOriginal) => ({
  ...(await importOriginal<typeof import("~/composables/notes")>()),
  useNotes: () => ({ userNote, saveNote, otherNotes: ref([]) }),
}));

describe("ExtractionPersonFacts", () => {
  beforeEach(reset);

  describe("filtering by type", () => {
    it("offers no filter when every fact is of one kind", async () => {
      world.response = {
        facts: [fact(), fact({ id: "fact-2", party: "Konfederacja" })],
        total: 2,
      };
      const section = await mount();

      expect(
        section.find("[data-testid='person-extractions-filter']").exists(),
      ).toBe(false);
    });

    it("names each kind the person has, with how many of each", async () => {
      world.response = {
        facts: [
          fact(),
          fact({ id: "fact-2", fact_type: "personal_relation", object: "A" }),
          fact({ id: "fact-3", fact_type: "personal_relation", object: "B" }),
        ],
        total: 3,
      };
      const section = await mount();

      const filter = section.find("[data-testid='person-extractions-filter']");
      expect(filter.exists()).toBe(true);
      expect(filter.text()).toContain("Relacja osobista (2)");
      expect(filter.text()).toContain("Członkostwo partyjne (1)");
      expect(filter.text()).toContain("Wszystkie (3)");
    });

    it("keeps only the chosen kind, and gives the rest back", async () => {
      world.response = {
        facts: [
          fact(),
          fact({ id: "fact-2", fact_type: "personal_relation", object: "A" }),
          fact({ id: "fact-3", fact_type: "personal_relation", object: "B" }),
        ],
        total: 3,
      };
      const section = await mount();

      await section
        .find("[data-testid='person-extractions-filter-personal_relation']")
        .trigger("click");
      await flushPromises();
      expect(lines(section)).toHaveLength(2);

      await section
        .findAll("[data-testid='person-extractions-filter'] .v-chip")[0]!
        .trigger("click");
      await flushPromises();
      expect(lines(section)).toHaveLength(3);
    });
  });

  describe("paging", () => {
    // „Pokazujemy 24 najnowszych z 66 -> dlaczego tylko 24? Nie ma sposobu na
    // przejrzenie wszystkiego”, and from a phone: „max 6 było i dalej już
    // strony, inaczej ciężko dojść do sekcji dyskusja”.

    /** `count` facts, newest first, as the endpoint sends them - each a claim
     * of its own. */
    function many(count: number, fields: Partial<ExtractionFact> = {}) {
      return Array.from({ length: count }, (_, index) =>
        fact({ id: `fact-${index}`, party: `Partia ${index}`, ...fields }),
      );
    }

    function setWidth(width: number) {
      window.innerWidth = width;
      window.dispatchEvent(new Event("resize"));
    }

    const pager = (section: Awaited<ReturnType<typeof mount>>) =>
      section.find("[data-testid='person-extractions-pages']");

    async function goToPage(
      section: Awaited<ReturnType<typeof mount>>,
      page: number,
    ) {
      await pager(section)
        .find(`[aria-label='Przejdź do strony ${page}']`)
        .trigger("click");
      await flushPromises();
    }

    afterEach(() => setWidth(1024));

    it("asks for every fact at once, so the rest is a page away", async () => {
      // The page is cut here rather than by the endpoint - see the component
      // for why. What the request must not do any more is stop at 24.
      world.response = { facts: many(3), total: 3 };
      await mount();

      expect(Number(world.lastQuery.limit)).toBeGreaterThanOrEqual(100);
      expect(world.lastQuery.page).toBeUndefined();
    });

    it("shows 24 on a desktop and pages to the rest", async () => {
      world.response = { facts: many(30), total: 30 };
      const section = await mount();

      expect(lines(section)).toHaveLength(24);
      expect(pager(section).exists()).toBe(true);
      // The whole set came back, so there is nothing withheld to own up to.
      expect(
        section.find("[data-testid='person-extractions-hidden']").exists(),
      ).toBe(false);

      await goToPage(section, 2);
      const shown = lines(section);
      expect(shown).toHaveLength(6);
      expect(shown[0]!.text()).toContain("Partia 24");
    });

    it("pages over claims rather than facts", async () => {
      // Seven articles saying one thing are one line, not a page of seven.
      world.response = {
        facts: [
          ...Array.from({ length: 7 }, (_, index) =>
            fact({ id: `same-${index}`, articleUrl: `example.com/${index}` }),
          ),
          ...many(3),
        ],
        total: 10,
      };
      setWidth(393);
      const section = await mount();

      expect(lines(section)).toHaveLength(4);
      expect(pager(section).exists()).toBe(false);
    });

    it("shows six at a time on a phone", async () => {
      setWidth(393);
      world.response = { facts: many(14), total: 14 };
      const section = await mount();

      expect(lines(section)).toHaveLength(6);
      await goToPage(section, 3);
      expect(lines(section)).toHaveLength(2);
    });

    it("keeps the line being read on screen when the window crosses md", async () => {
      // Page five of six-a-page is facts 24-29, which is page two of
      // 24-a-page - not page five clamped to the two pages there now are.
      setWidth(393);
      world.response = { facts: many(30), total: 30 };
      const section = await mount();

      await goToPage(section, 5);
      expect(lines(section)[0]!.text()).toContain("Partia 24");

      setWidth(1024);
      await flushPromises();
      let shown = lines(section);
      expect(shown).toHaveLength(6);
      expect(shown[0]!.text()).toContain("Partia 24");

      setWidth(393);
      await flushPromises();
      shown = lines(section);
      expect(shown).toHaveLength(6);
      expect(shown[0]!.text()).toContain("Partia 24");
    });

    it("offers no pager when everything fits on one page", async () => {
      world.response = { facts: many(6), total: 6 };
      const section = await mount();

      expect(pager(section).exists()).toBe(false);
    });

    it("pages over the chosen kind alone, starting from its first page", async () => {
      setWidth(393);
      world.response = {
        facts: [
          ...many(10),
          ...many(4, { fact_type: "personal_relation" }).map((each, index) => ({
            ...each,
            id: `relation-${index}`,
            object: `Osoba ${index}`,
          })),
        ],
        total: 14,
      };
      const section = await mount();

      await goToPage(section, 2);
      await section
        .find("[data-testid='person-extractions-filter-personal_relation']")
        .trigger("click");
      await flushPromises();

      // Four of them, all on page one: a reader left on page two of the
      // unfiltered list would be looking at an empty list.
      expect(lines(section)).toHaveLength(4);
      expect(pager(section).exists()).toBe(false);
    });

    it("puts the confirmed ones on the first page, wherever they arrived", async () => {
      setWidth(393);
      world.response = {
        facts: [
          ...many(8),
          fact({
            id: "confirmed",
            party: "Partia Potwierdzona",
            stats: {
              votes: { correct: 2, humanVoted: true, humanCount: 2 },
            } as ExtractionFact["stats"],
          }),
        ],
        total: 9,
      };
      const section = await mount();

      expect(lines(section)[0]!.text()).toContain("Partia Potwierdzona");

      // Page two is all unchecked: it says so, and has no empty confirmed
      // heading over nothing.
      await goToPage(section, 2);
      expect(
        section.find("[data-testid='person-extractions-confirmed']").exists(),
      ).toBe(false);
      expect(
        section.find("[data-testid='person-extractions-open']").exists(),
      ).toBe(true);
      expect(lines(section)).toHaveLength(3);
    });
  });

  describe("logged out", () => {
    beforeEach(() => {
      currentUser.value = null;
    });

    it("never asks the server for the facts themselves", async () => {
      // The lock is the request, not the blur: `filter` is a paint
      // instruction, so anything fetched would sit readable in the html of a
      // named person's canonical url.
      world.response = { facts: [fact()], total: 3 };
      await mount();

      expect(world.lastQuery.countOnly).toBe("true");
      expect(world.lastQuery.personNodeId).toBe("abc123");
    });

    it("says how many were found and offers a way in", async () => {
      world.response = { facts: [fact()], total: 3 };
      const section = await mount();

      const count = section.find("[data-testid='person-extractions-count']");
      expect(count.exists()).toBe(true);
      expect(count.text()).toContain("3 fakty");
      expect(
        section.find("[data-testid='person-extractions-locked']").exists(),
      ).toBe(true);
      expect(section.text()).toContain("Zaloguj się lub załóż konto");
    });

    it("has no (i) to open, since it explains buttons they are not shown", async () => {
      world.response = { facts: [], total: 3 };
      const section = await mount();

      expect(section.find("[data-testid='section-info']").exists()).toBe(false);
    });

    it("declines the Polish plural properly", async () => {
      world.response = { facts: [], total: 5 };
      const section = await mount();

      expect(
        section.find("[data-testid='person-extractions-count']").text(),
      ).toContain("5 faktów");
    });

    it("shows no fact text and no lines at all", async () => {
      world.response = { facts: [fact()], total: 3 };
      const section = await mount();

      expect(section.findAll("[data-testid='person-fact']")).toHaveLength(0);
      expect(section.text()).not.toContain("Piotr Gajda");
      expect(section.text()).not.toContain("radny PiS");
      expect(section.html()).not.toContain("Prawo i Sprawiedliwość");
    });

    it("keeps quiet about a person nobody wrote about", async () => {
      world.response = { facts: [], total: 0 };
      const section = await mount();

      expect(section.find("[data-testid='person-extractions']").exists()).toBe(
        false,
      );
    });

    it("sends the reader back here after logging in", async () => {
      world.response = { facts: [], total: 2 };
      const section = await mount();

      // The button's target rather than the rendered href: RouterLink resolves
      // to an anchor with no href under the test router, so the attribute says
      // nothing about what the app would do.
      const button = section.findComponent({ name: "VBtn" });
      expect(button.props("to")).toContain("/login?redirect=");
    });
  });
});
