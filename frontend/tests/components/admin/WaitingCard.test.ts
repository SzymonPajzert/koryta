import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { ref } from "vue";
import { clearNuxtState } from "#imports";
import { mountSuspended } from "@nuxt/test-utils/runtime";
import { flushPromises } from "@vue/test-utils";
import WaitingCard from "../../../app/components/admin/WaitingCard.vue";
import type { AdminWaiting } from "~~/server/api/admin/waiting.get";
import type { WaitingPerson } from "~~/server/utils/waitingWork";

const { mockAuthRequest, claims } = vi.hoisted(() => ({
  mockAuthRequest: vi.fn(),
  claims: { owner: true },
}));

vi.mock("~/composables/auth", () => ({
  authRequest: mockAuthRequest,
  useAuthState: () => ({
    user: ref({ uid: "me" }),
    isOwner: ref(claims.owner),
  }),
}));

const NOW = new Date("2026-12-09T12:00:00.000Z");
const daysAgo = (days: number) =>
  new Date(NOW.getTime() - days * 86_400_000).toISOString();

const person = (
  uid: string | null,
  days: number,
  fields: Partial<WaitingPerson> = {},
): WaitingPerson => ({
  uid,
  proposals: 0,
  reports: 0,
  since: daysAgo(days),
  trusted: false,
  ...fields,
});

const answer = (...people: WaitingPerson[]): AdminWaiting => ({
  people,
  proposals: people.reduce((sum, { proposals }) => sum + proposals, 0),
  reports: people.reduce((sum, { reports }) => sum + reports, 0),
  decisions: null,
});

const mount = async () => {
  const wrapper = await mountSuspended(WaitingCard, {
    global: {
      stubs: { UserChip: true, InfoBubble: { template: "<i><slot /></i>" } },
    },
  });
  await flushPromises();
  return wrapper;
};

type Wrapper = Awaited<ReturnType<typeof mount>>;

const rows = (wrapper: Wrapper) =>
  wrapper
    .findAll("[data-waiting-person]")
    .map((row) => row.attributes("data-waiting-person"));
const row = (wrapper: Wrapper, uid: string) =>
  wrapper.get(`[data-waiting-person="${uid}"]`);

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  claims.owner = true;
  clearNuxtState([
    "admin-waiting",
    "admin-waiting-asked",
    "admin-waiting-failed",
  ]);
});

afterEach(() => {
  vi.useRealTimers();
});

