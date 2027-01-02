import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  mockNuxtImport,
  mountSuspended,
  registerEndpoint,
} from "@nuxt/test-utils/runtime";
import { createError } from "h3";
import { flushPromises } from "@vue/test-utils";
import { ref, toValue } from "vue";
import EntityDetailView from "../../app/components/EntityDetailView.vue";
import NoteEditor from "../../app/components/note/Editor.vue";
import PersonChanges from "../../app/components/succession/PersonChanges.vue";
import PersonTeaser from "../../app/components/card/PersonTeaser.vue";
import PersonReadingAsk from "../../app/components/person/ReadingAsk.vue";
import EntityDetailsCard from "../../app/components/EntityDetailsCard.vue";
import AddRelationDialog from "../../app/components/form/AddRelationDialog.vue";
import {
  anonymousRequest,
  authFetch,
  authRequest,
  useAuthState,
} from "~/composables/auth";
import { useEdges } from "~/composables/edges";

/** Who is reading. Signed in unless a test says otherwise, so the notes on a
 * person are on the page at all - logged out, a reader does not get them.
 * Undefined is Firebase not having said yet. */
const reader = vi.hoisted(() => ({
  user: { uid: "test-user" } as { uid: string } | null | undefined,
  admin: false,
}));

const { navigateTo } = vi.hoisted(() => ({ navigateTo: vi.fn() }));
mockNuxtImport("navigateTo", () => navigateTo);

vi.mock("~/composables/auth", () => ({
  useAuthState: vi.fn(() => ({
    user: ref(reader.user),
    isAdmin: ref(reader.admin),
  })),
  authFetch: vi.fn(),
  authRequest: vi.fn(),
  // A person's declarations, which no page here has: the endpoint's 404.
  anonymousRequest: vi.fn(() =>
    Promise.reject(
      Object.assign(new Error("Page not found"), { statusCode: 404 }),
    ),
  ),
}));

/** What /api/nodes/[id]/teaser answers, or null for its 404. Each test of a
 * logged out reader mounts its own node id: the view's teaser is async data
 * keyed by the node, and a key shared with a view still mounted from an
 * earlier test would hand back that view's answer. */
let teaserAnswer: Record<string, unknown> | null = null;
for (const id of ["t1", "t2", "t3"]) {
  registerEndpoint(`/api/nodes/${id}/teaser`, () => {
    if (!teaserAnswer) throw createError({ statusCode: 404 });
    return teaserAnswer;
  });
}

/** The page's own relations, running from it: what a person's employments are
 * to the local graph. Empty unless a test says otherwise. */
const outgoing = vi.hoisted(() => ({ edges: [] as unknown[] }));

vi.mock("~/composables/edges", async (importOriginal) => ({
  ...(await importOriginal<typeof import("~/composables/edges")>()),
  useEdges: vi.fn(async () => ({
    sources: ref([]),
    targets: ref(outgoing.edges),
    referencedIn: ref([]),
    refresh: vi.fn(),
  })),
}));

// Even mounted shallow, the page starts the graph's lazy import - its canvas,
// v-network-graph and the simulation store. Nothing here looks at the graph,
// and that import can finish after the file's environment is torn down, which
// fails the run after every test has passed. An empty component answers it.
vi.mock("~/components/graph/Container.vue", () => ({
  default: { name: "GraphContainer", render: () => null },
}));

vi.mock("@plausible-analytics/tracker", () => ({
  init: vi.fn(),
  track: vi.fn(),
}));

async function mountFor(
  type: "person" | "region",
  status = "success",
  node = "n1",
  route?: string,
  fields: Record<string, unknown> = {},
) {
  vi.mocked(authFetch).mockReturnValue({
    data: ref(
      status === "success"
        ? { node: { id: node, type, name: "Jan Kowalski", ...fields } }
        : null,
    ),
    status: ref(status),
    refresh: vi.fn(),
  } as never);
  return mountSuspended(EntityDetailView, {
    props: { node, type },
    route,
    // Every child stubbed - the relations, the graph and the comments each
    // fetch on their own - but the card's content still drawn, since the
    // notes sit inside it.
    shallow: true,
    global: { renderStubDefaultSlot: true },
  });
}

