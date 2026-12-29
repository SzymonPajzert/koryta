import { describe, it, expect, vi } from "vitest";
import { ref } from "vue";
import { useEdgeEditing } from "../../app/composables/edgeEditing";

const { auth } = vi.hoisted(() => ({
  auth: {} as Record<string, { value: unknown }>,
}));
vi.mock("@/composables/auth", () => ({ useAuthState: () => auth }));

const canApply = (isAdmin: boolean, isTrialAdmin: boolean) => {
  auth.user = ref({ uid: "me" });
  auth.isAdmin = ref(isAdmin);
  auth.isTrialAdmin = ref(isTrialAdmin);
  return useEdgeEditing({ subjectName: () => "Anna", refresh: () => {} })
    .canApply.value;
};

describe("useEdgeEditing", () => {
  it("promises an edit goes live at once only to an administrator past their trial", () => {
    expect(canApply(true, false)).toBe(true);
    expect(canApply(true, true)).toBe(false);
    expect(canApply(false, false)).toBe(false);
  });
});
