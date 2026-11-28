import { describe, it, expect, vi, beforeEach } from "vitest";
import { mountSuspended } from "@nuxt/test-utils/runtime";
import { flushPromises } from "@vue/test-utils";
import { computed, nextTick, ref } from "vue";
import * as firestore from "firebase/firestore";
import EntityDetailsCard from "../../app/components/EntityDetailsCard.vue";
import PartyChip from "../../app/components/PartyChip.vue";
import {
  anonymousRequest,
  authRequest,
  useAuthState,
} from "~/composables/auth";
import type { Article, Person } from "../../shared/model";
import type { PersonDeclarations } from "../../shared/declarations";

vi.mock("~/composables/auth", () => ({
  useAuthState: vi.fn(() => ({
    user: ref({ uid: "test-user" }),
    isAdmin: ref(false),
  })),
  authFetch: vi.fn(),
  // A draft's declaration crops, for a signed-in reader.
  authRequest: vi.fn(),
  // A person's declarations, for the line under the facts.
  anonymousRequest: vi.fn(),
}));

vi.mock("@plausible-analytics/tracker", () => ({
  init: vi.fn(),
  track: vi.fn(),
}));

/** The vote pill, without its subscription. For a signed in reader the real
 * `useVotes` opens a live Firestore listener on their vote. No Firestore runs
 * under vitest, so the listener only ever fails to reach the emulator at
 * 127.0.0.1:8080, and Firestore logs each failure, retry after retry, for as
 * long as it lives - past the end of this file, whose mounts are never torn
 * down. The first failure lands as the last test ends, and a log still on its
 * way to vitest when the worker closes fails the whole run with every test
 * passing: "Closing rpc while "onUserConsoleLog" was pending" (main's Vitest
 * on 10-28, 10-29 and 11-01, the morning check on 10-27, 10-28, 10-30 and
 * 11-11). Nothing here asks about the vote. */
vi.mock("~/composables/votes", async (importOriginal) => {
  const actual = await importOriginal<typeof import("~/composables/votes")>();
  const useVotes: typeof actual.useVotes = (_id, category) => ({
    userCategoryVotes: computed(() => ({})),
    config: actual.voteCategoryConfig[category],
    loading: ref(false),
    castVote: vi.fn(),
  });
  return { ...actual, useVotes };
});

const person: Person = {
  id: "jan",
  type: "person",
  name: "Jan Kowalski",
} as Person;

/** The admin controls sit behind `d-none d-md-flex`, so a query on the text is
 * what tells them apart - the class is a media query, not a mount condition. */
const buttonLabels = (wrapper: {
  findAll: (s: string) => { text(): string }[];
}) => wrapper.findAll(".v-btn").map((b) => b.text());

const mountCard = (isAdmin: boolean, extraLocations?: string[]) => {
  (useAuthState as unknown as ReturnType<typeof vi.fn>).mockReturnValue({
    user: ref({ uid: "test-user" }),
    isAdmin: ref(isAdmin),
  });
  return mountSuspended(EntityDetailsCard, {
    props: { entity: person, type: "person", extraLocations },
  });
};

