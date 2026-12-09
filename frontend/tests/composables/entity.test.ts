import { describe, it, expect, vi, afterEach } from "vitest";
import { mountSuspended, registerEndpoint } from "@nuxt/test-utils/runtime";
import { enableAutoUnmount, flushPromises } from "@vue/test-utils";
import { defineComponent, h, ref, type Ref } from "vue";
import { getQuery } from "h3";
import { useEntities } from "../../app/composables/entity";

enableAutoUnmount(afterEach);

/** The collections asked for, in order. */
const asked: string[] = [];

registerEndpoint("/api/nodes", (event) => {
  asked.push(String(getQuery(event).type));
  return {
    nodes: {
      r1: { id: "r1", name: "Kraków", type: "region", visibility: true },
    },
  };
});

afterEach(() => {
  asked.length = 0;
});

describe("useEntities", () => {
  /** `useFetch` acts on `enabled` turning off only: left to itself, a
   * collection enabled after the page opened waits for its query to change. */
  it("asks for nothing while disabled, and for the collection once enabled", async () => {
    const enabled = ref(false);
    let entities: Ref<Record<string, { name: string }> | undefined> | undefined;
    await mountSuspended(
      defineComponent({
        setup() {
          ({ entities } = useEntities(
            "region",
            {},
            { server: false, enabled },
          ));
          return () => h("div");
        },
      }),
    );
    await flushPromises();
    expect(asked).toEqual([]);

    enabled.value = true;
    await vi.waitFor(() => expect(entities?.value?.r1?.name).toBe("Kraków"));
    expect(asked).toEqual(["region"]);
  });

  it("asks once for a collection enabled from the start", async () => {
    await mountSuspended(
      defineComponent({
        setup() {
          useEntities("region", {}, { server: false, enabled: () => true });
          return () => h("div");
        },
      }),
    );

    await vi.waitFor(() => expect(asked).toEqual(["region"]));
    await flushPromises();
    expect(asked).toEqual(["region"]);
  });
});