describe("EntityDetailView", () => {
  // „Kiedy jest dużo miejsca, to powinny być dwie kolumny (na stronie osoby na
  // komputerze)” - asked of the person page and of nothing else. A region's
  // page is drawn by this same component, and its notes were not part of the
  // request.
  it("asks for the notes in two columns on a person's page only", async () => {
    const person = await mountFor("person");
    expect(person.findComponent(NoteEditor).props("columns")).toBe(true);

    const region = await mountFor("region");
    expect(region.findComponent(NoteEditor).exists()).toBe(true);
    expect(region.findComponent(NoteEditor).props("columns")).toBe(false);
  });

  it("counts the relations the history lists, not the copy it leaves out", async () => {
    // One post at PZO Gliwice, stored once without a role and once as
    // „Prokurent": the history lists it once, so „Zmiany na stanowisku" must
    // say "z 1 powiązania", not "z 2".
    const post = {
      type: "employed",
      source: "n1",
      target: "pzo",
      start_date: "2026-07-14",
      richNode: { id: "pzo", type: "place", name: "PZO Gliwice" },
    };
    outgoing.edges = [
      { ...post, id: "bez-funkcji", label: "Zatrudniony/a w" },
      { ...post, id: "prokurent", name: "Prokurent", label: "Prokurent" },
    ];
    try {
      const person = await mountFor("person");
      expect(person.findComponent(PersonChanges).props("relationCount")).toBe(
        1,
      );
    } finally {
      outgoing.edges = [];
    }
  });

  it("offers „Zmiany na stanowisku” only where a post has a date", async () => {
    // Who came before and after is read off a start or an end date, so without
    // one the button could only answer that nothing was found.
    const post = {
      id: "post",
      type: "employed",
      source: "n1",
      target: "zuk",
      name: "Zarząd",
      label: "Zarząd",
      richNode: { id: "zuk", type: "place", name: "Zakład Usług" },
    };
    const run = {
      ...post,
      id: "run",
      type: "election",
      start_date: "2024-04-07",
    };
    const offered = async (edges: unknown[]) => {
      outgoing.edges = edges;
      const person = await mountFor("person");
      return person.findComponent(PersonChanges).exists();
    };
    try {
      expect(await offered([post, run])).toBe(false);
      expect(await offered([{ ...post, end_date: "2020-01-10" }])).toBe(true);
    } finally {
      outgoing.edges = [];
    }
  });
});

describe("EntityDetailView, the ask to read a few scans", () => {
  afterEach(() => {
    reader.user = { uid: "test-user" };
  });

  it("draws it for a reader not known to be signed in", async () => {
    // Firebase has not said yet: the server's render, and the browser's until
    // the account is restored. The box is in the first paint either way.
    reader.user = undefined;
    const waiting = await mountFor("person");
    expect(waiting.findComponent(PersonReadingAsk).exists()).toBe(true);

    reader.user = null;
    const signedOut = await mountFor("person");
    expect(signedOut.findComponent(PersonReadingAsk).exists()).toBe(true);
  });

  it("leaves it out for a signed-in reader, and off any other page", async () => {
    const person = await mountFor("person");
    expect(person.findComponent(PersonReadingAsk).exists()).toBe(false);

    reader.user = null;
    const region = await mountFor("region");
    expect(region.findComponent(PersonReadingAsk).exists()).toBe(false);
  });
});

/** The wall's own words. Its „Dostęp zastrzeżony" heading is the card's
 * `title` prop, which the shallow mount does not draw. */
const WALL = "Ta strona nie została znaleziona lub oczekuje na zatwierdzenie";

describe("EntityDetailView, logged out on a page nobody has published", () => {
  // /api/nodes/[id] answers a logged out reader's request for an unpublished
  // page with a 404, and the view used to say only „Dostęp zastrzeżony" -
  // not even whose page it was.
  beforeEach(() => {
    reader.user = null;
    teaserAnswer = {
      id: "n1",
      name: "Jan Kowalski",
      post: {
        id: "job",
        name: "Prezes Zarządu",
        start_date: "2023-02-01",
        company: { id: "c1", name: "ENERGA", visibility: true },
      },
      employmentCount: 2,
    };
  });
  afterEach(() => {
    reader.user = { uid: "test-user" };
    teaserAnswer = null;
  });

  it("shows a person's teaser in place of the wall", async () => {
    const view = await mountFor("person", "error", "t1");

    const teaser = view.findComponent(PersonTeaser);
    expect(teaser.exists()).toBe(true);
    expect(teaser.props("teaser")).toEqual(teaserAnswer);
    expect(teaser.props("nodeId")).toBe("t1");
    expect(view.text()).not.toContain(WALL);
  });

  it("keeps the wall where there is no such person", async () => {
    // A removed page, or an id that was never anybody's.
    teaserAnswer = null;
    const view = await mountFor("person", "error", "t2");

    expect(view.findComponent(PersonTeaser).exists()).toBe(false);
    expect(view.text()).toContain(WALL);
  });

  it("keeps the wall on a page that is not a person's", async () => {
    const view = await mountFor("region", "error", "t3");

    expect(view.findComponent(PersonTeaser).exists()).toBe(false);
    expect(view.text()).toContain(WALL);
  });
});