describe("EntityDetailsCard", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // What the endpoints say of a page with no declaration on record.
    vi.mocked(authRequest).mockRejectedValue(new Error("Page not found"));
    vi.mocked(anonymousRequest).mockRejectedValue(
      Object.assign(new Error("Page not found"), { statusCode: 404 }),
    );
  });

  it("shows a signed-in reader a draft's declarations under the facts, and asks nothing of a public page", async () => {
    vi.mocked(authRequest).mockImplementation(async (url: string) => {
      if (url === "/api/nodes/jan-szkic/declaration-crops") {
        return {
          publication: null,
          crops: [],
          searches: [
            {
              year: 2018,
              office: "Rada gminy",
              unit: "Strzelin (gmina miejsko-wiejska)",
              status: null,
              reason: null,
              files: 0,
              bipUrl: null,
            },
          ],
          links: [],
        };
      }
      throw new Error("Page not found");
    });
    const draft = await mountSuspended(EntityDetailsCard, {
      props: {
        entity: { ...person, id: "jan-szkic", published: false } as Person,
        type: "person",
      },
    });
    await flushPromises();
    const html = draft.html();
    const block = html.indexOf('data-testid="person-draft-declarations"');
    expect(block).toBeGreaterThan(html.indexOf("Data urodzenia"));
    expect(
      draft.get('[data-testid="person-draft-declarations"]').text(),
    ).toContain("Nie mamy oświadczenia majątkowego.");

    const live = await mountSuspended(EntityDetailsCard, {
      props: {
        entity: { ...person, id: "jan-publiczny", published: true } as Person,
        type: "person",
      },
    });
    await flushPromises();
    expect(
      live.find('[data-testid="person-draft-declarations"]').exists(),
    ).toBe(false);
    expect(authRequest).not.toHaveBeenCalledWith(
      "/api/nodes/jan-publiczny/declaration-crops",
      expect.anything(),
    );
  });

  it("asks nothing of a draft's declarations for a reader who is not signed in", async () => {
    (useAuthState as unknown as ReturnType<typeof vi.fn>).mockReturnValue({
      user: ref(null),
      isAdmin: ref(false),
    });
    await mountSuspended(EntityDetailsCard, {
      props: {
        entity: { ...person, id: "jan-gosc", published: false } as Person,
        type: "person",
      },
    });
    await flushPromises();
    expect(authRequest).not.toHaveBeenCalledWith(
      "/api/nodes/jan-gosc/declaration-crops",
      expect.anything(),
    );
    // Signed in again, as the tests after this one take for granted.
    (useAuthState as unknown as ReturnType<typeof vi.fn>).mockReturnValue({
      user: ref({ uid: "test-user" }),
      isAdmin: ref(false),
    });
  });

  it("vouches for the birth date under the facts when a declaration confirms it", async () => {
    const declarations: PersonDeclarations = {
      autoPublished: null,
      declarations: [
        {
          url: "https://bip.example.pl/oswiadczenie-2024.pdf",
          year: 2024,
          unit: "Strzelin (gmina miejsko-wiejska)",
          office: "Rada gminy",
        },
      ],
    };
    vi.mocked(anonymousRequest).mockImplementation(async (url: string) => {
      if (url === "/api/nodes/jan-bip/declarations") return declarations;
      throw Object.assign(new Error("Page not found"), { statusCode: 404 });
    });
    // Its own id: the declarations are kept under the node's key. Public, as
    // a page whose date a declaration confirmed is.
    const wrapper = await mountSuspended(EntityDetailsCard, {
      props: {
        entity: {
          ...person,
          id: "jan-bip",
          birthDate: "1968-03-14",
          published: true,
        } as Person,
        type: "person",
      },
    });
    await flushPromises();

    expect(anonymousRequest).toHaveBeenCalledWith(
      "/api/nodes/jan-bip/declarations",
      { method: "GET" },
    );
    const html = wrapper.html();
    const facts = html.indexOf("Data urodzenia");
    const note = html.indexOf('data-testid="person-declarations-pointer"');
    expect(facts).toBeGreaterThan(-1);
    expect(note).toBeGreaterThan(facts);
    expect(
      wrapper.get('[data-testid="person-declarations-pointer"]').text(),
    ).toContain("zgadza się");
  });

  it("says nothing of declarations a page does not have", async () => {
    const wrapper = await mountSuspended(EntityDetailsCard, {
      props: { entity: { ...person, id: "jan-none" }, type: "person" },
    });
    await flushPromises();

    expect(
      wrapper.find('[data-testid="person-declarations-pointer"]').exists(),
    ).toBe(false);
  });

  it("offers an admin the explore shortcut next to the revisions one", async () => {
    const wrapper = await mountCard(true);
    const labels = buttonLabels(wrapper);
    expect(labels).toContain("Eksploruj");
    expect(labels).toContain("Rewizje");
  });

  it("hides both from a reader who is not an admin", async () => {
    const wrapper = await mountCard(false);
    const labels = buttonLabels(wrapper);
    expect(labels).not.toContain("Eksploruj");
    expect(labels).not.toContain("Rewizje");
  });

  it("opens the registers and a query per place the page knows about", async () => {
    const open = vi.fn();
    vi.stubGlobal("open", open);

    // The button is a menu now, so the tabs are one item inside it rather than
    // what the button itself does.
    const wrapper = await mountCard(true, ["Kraków"]);
    const explore = wrapper
      .findAll(".v-btn")
      .find((b) => b.text() === "Eksploruj");
    await explore!.trigger("click");
    await nextTick();
    const all = document.querySelector<HTMLElement>(
      '[data-testid="person-search-all"]',
    );
    expect(all).not.toBeNull();
    all!.click();
    await nextTick();

    const opened = open.mock.calls.map((call) => decodeURIComponent(call[0]));
    expect(opened.some((url) => url.startsWith("https://rejestr.io/"))).toBe(
      true,
    );
    expect(opened.some((url) => url.includes("wikipedia.org"))).toBe(true);
    expect(opened).toContain(
      "https://www.google.com/search?q=Jan Kowalski PKW",
    );
    // The election town the entity itself does not carry - only the page's
    // edges do, and it reaches the button as `extraLocations`.
    expect(opened).toContain(
      "https://www.google.com/search?q=Jan Kowalski Kraków",
    );

    vi.unstubAllGlobals();
  });

  it("lets a long name send the party chips to the next line rather than squeeze them", async () => {
    // jsdom lays nothing out, so this pins the two things the row needs: it
    // may wrap, and `v-card-title`'s `white-space: nowrap` is lifted. With the
    // row on one line a long name kept its full width and the chip - the only
    // item whose `overflow: hidden` lets it shrink - took all the squeeze: on a
    // 393px phone „Wioletta Paprocka-Ślusarska” left her „PO” 13px of its 40.
    const wrapper = await mountSuspended(EntityDetailsCard, {
      props: {
        entity: {
          ...person,
          name: "Wioletta Paprocka-Ślusarska",
          parties: ["PO"],
        } as Person,
        type: "person",
      },
    });
    const title = wrapper.get(".v-card-title");
    expect(title.find(".chip").text()).toBe("PO");
    expect(title.classes()).toContain("flex-wrap");
    expect(title.classes()).toContain("text-wrap");
  });

  it("puts a party only a backing ties the person to after the rest, in the backing chip", async () => {
    const wrapper = await mountSuspended(EntityDetailsCard, {
      props: {
        entity: { ...person, parties: ["PO", "PSL"] } as Person,
        type: "person",
        backed: { PSL: ["2018"] },
      },
    });
    const chips = wrapper.findAllComponents(PartyChip);

    expect(chips.map((chip) => chip.props("party"))).toEqual(["PO", "PSL"]);
    expect(chips[0]!.props("tie")).toBeUndefined();
    expect(chips[1]!.props("tie")).toBe("backing");
    expect(chips[1]!.props("note")).toBe(
      "Poparcie kandydatury w wyborach 2018 (PKW)",
    );
    // Reached by the keyboard, for its note.
    expect(chips[1]!.get(".chip").attributes("tabindex")).toBe("0");
  });

  it("leads with the main party, whatever ties the person to it (decision on 2026-11-28)", async () => {
    const chips = async (fields: Partial<Person>) => {
      const wrapper = await mountSuspended(EntityDetailsCard, {
        props: { entity: { ...person, ...fields } as Person, type: "person" },
      });
      return wrapper
        .findAllComponents(PartyChip)
        .map((chip) => [
          chip.props("party"),
          chip.props("tie") === "connected",
        ]);
    };

    expect(await chips({ parties: ["PiS", "PSL"], mainParty: "PSL" })).toEqual([
      ["PSL", false],
      ["PiS", false],
    ]);
    // His own voters' committee, and his brother's party, which he is
    // counted under.
    expect(
      await chips({ parties: ["Inne"], connectedParties: ["PO"] }),
    ).toEqual([
      ["PO", true],
      ["Inne", false],
    ]);
  });

  it("marks an unpublished page as a draft, and says nothing on a live one", async () => {
    const draft = await mountCard(false);
    expect(draft.text()).toContain("szkic");

    const live = await mountSuspended(EntityDetailsCard, {
      props: {
        entity: { ...person, published: true } as Person,
        type: "person",
      },
    });
    expect(live.text()).not.toContain("szkic");
  });

  /** What the stand-in for `useVotes` above is for: no mount here may leave a
   * live Firestore listener behind. With no emulator it only ever logs failed
   * connections, and one of those landing as vitest closes the worker fails
   * the run with every test passing. A control the card gains with a listener
   * of its own needs a stand-in as well, and this says so on the first run
   * rather than in one CI run out of a few. An admin's card has every control
   * there is. */
  it("opens no Firestore listener, even with every control an admin gets", async () => {
    const listen = vi.spyOn(firestore, "onSnapshot");
    try {
      await mountCard(true);
      await flushPromises();
      expect(listen).not.toHaveBeenCalled();
    } finally {
      listen.mockRestore();
    }
  });
});

