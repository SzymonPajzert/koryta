import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { mountSuspended, registerEndpoint } from "@nuxt/test-utils/runtime";
import { enableAutoUnmount, flushPromises } from "@vue/test-utils";
import { ref } from "vue";
import { clearNuxtData, refreshNuxtData } from "#app";
import { createError, getQuery } from "h3";
import PersonChanges from "../../../app/components/succession/PersonChanges.vue";
import { trackGoal } from "~/composables/analytics";
import type {
  PersonSuccession,
  PersonSuccessions,
  SuccessionSide,
} from "../../../server/api/edges/successions.get";

vi.mock("~/composables/analytics", () => ({ trackGoal: vi.fn() }));

/** Who is reading. */
type Reader = {
  uid: string;
  metadata: object;
  getIdToken: () => Promise<string>;
};
const reader = ref<Reader | null>(null);
vi.mock("vuefire", async (importOriginal) => ({
  ...(await importOriginal<typeof import("vuefire")>()),
  useCurrentUser: () => reader,
  useIsCurrentUserLoaded: () => ref(true),
}));

// Two mounted sections of one person would share the request.
enableAutoUnmount(afterEach);

/** What the endpoint will answer with, set by each test before it mounts. */
let response: PersonSuccessions | "error" = { posts: [], hidden: 0 };

/** Every query it was asked with, in order. */
const asked: Record<string, unknown>[] = [];

registerEndpoint("/api/edges/successions", (event) => {
  asked.push(getQuery(event));
  if (response === "error") throw createError({ statusCode: 500 });
  return response;
});

function side(
  name: string,
  extra: Partial<SuccessionSide & { gapDays: number }> = {},
): SuccessionSide & { gapDays: number } {
  return {
    edgeId: `e-${name}`,
    personId: `p-${name}`,
    personName: name,
    parties: [],
    start: null,
    end: null,
    published: true,
    gapDays: 0,
    ...extra,
  };
}

function post(extra: Partial<PersonSuccession> = {}): PersonSuccession {
  return {
    companyId: "tauron",
    companyName: "Tauron Dystrybucja",
    role: "Zarząd",
    start: "2024-05-16",
    end: "2024-07-02",
    predecessor: null,
    successor: null,
    ...extra,
  };
}

const OPEN = '[data-testid="person-successions-open"]';
const COVERAGE = '[data-testid="person-successions-coverage"]';
const ERROR = '[data-testid="person-successions-error"]';

/** The section as the page draws it: folded. In the document, so that it can
 * take the focus. */
function mountFolded(props: Record<string, unknown> = {}) {
  return mountSuspended(PersonChanges, {
    props: { personId: "marzena", personName: "Marzena Szufladka", ...props },
    attachTo: document.body,
  });
}

type Section = Awaited<ReturnType<typeof mountFolded>>;

/** The button is gone once there is an answer, or none is coming. */
async function answered(section: Section) {
  await vi.waitUntil(() => !section.find(OPEN).exists(), { timeout: 5000 });
  await flushPromises();
}

/** The section once a reader has opened it. */
async function mountChanges(props: Record<string, unknown> = {}) {
  const section = await mountFolded(props);
  await section.get(OPEN).trigger("click");
  await answered(section);
  return section;
}

beforeEach(() => {
  response = { posts: [], hidden: 0 };
  reader.value = null;
  asked.length = 0;
  vi.mocked(trackGoal).mockClear();
  // One Nuxt app serves the whole file, and the next mount would otherwise
  // read the previous test's answer.
  clearNuxtData();
});