describe("AdminWaitingCard", () => {
  it("lists who waits, how much and how long, each count leading to that pile", async () => {
    mockAuthRequest.mockResolvedValue(
      answer(
        person("uid-a", 140, { proposals: 23, reports: 2 }),
        person(null, 105, { reports: 27 }),
        person("uid-b", 1, { proposals: 1, trusted: true }),
        person("uid-c", 0, { reports: 5 }),
      ),
    );
    const wrapper = await mount();

    expect(mockAuthRequest).toHaveBeenCalledWith("/api/admin/waiting", {
      method: "GET",
      query: { people: true },
    });
    expect(wrapper.findAll("thead th").map((head) => head.text())).toEqual([
      "Kto",
      "Czeka",
      "Propozycje",
      "Zgłoszenia",
    ]);
    expect(rows(wrapper)).toEqual(["uid-a", "anonim", "uid-b", "uid-c"]);
    expect(wrapper.get("[data-section-count]").text()).toBe("4");
    expect(wrapper.get(".waiting__sum").text()).toBe(
      "24 propozycje i 34 zgłoszenia",
    );

    const first = row(wrapper, "uid-a");
    const proposals = first.get("[data-waiting-proposals]");
    expect(proposals.text()).toMatch(/^23\s+propozycje$/);
    expect(proposals.attributes("href")).toBe(
      "/admin/rewizje?author=uid-a#kolejka",
    );
    // On a computer the head has the word, so the link says it for itself.
    expect(proposals.attributes("aria-label")).toBe("23 propozycje");
    const reports = first.get("[data-waiting-reports]");
    expect(reports.text()).toMatch(/^2\s+zgłoszenia$/);
    expect(reports.attributes("href")).toBe("/admin/opinie?author=uid-a");

    const unsigned = row(wrapper, "anonim");
    expect(unsigned.text()).toContain("Anonimowo");
    expect(unsigned.find("[data-waiting-proposals]").exists()).toBe(false);
    expect(unsigned.get("[data-waiting-reports]").attributes("href")).toBe(
      "/admin/opinie?author=anonim",
    );

    expect(
      ["uid-a", "anonim", "uid-b", "uid-c"].map((uid) =>
        row(wrapper, uid).get(".waiting__age").text(),
      ),
    ).toEqual(["140 dni", "105 dni", "1 dzień", "dziś"]);
    // Each bar beside the longest wait's.
    expect(
      ["uid-a", "anonim", "uid-c"].map((uid) =>
        row(wrapper, uid).get(".waiting__bar").attributes("style"),
      ),
    ).toEqual(["width: 100%;", "width: 75%;", "width: 0%;"]);
    expect(row(wrapper, "uid-b").text()).toContain("Zaufany");
    expect(first.text()).not.toContain("Zaufany");
  });

  it("shows the eight longest waits until asked for everybody", async () => {
    mockAuthRequest.mockResolvedValue(
      answer(
        ...Array.from({ length: 11 }, (_, i) =>
          person(`uid-${i}`, 50 - i, { proposals: 1 }),
        ),
      ),
    );
    const wrapper = await mount();

    expect(rows(wrapper)).toHaveLength(8);
    const all = wrapper.get("[data-waiting-all]");
    expect(all.text()).toBe("Pokaż wszystkich (11)");

    await all.trigger("click");
    expect(rows(wrapper)).toHaveLength(11);
    expect(wrapper.find("[data-waiting-all]").exists()).toBe(false);
  });

  it("holds the table's place, head and all, until the people are in", async () => {
    let arrive = (_: AdminWaiting) => {};
    mockAuthRequest.mockReturnValue(
      new Promise<AdminWaiting>((resolve) => (arrive = resolve)),
    );
    const wrapper = await mount();

    expect(wrapper.findAll("thead th")).toHaveLength(4);
    expect(wrapper.findAll(".waiting__blank")).toHaveLength(8);
    expect(rows(wrapper)).toEqual([]);
    expect(wrapper.find("[data-section-count]").exists()).toBe(false);

    arrive(answer(person("uid-a", 3, { proposals: 1 })));
    await flushPromises();
    expect(wrapper.find(".waiting__blank").exists()).toBe(false);
    expect(rows(wrapper)).toEqual(["uid-a"]);
    // One person is no list to unfold.
    expect(wrapper.find("[data-waiting-all]").exists()).toBe(false);
  });

  it("says when nobody waits", async () => {
    mockAuthRequest.mockResolvedValue(answer());
    const wrapper = await mount();

    expect(wrapper.text()).toContain("Nikt nie czeka na odpowiedź.");
    expect(wrapper.get("[data-section-count]").text()).toBe("0");
  });

  it("says when it could not be read, rather than that nobody waits", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    mockAuthRequest.mockRejectedValue(new Error("offline"));
    const wrapper = await mount();

    expect(wrapper.text()).toContain("Nie udało się wczytać, kto czeka.");
    expect(wrapper.find("[data-section-count]").exists()).toBe(false);
  });

  it("tells every admin but the owner that the owner is not on the list", async () => {
    mockAuthRequest.mockResolvedValue(answer());
    expect((await mount()).text()).not.toContain("bez właściciela serwisu");

    claims.owner = false;
    expect((await mount()).text()).toContain(
      "od innych osób (bez właściciela serwisu)",
    );
  });
});