/** What the page asks for besides itself: its declarations, and whose relations
 * it has asked for, nobody's while that is undefined. */
function askedFor() {
  return {
    declarations: vi
      .mocked(anonymousRequest)
      .mock.calls.some(([url]) => url.endsWith("/declarations")),
    relationsOf: toValue(vi.mocked(useEdges).mock.calls.at(-1)![0]),
  };
}

describe("EntityDetailView, what a page the reader may not open asks for", () => {
  beforeEach(() => {
    reader.user = null;
    vi.mocked(anonymousRequest).mockClear();
  });
  afterEach(() => {
    reader.user = { uid: "test-user" };
  });

  it("is nothing it does not show", async () => {
    await mountFor("person", "error", "z1");
    expect(askedFor()).toEqual({ declarations: false, relationsOf: undefined });
  });

  it("is everything on a page they may", async () => {
    await mountFor("person", "success", "z2");
    expect(askedFor()).toEqual({ declarations: true, relationsOf: "z2" });
  });

  it("is the relations once the reader turns out to be signed in", async () => {
    // The server's render is anonymous, and Firebase restores the account in
    // the browser after it: the draft and its relations are on their way then.
    const user = ref<{ uid: string } | null>(null);
    vi.mocked(useAuthState).mockReturnValueOnce({
      user,
      isAdmin: ref(false),
    } as never);
    await mountFor("person", "error", "z3");
    expect(askedFor().relationsOf).toBeUndefined();

    user.value = { uid: "test-user" };
    expect(askedFor().relationsOf).toBe("z3");
  });
});

/** The review queue on /eksploruj/nowe draws the person it is on through this
 * view, under its one-row table, and ticks its steps off on what the reader
 * does here. */
describe("EntityDetailView, inside the queue", () => {
  it("passes a saved note on, for the queue's „Notatka” step", async () => {
    const view = await mountFor("person", "success", "q1");

    view.findComponent(NoteEditor).vm.$emit("saved");

    expect(view.emitted("noted")).toHaveLength(1);
  });

  it("passes a vote from its header on, for the „Głos” step", async () => {
    // The row in the table above has a vote pill of its own; this is the one
    // on the page, which the step would not otherwise hear about.
    const view = await mountFor("person", "success", "q2");

    view.findComponent(EntityDetailsCard).vm.$emit("voted");

    expect(view.emitted("voted")).toHaveLength(1);
  });
});

/** `?revisionId=` names a proposed change to preview. On /eksploruj/nowe the
 * url outlives the person - the queue moves on without leaving the page - so
 * the id in it can be a change to somebody else. Each test names its own
 * revision: the preview is async data keyed by the id. */
describe("EntityDetailView, previewing a proposed change", () => {
  const PREVIEW = "Wyświetlasz podgląd zaproponowanej zmiany";

  afterEach(() => {
    vi.mocked(authRequest).mockReset();
  });

  it("lays a change proposed for this page over it", async () => {
    vi.mocked(authRequest).mockResolvedValue({
      node_id: "r1",
      data: { name: "Jan Nowak" },
    });

    const view = await mountFor(
      "person",
      "success",
      "r1",
      "/?revisionId=rev-1",
    );

    expect(view.text()).toContain(PREVIEW);
    expect(view.findComponent(EntityDetailsCard).props("entity")).toMatchObject(
      { name: "Jan Nowak" },
    );
  });

  it("does not lay one proposed for somebody else over it", async () => {
    vi.mocked(authRequest).mockResolvedValue({
      node_id: "somebody-else",
      data: { name: "Jan Nowak" },
    });

    const view = await mountFor(
      "person",
      "success",
      "r2",
      "/?revisionId=rev-2",
    );

    expect(view.text()).not.toContain(PREVIEW);
    expect(view.findComponent(EntityDetailsCard).props("entity")).toMatchObject(
      { name: "Jan Kowalski" },
    );
  });
});

