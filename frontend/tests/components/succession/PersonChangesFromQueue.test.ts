import { describe, it, expect, vi, beforeEach } from "vitest";
import { mountSuspended, registerEndpoint } from "@nuxt/test-utils/runtime";
import { flushPromises } from "@vue/test-utils";
import { defineComponent, h, ref, Suspense } from "vue";
import { clearNuxtData } from "#app";
import { getQuery } from "h3";
import PersonChanges from "../../../app/components/succession/PersonChanges.vue";

vi.mock("~/composables/analytics", () => ({ trackGoal: vi.fn() }));
vi.mock("vuefire", async (importOriginal) => ({
  ...(await importOriginal<typeof import("vuefire")>()),
  useCurrentUser: () =>
    ref({ uid: "u1", metadata: {}, getIdToken: async () => "token" }),
  useIsCurrentUserLoaded: () => ref(true),
}));

const asked: Record<string, unknown>[] = [];
registerEndpoint("/api/edges/successions", (event) => {
  asked.push(getQuery(event));
  return { posts: [], hidden: 2 };
});

const OPEN = '[data-testid="person-successions-open"]';
const COVERAGE = '[data-testid="person-successions-coverage"]';

/** A page that awaits something before it draws the person, as the review queue
 * and the person's page both do. */
const page = (name: string) =>
  defineComponent({
    name,
    async setup() {
      await Promise.resolve();
      return () =>
        h("article", { class: name }, [
          h(PersonChanges, { personId: "p1", personName: "Marzena Szufladka" }),
        ]);
    },
  });
const Queue = page("queue");
const Person = page("person");

beforeEach(() => {
  asked.length = 0;
  clearNuxtData();
});

describe("a person's page opened from the review queue", () => {
  it.each([
    ["left folded in the queue", false],
    ["opened in the queue", true],
  ])("starts folded and answers its own click: %s", async (_, openFirst) => {
    const shown = ref("queue");
    const app = await mountSuspended(
      defineComponent({
        setup: () => () =>
          h(Suspense, null, {
            default: () =>
              shown.value === "queue"
                ? h(Queue, { key: "queue" })
                : h(Person, { key: "person" }),
          }),
      }),
      { attachTo: document.body },
    );
    await vi.waitUntil(() => app.find(`.queue ${OPEN}`).exists());
    if (openFirst) {
      await app.get(`.queue ${OPEN}`).trigger("click");
      await vi.waitUntil(() => app.find(`.queue ${COVERAGE}`).exists());
    }
    asked.length = 0;

    shown.value = "person";
    await vi.waitUntil(() => app.find(".person").exists());
    await flushPromises();
    expect(app.find(`.person ${COVERAGE}`).exists()).toBe(false);

    await app.get(`.person ${OPEN}`).trigger("click");
    await vi.waitUntil(() => app.find(`.person ${COVERAGE}`).exists(), {
      timeout: 5_000,
    });
    expect(asked).toHaveLength(1);
    app.unmount();
  });
});