/** The card an article gets when it is opened by id: a draft, or one of the
 * articles an import stored without a name, which have no readable url. */
describe("EntityDetailsCard for an article", () => {
  const nameless = {
    id: "art",
    type: "article",
    name: "",
    sourceURL: "https://www.psl.pl/mamy-liste-357tlustych-kotow",
  } as Article;

  const mountArticle = (signedIn: boolean) => {
    (useAuthState as unknown as ReturnType<typeof vi.fn>).mockReturnValue({
      user: ref(signedIn ? { uid: "test-user" } : null),
      isAdmin: ref(false),
    });
    return mountSuspended(EntityDetailsCard, {
      props: { entity: nameless, type: "article" },
    });
  };

  it("says an article has no title rather than showing an empty heading", async () => {
    const wrapper = await mountArticle(true);
    expect(wrapper.get("h1").text()).toBe("Artykuł bez tytułu");
  });

  it("gives a signed in reader the pencil to name it", async () => {
    const wrapper = await mountArticle(true);
    expect(
      wrapper.find('[data-testid="article-propose-change"]').exists(),
    ).toBe(true);
  });

  it("gives a reader who is not signed in no pencil", async () => {
    // Szymon, 2026-10-24: for signed in readers only, as on the article page.
    const wrapper = await mountArticle(false);
    expect(
      wrapper.find('[data-testid="article-propose-change"]').exists(),
    ).toBe(false);
  });
});
