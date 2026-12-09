import { describe, it, expect, vi, beforeEach } from "vitest";
import { flushPromises, type VueWrapper } from "@vue/test-utils";
import { mountSuspended, registerEndpoint } from "@nuxt/test-utils/runtime";
import PomocPage from "../../app/pages/pomoc.vue";
import type CardAction from "../../app/components/card/Action.vue";
import { HELP_PATHS, HELP_TASKS } from "../../shared/analytics";
import {
  useFeedbackDialog,
  useFeedbackDialogKind,
} from "../../app/composables/feedbackDialog";
import { scoreModels } from "../../app/composables/votes";

/** Mocked at the composable rather than at the tracker: the question is which
 * goal the page decided to fire, not whether the plausible plugin booted. */
const trackGoal = vi.fn();
const setGlobalProp = vi.fn();
vi.mock("~/composables/analytics", () => ({
  trackGoal: (...args: unknown[]) => trackGoal(...args),
  setGlobalProp: (...args: unknown[]) => setGlobalProp(...args),
}));

beforeEach(() => trackGoal.mockClear());

// Vuetify's tooltips observe their activator, and happy-dom ships no
// ResizeObserver.
global.ResizeObserver = class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

registerEndpoint("/api/stats/queueTiers", () => ({
  tiers: [
    { tier: 1, toCheck: 407, examples: [] },
    { tier: 2, toCheck: 859, examples: [] },
    { tier: 3, toCheck: 1320, examples: [] },
  ],
}));

registerEndpoint("/api/stats/progress", () => ({
  total: 100,
  approved: 40,
  reviewed: 30,
  toCheck: 30,
}));

/** The cards in one part of the page. A section is a DOM wrapper, whose
 * `findAllComponents` is untyped, so the cards are named here. */
const cardsIn = (section: {
  findAllComponents: (selector: object) => unknown;
}) =>
  section.findAllComponents({ name: "CardAction" }) as VueWrapper<
    InstanceType<typeof CardAction>
  >[];

const mount = async () => {
  const wrapper = await mountSuspended(PomocPage);
  // `useStats()` does not await its `useAsyncData`; see the same note in
  // tests/components/card/CallToAction.test.ts.
  await flushPromises();
  return wrapper;
};

/** The page the owner wants to be able to point at when somebody asks how they
 * can help. What it is worth depends on two things a screenshot cannot check:
 * that every door it lists actually opens, and that it says which of them cost
 * an account - the page it replaces promised „nie potrzebujesz konta ani
 * doświadczenia” directly above two links that both carry the auth
 * middleware. */
