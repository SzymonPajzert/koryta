import { describe, it, expect, vi, beforeEach } from "vitest";
import { nextTick, ref } from "vue";
import { mountSuspended, registerEndpoint } from "@nuxt/test-utils/runtime";
import { clearNuxtData } from "#app";
import PersonReadingAsk from "../../../app/components/person/ReadingAsk.vue";
import { trackGoal } from "~/composables/analytics";

vi.mock("~/composables/analytics", () => ({ trackGoal: vi.fn() }));

/** Who is reading: undefined until Firebase has said. */
const reader = ref<{ uid: string } | null | undefined>(null);
vi.mock("vuefire", async (importOriginal) => ({
  ...(await importOriginal<typeof import("vuefire")>()),
  useCurrentUser: () => reader,
}));

// The ask counts itself shown from an IntersectionObserver, which happy-dom
// does not have: this one hands its callback to the test, which says when the
// ask came into view.
let reportInView: ((entries: { isIntersecting: boolean }[]) => void) | null =
  null;
global.IntersectionObserver = class {
  constructor(callback: (entries: { isIntersecting: boolean }[]) => void) {
    reportInView = callback;
  }
  observe() {}
  unobserve() {}
  disconnect() {}
} as never;
global.ResizeObserver = class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

/** What /api/stats/automatic says the automation published in 30 days. */
let automatic = 741;
registerEndpoint("/api/stats/automatic", () => ({ automatic }));

/** The words as a reader reads them: no-break spaces are spaces. */
const words = (text: string) =>
  text.replaceAll(String.fromCharCode(0xa0), " ").replace(/\s+/g, " ").trim();

/** Mounted as the page mounts it: its setup waits for the figure. */
const mount = () => mountSuspended(PersonReadingAsk);

describe("PersonReadingAsk", () => {
  beforeEach(() => {
    vi.mocked(trackGoal).mockClear();
    clearNuxtData("person-reading-ask-figure");
    automatic = 741;
    reader.value = null;
    reportInView = null;
  });

  it("leads with the people the readings published, and asks for a few scans", async () => {
    const ask = await mount();

    expect(
      words(ask.get('[data-testid="person-reading-ask-figure"]').text()),
    ).toBe("741 opublikowanych osób");
    expect(ask.get("h3").text()).toBe(
      "Strony jak ta powstały dzięki czytelnikom",
    );
    expect(words(ask.text())).toContain(
      "Przepisz daty urodzenia z kilku skanów oświadczeń. Jeśli będą pasować do danych z KRS-u, automatycznie opublikujemy te osoby.",
    );
    const go = ask.get('[data-testid="person-reading-ask-go"]');
    expect(go.text()).toBe("Odczytaj skany");
    // Off the props, not `href`: with no router mounted a `v-btn` with a `to`
    // renders an `<a>` with no href at all (as CallToAction.test.ts found).
    expect(ask.findComponent({ name: "VBtn" }).props("to")).toBe(
      "/oswiadczenia",
    );
  });

  it("is drawn whole the first time, with its figure", async () => {
    // Nothing flushed after the mount: the figure is part of the render the
    // server sends, not something that arrives and pushes the box apart.
    const ask = await mount();

    expect(ask.find('[data-testid="person-reading-ask"]').exists()).toBe(true);
    expect(ask.find('[data-testid="person-reading-ask-figure"]').exists()).toBe(
      true,
    );
  });

  it("writes a large figure the Polish way", async () => {
    automatic = 12345;
    const ask = await mount();

    expect(
      words(ask.get('[data-testid="person-reading-ask-figure"]').text()),
    ).toBe("12 345 opublikowanych osób");
  });

  it("puts the label in the count's own form", async () => {
    const label = async (count: number) => {
      automatic = count;
      clearNuxtData("person-reading-ask-figure");
      const ask = await mount();
      return words(ask.get('[data-testid="person-reading-ask-figure"]').text());
    };

    expect(await label(1)).toBe("1 opublikowana osoba");
    expect(await label(3)).toBe("3 opublikowane osoby");
    expect(await label(12)).toBe("12 opublikowanych osób");
    expect(await label(22)).toBe("22 opublikowane osoby");
  });

  it("leads with its words when there is no figure", async () => {
    automatic = 0;
    const ask = await mount();

    expect(ask.find('[data-testid="person-reading-ask-figure"]').exists()).toBe(
      false,
    );
    expect(ask.get('[data-testid="person-reading-ask-go"]').exists()).toBe(
      true,
    );
  });

  it("is kept out of search snippets", async () => {
    const ask = await mount();

    expect(
      ask.get('[data-testid="person-reading-ask"]').attributes(),
    ).toHaveProperty("data-nosnippet");
  });

  it("counts itself shown once it is in view, not on mount", async () => {
    await mount();
    expect(trackGoal).not.toHaveBeenCalled();

    reportInView?.([{ isIntersecting: false }]);
    expect(trackGoal).not.toHaveBeenCalled();

    reportInView?.([{ isIntersecting: true }]);
    expect(trackGoal).toHaveBeenCalledWith("cta:shown", { surface: "osoba" });
  });

  it("is not counted as shown until nobody is known to be signed in", async () => {
    reader.value = undefined;
    await mount();
    expect(reportInView).toBeNull();

    reader.value = null;
    await nextTick();
    reportInView?.([{ isIntersecting: true }]);
    expect(trackGoal).toHaveBeenCalledWith("cta:shown", { surface: "osoba" });
  });

  it("is never counted as shown to a signed-in reader", async () => {
    reader.value = undefined;
    await mount();

    reader.value = { uid: "reader" };
    await nextTick();
    expect(reportInView).toBeNull();
  });

  it("counts the click as the reading task, from a person's page", async () => {
    const ask = await mount();

    await ask.get('[data-testid="person-reading-ask-go"]').trigger("click");

    expect(trackGoal).toHaveBeenCalledWith("cta:task", {
      task: "oswiadczenia",
      from: "osoba",
    });
  });
});