describe("EntityDetailView, on a removed page", () => {
  const REMOVED = "Strona usunięta - widzą ją tylko administratorzy.";

  afterEach(() => {
    vi.mocked(authRequest).mockReset();
  });

  it("says that the page was removed", async () => {
    const removed = await mountFor("person", "success", "d1", undefined, {
      deleted: true,
    });
    expect(removed.text()).toContain(REMOVED);

    const live = await mountFor("person", "success", "d2");
    expect(live.text()).not.toContain(REMOVED);
  });

  it("does not say it of a page somebody proposes to remove", async () => {
    vi.mocked(authRequest).mockResolvedValue({
      node_id: "d3",
      data: { name: "Jan Kowalski", deleted: true },
    });

    const view = await mountFor(
      "person",
      "success",
      "d3",
      "/?revisionId=rev-d3",
    );

    expect(view.findComponent(EntityDetailsCard).props("entity")).toMatchObject(
      { deleted: true },
    );
    expect(view.text()).not.toContain(REMOVED);
  });
});

/** An admin's edit of the person is its own review, so the page lets it go
 * live on saving - see `apply` on /api/revisions/create. */
describe("EntityDetailView, an admin's edit of the person", () => {
  afterEach(() => {
    reader.admin = false;
    vi.mocked(authRequest).mockReset();
  });

  it("lets an admin's edit go live, and nobody else's", async () => {
    reader.admin = true;
    const admin = await mountFor("person", "success", "a1");
    expect(admin.findComponent(EntityDetailsCard).props("canApply")).toBe(true);

    reader.admin = false;
    const contributor = await mountFor("person", "success", "a2");
    expect(contributor.findComponent(EntityDetailsCard).props("canApply")).toBe(
      false,
    );
  });

  it("reads the page again once the edit went live, and leaves a preview", async () => {
    // Left on, the preview would lay the old proposal back over the change.
    reader.admin = true;
    vi.mocked(authRequest).mockResolvedValue({
      node_id: "a3",
      data: { name: "Jan Nowak" },
    });
    const view = await mountFor(
      "person",
      "success",
      "a3",
      "/?revisionId=rev-3",
    );
    const { refresh } = vi.mocked(authFetch).mock.results.at(-1)!.value as {
      refresh: ReturnType<typeof vi.fn>;
    };

    view.findComponent(EntityDetailsCard).vm.$emit("applied");
    await flushPromises();

    expect(refresh).toHaveBeenCalledTimes(1);
    expect(view.vm.$route.query.revisionId).toBeUndefined();
  });
});

describe("EntityDetailView, adding a relation", () => {
  it("tells the dialog whether the page is live", async () => {
    // An admin can publish a relation as they add it only between live pages.
    for (const published of [true, false]) {
      const view = await mountFor(
        "person",
        "success",
        `dodaj-${published}`,
        undefined,
        { published },
      );
      expect(view.findComponent(AddRelationDialog).props("nodePublished")).toBe(
        published,
      );
    }
  });
});

describe("the address of a page merged into another", () => {
  const merged = { id: "ocalala", published: false };

  beforeEach(() => navigateTo.mockClear());

  it("becomes the other page's own, with what the link carried", async () => {
    await mountFor(
      "person",
      "success",
      "scalona",
      "/osoba/jan-kowalski-scalona?revisionId=r1",
      merged,
    );

    expect(navigateTo).toHaveBeenCalledExactlyOnceWith(
      "/osoba/jan-kowalski-ocalala?revisionId=r1",
      { replace: true },
    );
  });

  it("stays the page's own", async () => {
    await mountFor("person", "success", "m1", "/osoba/jan-kowalski-m1");

    expect(navigateTo).not.toHaveBeenCalled();
  });

  it("is not touched where the page is drawn under the review queue", async () => {
    await mountFor("person", "success", "m2", "/?id=m2", merged);

    expect(navigateTo).not.toHaveBeenCalled();
  });
});