describe("SuccessionPersonChanges", () => {
  it("names who held the seat before this person", async () => {
    response = {
      posts: [
        post({
          companyName: "Pomorskie Hurtowe Centrum Rolno-Spożywcze",
          role: "Rada Nadzorcza",
          predecessor: side("Hubert Pędzelkowski", {
            parties: ["PiS"],
            start: "2021-03-01",
            end: "2024-05-16",
          }),
        }),
      ],
      hidden: 0,
    };

    const wrapper = await mountChanges();
    const card = wrapper.get('[data-testid="succession-predecessor"]');

    expect(card.text()).toContain("Wcześniej na tym stanowisku");
    expect(card.text()).toContain("Hubert Pędzelkowski");
    expect(card.text()).toContain("PiS");
    // The person whose page this is, on the other side of the arrow.
    expect(card.text()).toContain("Ta osoba");
    expect(card.text()).toContain("Marzena Szufladka");
    expect(card.text()).toContain("Pomorskie Hurtowe Centrum Rolno-Spożywcze");
    expect(card.text()).toContain("Rada Nadzorcza");
    // `gapLabel` from shared/succession.ts, so the page and the score agree.
    expect(card.text()).toContain("tego samego dnia");
    const links = card.findAll("a").map((a) => a.attributes("href"));
    expect(links[0]).toContain("/instytucja/");
    expect(links[1]).toContain("/osoba/hubert-pedzelkowski-");
    // This person's own name is not a link back to the page they are on.
    expect(links).toHaveLength(2);
  });

  it("names who took the seat over from them", async () => {
    response = {
      posts: [
        post({
          successor: side("Mirosław Antoni Afiszewski", {
            start: "2024-07-02",
            gapDays: 38,
          }),
        }),
      ],
      hidden: 0,
    };

    const wrapper = await mountChanges();
    const card = wrapper.get('[data-testid="succession-successor"]');

    expect(card.text()).toContain("Następnie na tym stanowisku");
    expect(card.text()).toContain("Mirosław Antoni Afiszewski");
    expect(card.text()).toContain("po 38 dniach przerwy");
    expect(
      wrapper.find('[data-testid="succession-predecessor"]').exists(),
    ).toBe(false);
  });

  it("says how much of the history the section covers", async () => {
    response = {
      posts: [
        post({
          predecessor: side("Hubert Pędzelkowski", { end: "2024-05-16" }),
        }),
        post({
          companyId: "mpec",
          companyName: "MPEC",
          start: "2006-12-15",
          end: "2008-12-05",
          predecessor: side("Mirosław Afiszewski", { end: "2006-12-15" }),
        }),
      ],
      hidden: 0,
    };

    const wrapper = await mountChanges({ relationCount: 8 });

    const coverage = wrapper
      .get('[data-testid="person-successions-coverage"]')
      .text();
    expect(coverage).toContain("2 z 8 powiązań");
    // The claim the section must not make by omission: a row without a card is
    // far more often a missing filing than a newly created seat.
    expect(coverage).toContain("Brak wpisu nie znaczy");
  });

  it("counts a seat once even when both of its neighbours are known", async () => {
    // The endpoint answers per handover, so one seat this person both took over
    // and handed on arrives as two posts - and "2 z 8" would be counting one
    // relation twice against the history above.
    response = {
      posts: [
        post({
          predecessor: side("Hubert Pędzelkowski", { end: "2024-05-16" }),
        }),
        post({
          successor: side("Mirosław Afiszewski", { start: "2024-07-02" }),
        }),
      ],
      hidden: 0,
    };

    const wrapper = await mountChanges({ relationCount: 8 });

    expect(
      wrapper.get('[data-testid="person-successions-coverage"]').text(),
    ).toContain("1 z 8 powiązań");
    // Both directions are still drawn.
    expect(wrapper.findAll("article")).toHaveLength(2);
  });

  it("answers even when it found nobody", async () => {
    // The reader asked, so the section stays and says how much was found.
    const wrapper = await mountChanges({ relationCount: 8 });

    expect(wrapper.text()).toContain("Zmiany na stanowisku");
    expect(wrapper.get(COVERAGE).text()).toContain("0 z 8 powiązań");
    expect(wrapper.find("article").exists()).toBe(false);
  });

  it("says how many handovers it found but will not name", async () => {
    // 896 of 6,592 people in the register have a page, so a section that showed
    // two of fifteen handovers and said nothing would read as a bug.
    response = { posts: [], hidden: 3 };

    const wrapper = await mountChanges({ relationCount: 8 });

    const note = wrapper.get('[data-testid="person-successions-hidden"]');
    expect(note.text()).toContain("3 zmian");
    expect(note.text()).toContain("brakuje strony jednej z osób");
    // The heading is still there: the reader is being told why the list is
    // short, not shown an empty section.
    expect(wrapper.text()).toContain("Zmiany na stanowisku");
  });

  it("says what is missing rather than printing a null date", async () => {
    response = {
      posts: [
        post({
          start: null,
          end: null,
          predecessor: side("Hubert Pędzelkowski", { end: null }),
        }),
      ],
      hidden: 0,
    };

    const wrapper = await mountChanges();

    expect(wrapper.text()).toContain("koniec kadencji nieznany");
    expect(wrapper.text()).toContain("brak dat kadencji");
    expect(wrapper.text()).not.toContain("null");
  });
});

describe("SuccessionPersonChanges, folded", () => {
  it("asks for nothing until it is opened, and then once", async () => {
    response = { posts: [], hidden: 2 };
    const section = await mountFolded();
    await flushPromises();

    expect(section.get(OPEN).text()).toBe("Pokaż zmiany");
    expect(section.find(COVERAGE).exists()).toBe(false);
    expect(asked).toEqual([]);

    // A second press, from the keyboard, while the answer is on its way.
    await section.get(OPEN).trigger("click");
    await section.get(OPEN).trigger("click");
    await answered(section);

    expect(asked).toEqual([{ personId: "marzena" }]);
    expect(section.get(COVERAGE).isVisible()).toBe(true);
    expect(vi.mocked(trackGoal).mock.calls).toEqual([
      ["osoba:successions-opened"],
    ]);
  });

  it("asks again for a reader who signs in, but only once it is open", async () => {
    const signedIn = {
      uid: "u1",
      metadata: {},
      getIdToken: async () => "token",
    };
    const section = await mountFolded();
    reader.value = signedIn;
    await flushPromises();
    reader.value = null;
    // What an admin's merge dialog does to everything on the page.
    await refreshNuxtData();
    await flushPromises();
    expect(asked).toEqual([]);

    await section.get(OPEN).trigger("click");
    await answered(section);
    reader.value = signedIn;
    await vi.waitUntil(() => asked.length === 2, { timeout: 5000 });
    expect(asked[1]).toEqual({ personId: "marzena", latest: "true" });
  });

  it("puts the focus where the button was", async () => {
    const section = await mountFolded();
    (section.get(OPEN).element as HTMLElement).focus();
    await section.get(OPEN).trigger("click");
    await answered(section);

    expect(document.activeElement).toBe(section.get(COVERAGE).element);
  });

  it("leaves the focus with a reader who has moved on", async () => {
    const elsewhere = document.createElement("input");
    document.body.append(elsewhere);
    const section = await mountFolded();
    (section.get(OPEN).element as HTMLElement).focus();
    await section.get(OPEN).trigger("click");
    elsewhere.focus();
    await answered(section);

    expect(document.activeElement).toBe(elsewhere);
    elsewhere.remove();
  });

  it("says so when no answer came, and puts the focus there", async () => {
    response = "error";
    const section = await mountFolded();
    (section.get(OPEN).element as HTMLElement).focus();
    await section.get(OPEN).trigger("click");
    await answered(section);

    expect(section.get(ERROR).text()).toContain("Nie udało się wczytać");
    expect(document.activeElement).toBe(section.get(ERROR).element);
  });
});
