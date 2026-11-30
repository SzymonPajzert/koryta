import { describe, it, expect, vi, beforeEach } from "vitest";
// Before the world, which loads the section: the mocks below hand it these.
import { currentUser, saveNote, userNote, useVotes } from "./PersonFactsState";
import { ref } from "vue";
import { flushPromises } from "@vue/test-utils";
import type { ExtractionFact } from "../../../shared/model";
import { fact, lines, mount, openAll, reset, world } from "./PersonFactsWorld";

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

  it("asks for one person's facts by node id, not by name", async () => {
    world.response = { facts: [fact()], total: 1 };
    await mount();

    expect(world.lastQuery.personNodeId).toBe("abc123");
    // A name would collect the namesakes this whole feature exists to keep
    // apart, so it must not be in the query at all.
    expect(world.lastQuery.person).toBeUndefined();
  });

  it("renders a line per claim under a heading", async () => {
    world.response = {
      facts: [fact(), fact({ id: "fact-2", party: "Konfederacja" })],
      total: 2,
    };
    const section = await mount();

    expect(section.find("[data-testid='person-extractions']").exists()).toBe(
      true,
    );
    expect(section.text()).toContain("Fakty z artykułów");
    expect(lines(section)).toHaveLength(2);
  });

  it("shows each fact closed: what it says and where from, and no more", async () => {
    // „fakty jako rozkładalne elementy - czyli dopiero jak użytkownik je
    // kliknie, to pojawia się cytat” - and the reader this answers finds the
    // site too wordy, so a closed line says the fact and nothing else.
    world.response = { facts: [fact()], total: 1 };
    const section = await mount();

    const line = lines(section)[0]!;
    expect(line.text()).toContain("Prawo i Sprawiedliwość");
    expect(line.text()).toContain("członek");
    expect(line.find("[data-testid='person-fact-meta']").text()).toBe(
      "example.com",
    );
    expect(line.text()).not.toContain("radny PiS Piotr Gajda");
    expect(line.find("[data-testid='verdict-buttons']").exists()).toBe(false);

    await openAll(section);
    expect(lines(section)[0]!.text()).toContain("radny PiS Piotr Gajda");
  });

  it("offers a verdict in every opened line, without opening a listener", async () => {
    // A reader looking up one person should be able to judge what is said
    // about them where it is shown. `ExtractionQuickVerdict` is a write and
    // nothing else; `useVotes` - what the review queue's copy of this row is
    // built on - subscribes to the fact's vote document.
    world.response = {
      facts: [fact(), fact({ id: "fact-2", party: "Konfederacja" })],
      total: 2,
    };
    const section = await mount();
    await openAll(section);

    expect(section.findAll("[data-testid='verdict-buttons']")).toHaveLength(2);
    expect(useVotes).not.toHaveBeenCalled();
  });

  it("offers to move each fact into the reader's own note", async () => {
    // What a verdict on its own leads to: „poprawny” is a number nobody reads
    // back, while a note entry stands in the section above under the reader's
    // name and is what the article promotion runs over.
    world.response = {
      facts: [fact(), fact({ id: "fact-2", party: "Konfederacja" })],
      total: 2,
    };
    const section = await mount();
    await openAll(section);

    const buttons = section.findAll("[data-testid='extraction-add-to-note']");
    expect(buttons).toHaveLength(2);
    expect(buttons[0]!.text()).toContain("Dodaj do notatki");
  });

  it("offers to make a relation of each fact that can become one", async () => {
    // „Brakuje chyba jeszcze promocji do krawędzi” - the queue and the
    // article's page could turn a fact into a relation, the person's own page
    // could only file it in a note. A party membership has no relation to
    // become (a party is not a node), so its line has no such button.
    world.response = {
      facts: [
        fact({
          id: "job",
          fact_type: "employment",
          organization: "Spółka Wodna",
          role: "prezes zarządu",
        }),
        fact({ id: "party" }),
      ],
      total: 2,
    };
    const section = await mount();
    await openAll(section);

    const buttons = section.findAll("[data-testid='extraction-promote']");
    expect(buttons).toHaveLength(1);
    expect(buttons[0]!.text()).toContain("Utwórz powiązanie");
  });

  it("leads from each fact to its article's page on the site", async () => {
    // The quote goes out to the newspaper; the article's page here - its
    // topics, who else it names, the other facts in it - was reachable from
    // nowhere on a person's page.
    world.response = {
      facts: [
        fact({ articleNodeId: "art1" }),
        fact({ id: "fact-2", party: "Konfederacja" }),
      ],
      total: 2,
    };
    const section = await mount();
    await openAll(section);

    const links = section.findAll("[data-testid='extraction-article-page']");
    expect(links).toHaveLength(1);
    expect(links[0]!.attributes("href")).toBe("/entity/article/art1");
  });

  describe("one claim from several articles", () => {
    // „Wtedy możemy też je złączyć jeśli mamy ten sam fakt z różnych
    // źródeł.”
    const fromTwoPapers = () => [
      fact({
        id: "tvn",
        articleUrl: "tvn24.pl/a",
        articleDomain: "tvn24.pl",
        justification: "posłanka PiS",
      }),
      fact({
        id: "rmf",
        articleUrl: "rmf24.pl/b",
        articleDomain: "rmf24.pl",
        party: "prawo i sprawiedliwość",
        justification: "z PiS",
      }),
    ];

    it("is one line, which says how many articles it was read in", async () => {
      world.response = { facts: fromTwoPapers(), total: 2 };
      const section = await mount();

      expect(lines(section)).toHaveLength(1);
      expect(section.find("[data-testid='person-fact-meta']").text()).toBe(
        "2 źródła",
      );
    });

    it("opens to every article's quote, each judged on its own", async () => {
      // A vote is about one extraction - does this quote say this - so a
      // reader who confirmed one article's quote has said nothing about the
      // other's, and each keeps its own buttons and its own vote document.
      world.response = { facts: fromTwoPapers(), total: 2 };
      const section = await mount();
      await openAll(section);

      const sources = section.findAll("[data-testid='person-fact-source']");
      expect(sources).toHaveLength(2);
      expect(sources[0]!.text()).toContain("posłanka PiS");
      expect(sources[1]!.text()).toContain("z PiS");
      expect(
        sources.map(
          (source) => source.findAll("[data-testid='verdict-buttons']").length,
        ),
      ).toEqual([1, 1]);
    });

    it("counts once in the chips over it", async () => {
      world.response = {
        facts: [
          ...fromTwoPapers(),
          fact({ id: "brat", fact_type: "personal_relation", object: "Jan" }),
        ],
        total: 3,
      };
      const section = await mount();

      const filter = section.find("[data-testid='person-extractions-filter']");
      expect(filter.text()).toContain("Wszystkie (2)");
      expect(filter.text()).toContain("Członkostwo partyjne (1)");
    });

    it("is one relation, made or not, whichever article it was made from", async () => {
      // „Utwórz powiązanie” belongs to the claim: two articles saying one
      // thing are one relation, so a promotion from either retires the button.
      const job = {
        fact_type: "employment" as const,
        organization: "Spółka Wodna",
        role: "prezes zarządu",
        party: undefined,
      };
      world.response = {
        facts: [
          fact({ id: "new", articleUrl: "tvn24.pl/a", ...job }),
          fact({
            id: "old",
            articleUrl: "rmf24.pl/b",
            promotedEdgeIds: ["edge-1"],
            ...job,
          }),
        ],
        total: 2,
      };
      const section = await mount();
      await openAll(section);

      expect(lines(section)).toHaveLength(1);
      expect(section.find("[data-testid='extraction-promote']").exists()).toBe(
        false,
      );
      expect(
        section.findAll("[data-testid='extraction-promoted']"),
      ).toHaveLength(1);
    });

    it("is confirmed once one of its articles is", async () => {
      world.response = {
        facts: [
          fact({ id: "open", party: "Partia Niesprawdzona" }),
          ...fromTwoPapers().map((each, index) =>
            index === 1
              ? {
                  ...each,
                  stats: {
                    votes: { correct: 1, humanVoted: true, humanCount: 1 },
                  } as ExtractionFact["stats"],
                }
              : each,
          ),
        ],
        total: 3,
      };
      const section = await mount();

      expect(lines(section)[0]!.text()).toContain("Prawo i Sprawiedliwość");
      expect(
        section.find("[data-testid='person-extractions-confirmed']").exists(),
      ).toBe(true);
    });
  });

  it("says in the open that the facts may be wrong, and the rest behind the (i)", async () => {
    // „Ten tekst podobnie jak w notatce powinien być domyślnie schowany bo
    // robi bloat” - four sentences stood between the heading and the cards.
    // The warning is the half a reader needs before trusting a card, so it
    // stays; how to judge one is a click away.
    world.response = { facts: [fact()], total: 1 };
    const section = await mount();

    expect(section.get("[data-testid='person-extractions-lead']").text()).toBe(
      "Automatycznie wyszukane w prasie - mogą być błędne.",
    );
    expect(section.text()).not.toContain("po imieniu i nazwisku");

    await section.get("[data-testid='section-info']").trigger("click");
    await flushPromises();
    expect(document.body.textContent).toContain("po imieniu i nazwisku");
    expect(document.body.textContent).toContain("„To nie ta osoba”");
  });

  it("renders nothing at all when the person has no matched facts", async () => {
    world.response = { facts: [], total: 0 };
    const section = await mount();

    // Not an empty heading: a section announcing itself over empty space reads
    // as a page that failed to load, and most people have no matched facts.
    expect(section.find("[data-testid='person-extractions']").exists()).toBe(
      false,
    );
    expect(section.text()).not.toContain("Fakty z artykułów");
  });

  it("stays silent when the query fails", async () => {
    // The composite index this query needs is deployed by hand, so a failing
    // endpoint is a state a public person page can really be in. It must cost
    // the page a section, not the render.
    world.response = null;
    const section = await mount();

    expect(section.find("[data-testid='person-extractions']").exists()).toBe(
      false,
    );
  });

  it("says so when it is showing only part of what was found", async () => {
    world.response = { facts: [fact()], total: 40 };
    const section = await mount();

    expect(
      section.find("[data-testid='person-extractions-hidden']").text(),
    ).toContain("40");
  });

  describe("what readers have made of the facts", () => {
    it("puts what readers confirmed above what nobody has judged", async () => {
      world.response = {
        facts: [
          fact({ id: "open", party: "Partia Niesprawdzona" }),
          fact({
            id: "confirmed",
            party: "Partia Potwierdzona",
            stats: {
              votes: { correct: 2, humanVoted: true, humanCount: 2 },
            } as ExtractionFact["stats"],
          }),
        ],
        total: 2,
      };
      const section = await mount();

      const shown = lines(section);
      expect(shown).toHaveLength(2);
      // Confirmed first, whatever order the endpoint sent them in.
      expect(shown[0]!.text()).toContain("Partia Potwierdzona");
      expect(shown[1]!.text()).toContain("Partia Niesprawdzona");
      expect(shown[1]!.classes()).toContain("fact-row--muted");
      // The rail says it before anything is opened.
      expect(shown[0]!.classes()).toContain("arow--tone-success");
      expect(
        section.find("[data-testid='person-extractions-confirmed']").exists(),
      ).toBe(true);
      expect(
        section.find("[data-testid='person-extractions-open']").exists(),
      ).toBe(true);
    });

    it("draws no line when everything is on the same side of it", async () => {
      // Almost every person's facts are entirely unjudged today, and a heading
      // saying so over all of them is the lead paragraph again in small type.
      world.response = {
        facts: [fact(), fact({ id: "fact-2", party: "Konfederacja" })],
        total: 2,
      };
      const section = await mount();

      expect(
        section.find("[data-testid='person-extractions-open']").exists(),
      ).toBe(false);
      expect(lines(section)[0]!.classes()).not.toContain("fact-row--muted");
    });

    it("counts the people who voted on a fact, on the closed line", async () => {
      // „Dobrze jakby było widać gdzieś jakiś licznik głosów na dany fakt”.
      world.response = {
        facts: [
          fact({
            stats: {
              votes: { correct: 2, humanVoted: true, humanCount: 2 },
            } as ExtractionFact["stats"],
          }),
        ],
        total: 1,
      };
      const section = await mount();

      const count = lines(section)[0]!.find(
        "[data-testid='extraction-vote-count']",
      );
      expect(count.text()).toContain("Potwierdzony");
      expect(count.text()).toContain("2 głosy");
    });

    it("says nothing about votes on a fact nobody has read", async () => {
      world.response = { facts: [fact()], total: 1 };
      const section = await mount();

      expect(
        section.find("[data-testid='extraction-vote-count']").exists(),
      ).toBe(false);
    });
  });
});