describe("PomocPage", () => {
  it("offers one tile per declared path, and each scrolls to a real section", async () => {
    const wrapper = await mount();

    const anchors = wrapper
      .findAll("a[href^='#']")
      .map((a) => a.attributes("href")!.slice(1));
    expect(anchors).toEqual([...HELP_PATHS]);

    for (const path of HELP_PATHS) {
      expect(wrapper.find(`section#${path}`).exists()).toBe(true);
    }
  });

  it("gives every card somewhere to go, or something to open", async () => {
    const wrapper = await mount();

    const cards = wrapper.findAllComponents({ name: "CardAction" });
    expect(cards.length).toBeGreaterThan(10);

    for (const card of cards) {
      const goesSomewhere = Boolean(card.props("to") || card.props("href"));
      // A card with no destination is a button, and the only reason to be one
      // is to open a dialog - so somebody has to be listening for `activate`.
      const opensSomething = Boolean(card.vm.$.vnode.props?.onActivate);
      expect(
        goesSomewhere || opensSomething,
        `„${card.props("title")}” leads nowhere`,
      ).toBe(true);
    }
  });

  it("says which of the checking tasks need an account", async () => {
    const wrapper = await mount();

    // The three difficulty tiers the page opens with - every door out of them
    // is the queue or a vote, and none of those can be cast without a name
    // attached.
    const tiers = wrapper
      .get("section#sprawdzanie")
      .findAll(".v-chip")
      .map((chip) => chip.text());
    expect(tiers).toEqual(Array(3).fill("po zalogowaniu"));

    // The same goes for four of the rest. Reading a declaration's crop is
    // open to readers without an account, and the
    // note above the cards says so.
    const more = wrapper.get("section#wiecej-sprawdzania");
    const access = Object.fromEntries(
      cardsIn(more).map((card) => [
        card.props("to"),
        card.get(".v-chip").text(),
      ]),
    );
    expect(access).toEqual({
      "/eksploruj/nowe": "po zalogowaniu",
      "/oswiadczenia": "bez konta",
      "/ekstrakcje/kategoryzacja": "po zalogowaniu",
      "/eksploruj/tabela": "po zalogowaniu",
      "/qa": "po zalogowaniu",
    });
    expect(more.text()).toContain("Daty z oświadczeń odczytasz i bez konta.");
  });

  // The owner's report: the tiers sat inside the third section, under two
  // others and four cards of their own, where „możesz sprawdzać osoby” should
  // be the first thing a visitor meets.
  it("opens with checking people, in the three tiers, before any other way to help", async () => {
    const wrapper = await mount();

    expect(wrapper.findAll("h2")[0]!.text()).toBe("Możesz sprawdzać osoby");

    const tiers = wrapper.get('[data-testid="queue-tiers"]');
    expect(tiers.element.closest("section")?.id).toBe("sprawdzanie");
    const firstTile = wrapper.get("a[href^='#']").element;
    expect(
      tiers.element.compareDocumentPosition(firstTile) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  // Moving the tiers up left the rest of the page pointing past them: „Chcę
  // sprawdzać dane” scrolled to the old section below the tiers, which opened
  // with a second introduction to the same work.
  it("sends a reader who picks checking to the tiers, and follows them with the rest of the work", async () => {
    const wrapper = await mount();

    expect(wrapper.find("a[href='#sprawdzanie']").exists()).toBe(true);
    expect(
      wrapper
        .get("section#sprawdzanie")
        .find('[data-testid="queue-tiers"]')
        .exists(),
    ).toBe(true);

    expect(wrapper.get("section#wiecej-sprawdzania h2").text()).toBe(
      "Więcej do sprawdzania",
    );
  });

  it("hands out the three difficulty tiers, with what is left in each", async () => {
    const wrapper = await mount();

    const tiers = wrapper.get('[data-testid="queue-tiers"]');
    expect(tiers.text()).toContain("407 osób do sprawdzenia");
    expect(
      wrapper
        .findAllComponents({ name: "CardAction" })
        .map((card) => card.props("to"))
        .filter((to?: string) => to?.startsWith("/eksploruj/nowe?tier=")),
    ).toEqual([
      "/eksploruj/nowe?tier=1&order=votes",
      "/eksploruj/nowe?tier=2&order=votes",
      "/eksploruj/nowe?tier=3&order=votes",
    ]);
  });

  it("has dropped the promise that contradicted them", async () => {
    const wrapper = await mount();

    expect(wrapper.text()).not.toContain("Nie potrzebujesz konta");
  });

  it("drops the expired Discord invite and adds the live fundraiser", async () => {
    const wrapper = await mount();

    // discord.com/invite/QvU5syTZ answers `{"code": 50270, "message": "Invite
    // is expired."}` - the card was a dead end on the page whose whole job is
    // that none of them are.
    expect(wrapper.html()).not.toContain("discord.com");
    expect(wrapper.html()).toContain("zrzutka.pl/rd7ssx/pay");
    expect(wrapper.html()).toContain("patronite.pl/romb.me");
  });

  // The bug this replaces: the old page guarded its handler on `action.href &&`,
  // so the two internal quick actions - the two the project most wants taken -
  // fired nothing at all, and the dashboard could not tell a page nobody used
  // from a page whose clicks were never counted.
  it("counts a click on a card that stays on the site", async () => {
    const wrapper = await mount();

    await wrapper
      .get("section#minuta")
      .findAllComponents({ name: "CardAction" })[1]!
      .trigger("click");

    expect(trackGoal).toHaveBeenCalledWith("cta:task", {
      task: "tabela",
      from: "pomoc",
    });
  });

  // The card went up before HELP_TASKS had a name for it, and its clicks went
  // uncounted until it did.
  it("counts a click on the declarations card under its own name", async () => {
    const wrapper = await mount();

    const card = cardsIn(wrapper.get("section#wiecej-sprawdzania")).find(
      (card) => card.props("to") === "/oswiadczenia",
    );
    await card!.trigger("click");

    expect(trackGoal).toHaveBeenCalledWith("cta:task", {
      task: "oswiadczenia",
      from: "pomoc",
    });
  });

  it("fires a declared task name for every card that reports one", async () => {
    const wrapper = await mount();
    // happy-dom follows the mailto: card by moving the window to that address,
    // which a browser never does, and every later route then fails to resolve
    // against it.
    wrapper.element.addEventListener("click", (event) =>
      event.preventDefault(),
    );

    for (const card of wrapper.findAllComponents({ name: "CardAction" })) {
      await card.trigger("click");
    }

    const tasks = trackGoal.mock.calls
      .filter(([goal]) => goal === "cta:task")
      .map(([, props]) => (props as { task: string }).task);

    expect(tasks.length).toBeGreaterThan(0);
    for (const task of tasks) expect(HELP_TASKS).toContain(task);
  });

  it("names every scoring model in the FAQ, with what it looks at", async () => {
    const wrapper = await mount();

    const panel = wrapper
      .findAllComponents({ name: "VExpansionPanel" })
      .find((candidate) =>
        candidate.text().includes("Co liczą Wasze modele?"),
      )!;
    // The panel draws its text only once it has been opened.
    await panel.get("button").trigger("click");
    await flushPromises();

    const models = Object.values(scoreModels);
    expect(models).toHaveLength(9);
    for (const { label, what } of models) {
      expect(panel.text()).toContain(`${label} - ${what}`);
    }
    expect(panel.text()).toContain(
      "Strony publikuje redakcja albo automat, według stałych reguł.",
    );
  });

  it("names the report button, which is the cheapest way in and was never listed", async () => {
    const wrapper = await mount();

    expect(wrapper.get("section#minuta").text()).toContain(
      "Napisz, co jest nie tak",
    );
  });

  it("opens the report on something wrong, not on a missing person", async () => {
    const wrapper = await mount();

    cardsIn(wrapper.get("section#minuta"))
      .find((card) => card.props("title") === "Napisz, co jest nie tak")!
      .vm.$emit("activate");

    expect(useFeedbackDialog().value).toBe(true);
    expect(useFeedbackDialogKind().value).toBe("bug");
    useFeedbackDialog().value = false;
  });
});
