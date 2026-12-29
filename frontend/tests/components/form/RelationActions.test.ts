import { describe, it, expect, vi, beforeEach } from "vitest";
import { ref } from "vue";
import { mountSuspended } from "@nuxt/test-utils/runtime";
import RelationActions from "../../../app/components/form/RelationActions.vue";

/** The foot of the two dialogs that add a relation, with an admin's switch to
 * put it on the site at once (decision on 2026-12-09). */

const auth = vi.hoisted(() => ({
  isAdmin: true as boolean | undefined,
  isTrialAdmin: false,
}));

vi.mock("~/composables/auth", () => ({
  useAuthState: () => ({
    isAdmin: ref(auth.isAdmin),
    isTrialAdmin: ref(auth.isTrialAdmin),
  }),
}));

const mountActions = (props: Record<string, unknown> = {}) =>
  mountSuspended(RelationActions, {
    props: { modelValue: false, publishable: true, ...props },
    slots: { default: "Dodaj powiązanie" },
  });

const REASON = "Jedna ze stron to szkic.";

describe("FormRelationActions", () => {
  beforeEach(() => {
    auth.isAdmin = true;
    auth.isTrialAdmin = false;
  });

  it("offers the switch to an admin, and only the buttons to anybody else", async () => {
    const admin = await mountActions();
    expect(admin.text()).toContain("Opublikuj od razu");
    expect(admin.text()).toContain("Dodaj powiązanie");

    // Not known yet, while the token is being read, and known not to be one.
    for (const isAdmin of [undefined, false]) {
      auth.isAdmin = isAdmin;
      const reader = await mountActions();
      expect(reader.find('[data-testid="relation-publish"]').exists()).toBe(
        false,
      );
      expect(reader.text()).toBe("Dodaj powiązanie");
    }
  });

  it("does not offer it on trial", async () => {
    auth.isTrialAdmin = true;
    const wrapper = await mountActions();

    expect(wrapper.text()).toBe("Dodaj powiązanie");
  });

  it("says what the admin turned it to", async () => {
    const wrapper = await mountActions();
    await wrapper.get("input").setValue(true);

    expect(wrapper.emitted("update:modelValue")).toEqual([[true]]);
  });

  it("cannot be turned on for a relation with a draft at one end, and says why", async () => {
    const wrapper = await mountActions({ publishable: false });

    expect(wrapper.get("input").attributes("disabled")).toBeDefined();
    expect(wrapper.text()).toContain(REASON);
  });

  it("turns itself off when a draft is picked after it was turned on", async () => {
    const wrapper = await mountActions({ modelValue: true });
    expect(wrapper.text()).not.toContain(REASON);

    await wrapper.setProps({ publishable: false });
    expect(wrapper.emitted("update:modelValue")).toEqual([[false]]);

    // And stays off once a live page is picked instead.
    await wrapper.setProps({ modelValue: false, publishable: true });
    expect(wrapper.emitted("update:modelValue")).toHaveLength(1);
    expect(wrapper.text()).not.toContain(REASON);
  });
});
