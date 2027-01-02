import { describe, it, expect, beforeEach } from "vitest";
import { mountSuspended, registerEndpoint } from "@nuxt/test-utils/runtime";
import { createError } from "h3";
import { defineComponent, h, Suspense } from "vue";
import { usePageNode } from "../../app/composables/pageNode";

/** The look-ups that reached the server, in order. */
const asked: string[] = [];
registerEndpoint("/api/nodes/otwarta", () => {
  asked.push("otwarta");
  return { node: { id: "otwarta", name: "Jan Testowy" } };
});
registerEndpoint("/api/nodes/zamknieta", () => {
  asked.push("zamknieta");
  throw createError({ statusCode: 404 });
});

type PageNode = Awaited<ReturnType<typeof usePageNode<{ name: string }>>>;

/** The route looks the page up, then draws the view, which reads it too. */
async function open(id: string) {
  const seen: { route?: PageNode; view?: PageNode } = {};
  const View = defineComponent({
    async setup() {
      seen.view = await usePageNode(id, { asked: true });
      return () => h("p");
    },
  });
  const Route = defineComponent({
    async setup() {
      seen.route = await usePageNode(id);
      return () => h(Suspense, null, { default: () => h(View) });
    },
  });
  await mountSuspended(Route);
  return seen as Required<typeof seen>;
}

describe("usePageNode", () => {
  beforeEach(() => {
    asked.length = 0;
  });

  it("looks a page up once for the route and the view it draws", async () => {
    const { view } = await open("otwarta");
    expect(asked).toEqual(["otwarta"]);
    expect(view.status.value).toBe("success");
    expect(view.data.value?.node.name).toBe("Jan Testowy");
  });

  it("gives the view the route's 404 as well, and asks again when told to", async () => {
    const { view, route } = await open("zamknieta");
    expect(asked).toEqual(["zamknieta"]);
    expect(view.status.value).toBe("error");

    // As the view does once it learns that somebody is signed in.
    await view.refresh();
    expect(asked).toEqual(["zamknieta", "zamknieta"]);
    expect(route.status.value).toBe("error");
  });
});
