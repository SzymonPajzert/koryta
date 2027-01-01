import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { mountSuspended, registerEndpoint } from "@nuxt/test-utils/runtime";
import { clearNuxtData } from "#app";
import EventFeed from "../../../app/components/home/EventFeed.vue";
import type {
  RecentEmployment,
  RecentEmployments as Response,
} from "../../../server/api/edges/recentEmployments.get";
import type { BlogPostSummary } from "../../../shared/blog";

/** The pages the endpoint will hand out, keyed by the cursor that asks for
 * them. `null` is the first page, which carries no cursor. */
let pages: Record<string, Response> = {};

/** Every cursor the component asked for, in order, so a test can say it never
 * asked twice for the same page. */
const asked: (string | null)[] = [];

/** Set while the endpoint is down. */
let down = false;

/** How many jobs the last request asked for. */
let limit: string | null = null;

/** What /api/blog will answer with, and whether it is down. Empty by default,
 * so every test that is about the employment paging stays about that. */
let posts: BlogPostSummary[] = [];
let postsFail = false;

registerEndpoint("/api/blog", (): BlogPostSummary[] => {
  if (postsFail) throw new Error("the blog is down");
  return posts;
});

registerEndpoint("/api/edges/recentEmployments", (event) => {
  const query = new URL(event.node.req.url ?? "/", "http://test").searchParams;
  const cursor = query.get("cursor");
  limit = query.get("limit");
  if (down) throw createError({ statusCode: 503 });
  asked.push(cursor);
  return pages[cursor ?? "first"] ?? { employments: [], nextCursor: null };
});

function employment(id: string, start = "2024-01-01"): RecentEmployment {
  return {
    id,
    personId: `p-${id}`,
    personName: `Osoba ${id}`,
    parties: [],
    companyId: "orlen",
    companyName: "Orlen",
    role: "Prezes zarządu",
    start_date: start,
    end_date: null,
  };
}

function post(slug: string, date: string): BlogPostSummary {
  return {
    slug,
    path: `/blog/${slug}`,
    title: `Wpis ${slug}`,
    description: "Co wynika z danych.",
    date,
    authors: ["Zespół Koryta.pl"],
    draft: false,
    readingMinutes: 4,
  };
}

/** Mounts and waits for the first page.
 *
 * The component does not await its own fetch - Nuxt settles `useAsyncData`
 * before it serialises a server rendered page, and awaiting would hold the
 * whole route on this one section during a client side navigation. That is
 * exactly the state `mountSuspended` returns in, so the spinner is what is on
 * screen until the request lands.
 */
async function mountFeed() {
  const wrapper = await mountSuspended(EventFeed);
  await vi.waitUntil(
    () =>
      wrapper.find('[data-testid="home-event-feed"]').exists() ||
      wrapper.find('[data-testid="home-event-feed-empty"]').exists() ||
      wrapper.find('[data-testid="home-event-feed-error"]').exists(),
    { timeout: 2000 },
  );
  return wrapper;
}

/** The feed as the reader sees it: every card in the grid, in order, named by
 * its testid. Every card kind is in one list on purpose - the order across
 * them is the thing under test. */
function cardIds(wrapper: Awaited<ReturnType<typeof mountSuspended>>) {
  return wrapper
    .findAll(
      '[data-testid^="recent-employment-"], [data-testid^="blog-post-card-"]',
    )
    .map((card) => card.attributes("data-testid"));
}

/** Drives the load the intersection observer would have driven. jsdom has no
 * IntersectionObserver, so Vuetify's sentinel never fires on its own - the
 * handler under test is reached by emitting what it would have emitted. */
async function scrollToEnd(
  wrapper: Awaited<ReturnType<typeof mountSuspended>>,
): Promise<"ok" | "empty" | "error"> {
  const scroll = wrapper.findComponent({ name: "VInfiniteScroll" });
  let status: "ok" | "empty" | "error" | null = null;
  const done = (s: "ok" | "empty" | "error") => {
    status = s;
  };
  scroll.vm.$emit("load", { side: "end", done });
  await vi.waitUntil(() => status !== null, { timeout: 2000 });
  await wrapper.vm.$nextTick();
  return status!;
}

describe("HomeEventFeed", () => {
  beforeEach(() => {
    asked.length = 0;
    pages = {};
    down = false;
    posts = [];
    postsFail = false;
    // One Nuxt app serves the whole file, so the first page the previous test
    // fetched is still in the payload and the next mount would re-serve it
    // without asking for anything.
    clearNuxtData();
  });

  it("draws a card for every employment on the first page", async () => {
    pages.first = {
      employments: [employment("a"), employment("b")],
      nextCursor: null,
    };

    const wrapper = await mountFeed();

    expect(wrapper.text()).toContain("Osoba a");
    expect(wrapper.text()).toContain("Osoba b");
    expect(wrapper.find('[data-testid="home-event-feed"]').exists()).toBe(true);
  });

  it("appends the next page rather than replacing what is on screen", async () => {
    pages.first = { employments: [employment("a")], nextCursor: "c1" };
    pages.c1 = { employments: [employment("b")], nextCursor: null };

    const wrapper = await mountFeed();
    expect(wrapper.text()).not.toContain("Osoba b");

    await scrollToEnd(wrapper);

    expect(wrapper.text()).toContain("Osoba a");
    expect(wrapper.text()).toContain("Osoba b");
    expect(asked).toEqual([null, "c1"]);
  });

  it("stops asking once the feed says there is nothing behind it", async () => {
    pages.first = { employments: [employment("a")], nextCursor: null };

    const wrapper = await mountFeed();
    const status = await scrollToEnd(wrapper);

    // `empty` is what makes Vuetify stop firing the sentinel, so this is the
    // difference between a settled feed and one that requests forever.
    expect(status).toBe("empty");
    expect(asked).toEqual([null]);
  });

  it("keeps going when a page comes back empty but still carries a cursor", async () => {
    // The endpoint stops scanning before it has filled a page, so an empty
    // page is not the end of the feed - the cursor says whether it is.
    pages.first = { employments: [employment("a")], nextCursor: "c1" };
    pages.c1 = { employments: [], nextCursor: "c2" };
    pages.c2 = { employments: [employment("b")], nextCursor: "c3" };

    const wrapper = await mountFeed();

    // One load, two requests: handing an empty page straight back would leave
    // a button that visibly did nothing.
    expect(await scrollToEnd(wrapper)).toBe("ok");
    expect(asked).toEqual([null, "c1", "c2"]);
    expect(wrapper.text()).toContain("Osoba b");
  });

  it("gives up on a run of empty pages rather than asking forever", async () => {
    // Unbounded, this is what the feed used to do on its own, once every few
    // animation frames, at several hundred document reads a time.
    pages.first = { employments: [employment("a")], nextCursor: "c1" };
    pages.c1 = { employments: [], nextCursor: "c2" };
    pages.c2 = { employments: [], nextCursor: "c3" };
    pages.c3 = { employments: [], nextCursor: "c4" };
    pages.c4 = { employments: [], nextCursor: "c5" };

    const wrapper = await mountFeed();

    expect(await scrollToEnd(wrapper)).toBe("ok");
    expect(asked).toEqual([null, "c1", "c2", "c3"]);
  });

  it("never loads a page by itself - it is a button from the first one", async () => {
    // Otherwise the page has no bottom: every scroll towards the footer adds
    // another screen of cards above it, so the footer is never reached.
    pages.first = { employments: [employment("a")], nextCursor: "c1" };
    pages.c1 = { employments: [employment("b")], nextCursor: "c2" };
    pages.c2 = { employments: [employment("c")], nextCursor: "c3" };

    const wrapper = await mountFeed();
    const scroll = wrapper.findComponent({ name: "VInfiniteScroll" });
    expect(scroll.props("mode")).toBe("manual");

    // A button, not a stop: it still loads, and it stays a button after.
    expect(await scrollToEnd(wrapper)).toBe("ok");
    expect(wrapper.text()).toContain("Osoba b");
    expect(scroll.props("mode")).toBe("manual");

    expect(await scrollToEnd(wrapper)).toBe("ok");
    expect(wrapper.text()).toContain("Osoba c");
    expect(scroll.props("mode")).toBe("manual");
  });

  it("says so when there is nothing to show at all", async () => {
    pages.first = { employments: [], nextCursor: null };

    const wrapper = await mountFeed();

    expect(wrapper.find('[data-testid="home-event-feed-empty"]').exists()).toBe(
      true,
    );
    expect(wrapper.find('[data-testid="home-event-feed"]').exists()).toBe(
      false,
    );
  });

  it("says it could not be read, rather than that there are no jobs", async () => {
    down = true;

    const wrapper = await mountFeed();

    expect(wrapper.find('[data-testid="home-event-feed-error"]').exists()).toBe(
      true,
    );
    expect(wrapper.find('[data-testid="home-event-feed-empty"]').exists()).toBe(
      false,
    );
  });

  describe("on a page the server rendered while the endpoint was down", () => {
    const KEY = "home-recent-employments";

    /** Mounts on what the browser finds there: the error, in a payload Nuxt
     * does not fetch again by itself. */
    async function hydrate(jobs?: Response) {
      const nuxtApp = useNuxtApp();
      nuxtApp.payload.serverRendered = true;
      nuxtApp.payload._errors[KEY] = createError({ statusCode: 503 });
      if (jobs) nuxtApp.payload.data[KEY] = jobs;
      nuxtApp.isHydrating = true;
      try {
        const wrapper = await mountSuspended(EventFeed);
        nuxtApp.isHydrating = false;
        await vi.waitUntil(() => cardIds(wrapper).length > 0, {
          timeout: 2000,
        });
        return wrapper;
      } finally {
        nuxtApp.isHydrating = false;
        nuxtApp.payload.serverRendered = false;
      }
    }

    it("asks for the jobs itself", async () => {
      pages.first = { employments: [employment("a")], nextCursor: null };

      const wrapper = await hydrate();

      expect(cardIds(wrapper)).toEqual(["recent-employment-a"]);
      expect(asked).toEqual([null]);
    });

    it("takes them from the payload where they came with it", async () => {
      const wrapper = await hydrate({
        employments: [employment("a")],
        nextCursor: null,
      });

      expect(cardIds(wrapper)).toEqual(["recent-employment-a"]);
      expect(
        wrapper.find('[data-testid="home-event-feed-error"]').exists(),
      ).toBe(false);
      expect(asked).toEqual([]);
    });
  });

  it("labels the end of the feed in Polish, not Vuetify's English", async () => {
    pages.first = { employments: [employment("a")], nextCursor: null };

    const wrapper = await mountFeed();
    const scroll = wrapper.findComponent({ name: "VInfiniteScroll" });

    expect(scroll.props("emptyText")).toBe("To już wszystko, co wiemy.");
  });

  it("puts a post above the employments of its own day", async () => {
    pages.first = {
      employments: [employment("a", "2026-09-05")],
      nextCursor: null,
    };
    posts = [post("analiza", "2026-09-05")];

    const wrapper = await mountFeed();

    expect(cardIds(wrapper)).toEqual([
      "blog-post-card-analiza",
      "recent-employment-a",
    ]);
  });

  it("holds a post back until the employments have reached its date", async () => {
    // Drawn at the bottom of the first page it would be correct for one
    // moment, and would then jump *up* the page as the next page arrived
    // underneath it - while somebody was reading it.
    pages.first = {
      employments: [
        employment("a", "2026-09-08"),
        employment("b", "2026-09-07"),
      ],
      nextCursor: "c1",
    };
    pages.c1 = {
      employments: [employment("c", "2026-09-02")],
      nextCursor: null,
    };
    posts = [post("analiza", "2026-09-05")];

    const wrapper = await mountFeed();
    expect(cardIds(wrapper)).toEqual([
      "recent-employment-a",
      "recent-employment-b",
    ]);

    await scrollToEnd(wrapper);

    expect(cardIds(wrapper)).toEqual([
      "recent-employment-a",
      "recent-employment-b",
      "blog-post-card-analiza",
      "recent-employment-c",
    ]);
  });

  it("draws the posts the employments never reach once the feed ends", async () => {
    pages.first = {
      employments: [employment("a", "2026-09-08")],
      nextCursor: null,
    };
    posts = [post("analiza", "2026-08-20")];

    const wrapper = await mountFeed();

    expect(cardIds(wrapper)).toEqual([
      "recent-employment-a",
      "blog-post-card-analiza",
    ]);
  });

  describe("how much of it is on the page", () => {
    /** Twenty employments, a day apart and newest first, with a cursor behind
     * them. */
    const twenty = (cursor: string | null = "c1") => ({
      employments: Array.from({ length: 20 }, (_, i) =>
        employment(`e${String(i).padStart(2, "0")}`, day(20 - i)),
      ),
      nextCursor: cursor,
    });
    const day = (n: number) => `2026-08-${String(n).padStart(2, "0")}`;

    /** The page behind it: twenty more, each a month earlier. */
    const twentyMore = (cursor: string | null) => ({
      employments: twenty().employments.map((row) =>
        employment(`${row.id}b`, row.start_date.replace("2026-08", "2026-07")),
      ),
      nextCursor: cursor,
    });

    /** The cards a narrow screen keeps out of sight until „Pokaż więcej”. */
    const folded = (wrapper: Awaited<ReturnType<typeof mountSuspended>>) =>
      wrapper
        .findAll(".event-feed__card--folded")
        .map((card) => card.attributes("data-testid"));

    /** One column, as a phone answers the component's media query. */
    const onAPhone = () =>
      vi
        .spyOn(window, "matchMedia")
        .mockImplementation(
          (query) => ({ matches: true, media: query }) as MediaQueryList,
        );

    afterEach(() => {
      vi.restoreAllMocks();
    });

    it("opens on eight rows of a desktop's two columns, not the whole first request", async () => {
      pages.first = twenty();

      const wrapper = await mountFeed();

      expect(cardIds(wrapper)).toHaveLength(16);
      expect(cardIds(wrapper).at(-1)).toBe("recent-employment-e15");
      expect(asked).toEqual([null]);
    });

    it("counts a post as the row it takes, so the page is still eight rows", async () => {
      pages.first = twenty();
      posts = [post("nowy", "2026-08-21"), post("w-srodku", "2026-08-15")];

      const wrapper = await mountFeed();

      // Two rows for the posts and twelve cards in the other six.
      const ids = cardIds(wrapper);
      expect(ids).toHaveLength(14);
      expect(ids[0]).toBe("blog-post-card-nowy");
      expect(ids).toContain("blog-post-card-w-srodku");
      expect(ids.at(-1)).toBe("recent-employment-e11");
      // A phone's one column is a row a card, a post's among them.
      expect(folded(wrapper)).toEqual(ids.slice(8));
    });

    it("folds a post away on a phone with the rest of the second half", async () => {
      pages.first = twenty();
      posts = [post("nizej", "2026-08-12")];

      const wrapper = await mountFeed();

      expect(folded(wrapper)).toContain("blog-post-card-nizej");
    });

    it("goes straight to a phone's next rows where the posts left nothing folded", async () => {
      onAPhone();
      pages.first = twenty();
      // Eight rows of posts: the desktop's whole first page, and the phone's.
      posts = Array.from({ length: 8 }, (_, i) =>
        post(`p${i}`, `2026-09-0${9 - i}`),
      );

      const wrapper = await mountFeed();
      expect(cardIds(wrapper)).toHaveLength(8);
      expect(folded(wrapper)).toEqual([]);

      expect(await scrollToEnd(wrapper)).toBe("ok");
      expect(cardIds(wrapper)).toHaveLength(16);
      expect(cardIds(wrapper).at(-1)).toBe("recent-employment-e07");
      expect(asked).toEqual([null]);
    });

    it("sends every screen the same sixteen, and folds the second half away for one column", async () => {
      // The server has no viewport to ask, so a count that depended on one
      // would make the page jump as it hydrated. The fold is css, under
      // Vuetify's md - the width the grid goes down to one column at.
      pages.first = twenty();

      const wrapper = await mountFeed();

      expect(folded(wrapper)).toEqual(cardIds(wrapper).slice(8));
    });

    it("shows a phone the folded half before it asks for anything", async () => {
      onAPhone();
      pages.first = twenty();
      pages.c1 = {
        employments: [employment("next", "2026-07-01")],
        nextCursor: null,
      };

      const wrapper = await mountFeed();

      expect(await scrollToEnd(wrapper)).toBe("ok");
      expect(folded(wrapper)).toEqual([]);
      expect(cardIds(wrapper)).toHaveLength(16);
      expect(asked).toEqual([null]);

      // Then eight rows of its one column a click: the four employments still
      // in hand, and the page behind them.
      expect(await scrollToEnd(wrapper)).toBe("empty");
      expect(cardIds(wrapper)).toHaveLength(21);
      expect(cardIds(wrapper).at(-1)).toBe("recent-employment-next");
      expect(asked).toEqual([null, "c1"]);
    });

    it("asks for two first pages at once, so that a desktop's first click needs no request", async () => {
      pages.first = twenty();

      await mountFeed();

      expect(limit).toBe("32");
    });

    it("asks for the next page only when the cards in hand run short", async () => {
      onAPhone();
      pages.first = twenty();
      pages.c1 = twentyMore("c2");

      const wrapper = await mountFeed();
      await scrollToEnd(wrapper);

      // Twenty in hand and sixteen shown, so eight more need the next page.
      expect(await scrollToEnd(wrapper)).toBe("ok");
      expect(cardIds(wrapper)).toHaveLength(24);
      expect(asked).toEqual([null, "c1"]);

      // Forty in hand now, enough for this click and the one after.
      expect(await scrollToEnd(wrapper)).toBe("ok");
      expect(await scrollToEnd(wrapper)).toBe("ok");
      expect(cardIds(wrapper)).toHaveLength(40);
      expect(asked).toEqual([null, "c1"]);
    });

    it("offers to try again after a click that failed, and brings the rows it was for", async () => {
      pages.first = twenty();
      pages.c1 = twentyMore("c2");
      const wrapper = await mountFeed();
      const button = (label: string) =>
        wrapper.findAll("button").find((found) => found.text() === label);

      down = true;
      await button("Pokaż więcej")!.trigger("click");
      await vi.waitUntil(() => button("Spróbuj ponownie"), { timeout: 2000 });

      // What was in hand stays on the page.
      expect(wrapper.text()).toContain("Nie udało się pobrać danych.");
      expect(cardIds(wrapper)).toHaveLength(20);

      down = false;
      await button("Spróbuj ponownie")!.trigger("click");
      await vi.waitUntil(() => button("Pokaż więcej"), { timeout: 2000 });

      expect(cardIds(wrapper)).toHaveLength(32);
      expect(asked).toEqual([null, "c1"]);

      // And the click after it goes on from there.
      await button("Pokaż więcej")!.trigger("click");
      await vi.waitUntil(() => cardIds(wrapper).length > 32, { timeout: 2000 });
      expect(cardIds(wrapper)).toHaveLength(40);
    });

    it("keeps what the last page brought past the cut for the next click", async () => {
      // The endpoint has run out, but not the cards: saying "empty" here
      // would have left eight employments fetched and never drawn.
      pages.first = twenty();
      pages.c1 = twentyMore(null);

      const wrapper = await mountFeed();

      expect(await scrollToEnd(wrapper)).toBe("ok");
      expect(cardIds(wrapper)).toHaveLength(32);

      expect(await scrollToEnd(wrapper)).toBe("empty");
      expect(cardIds(wrapper)).toHaveLength(40);
      expect(asked).toEqual([null, "c1"]);
    });
  });

  it("puts a blog post among the cards by its date, across both columns", async () => {
    pages.first = {
      employments: [
        employment("a", "2026-09-08"),
        employment("b", "2026-09-06"),
        employment("c", "2026-09-02"),
      ],
      nextCursor: null,
    };
    posts = [post("analiza", "2026-09-05")];

    const wrapper = await mountFeed();

    expect(cardIds(wrapper)).toEqual([
      "recent-employment-a",
      "recent-employment-b",
      "blog-post-card-analiza",
      "recent-employment-c",
    ]);
    expect(
      wrapper.find('[data-testid="blog-post-card-analiza"]').classes(),
    ).toContain("event-feed__wide");
  });

  it("starts a post on a row of its own rather than beside a single card", async () => {
    // By date the post comes right after `a`, which would leave the other half
    // of `a`'s row empty on a desktop.
    pages.first = {
      employments: [
        employment("a", "2026-09-08"),
        employment("b", "2026-09-06"),
        employment("c", "2026-09-02"),
      ],
      nextCursor: null,
    };
    posts = [post("analiza", "2026-09-07")];

    const wrapper = await mountFeed();

    expect(cardIds(wrapper)).toEqual([
      "recent-employment-a",
      "recent-employment-b",
      "blog-post-card-analiza",
      "recent-employment-c",
    ]);
  });

  it("is still a feed of jobs when the blog cannot be read", async () => {
    postsFail = true;
    pages.first = { employments: [employment("a")], nextCursor: null };

    const wrapper = await mountFeed();

    expect(cardIds(wrapper)).toEqual(["recent-employment-a"]);
  });
});
