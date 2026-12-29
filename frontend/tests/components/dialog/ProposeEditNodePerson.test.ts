import { describe, it, expect, vi, beforeEach } from "vitest";
import { flushPromises } from "@vue/test-utils";
import { mountSuspended } from "@nuxt/test-utils/runtime";
import { ref } from "vue";
import ProposeEditNode from "../../../app/components/dialog/ProposeEditNode.vue";

/** A person's party fields: their own parties, the parties they are tied to
 * through somebody else, and the main party, offered only where there is a
 * choice (decision on 2026-11-28). */

const { mockAuthRequest } = vi.hoisted(() => ({ mockAuthRequest: vi.fn() }));

vi.mock("~/composables/auth", async (importOriginal) => ({
  ...(await importOriginal<typeof import("~/composables/auth")>()),
  authRequest: mockAuthRequest,
}));

const currentUser = ref<{ uid: string } | null>({ uid: "reader" });
vi.mock("vuefire", async (importOriginal) => ({
  ...(await importOriginal<typeof import("vuefire")>()),
  useCurrentUser: () => currentUser,
}));

// Vuetify's overlay observes resizes, which the test DOM cannot.
global.ResizeObserver = class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as never;

/** Józef Pilch as the night leaves him: PiS lists until 2014, Trzecia Droga
 * in 2024, and PSL his main party. */
const pilch = (fields: Record<string, unknown> = {}) => ({
  id: "pilch",
  type: "person",
  name: "Józef Adam Pilch",
  parties: ["PSL", "PiS"],
  mainParty: "PSL",
  ...fields,
});

async function mount(
  entity: Record<string, unknown>,
  props: Record<string, unknown> = {},
) {
  return mountSuspended(ProposeEditNode, {
    props: { entity, skipRedirect: true, ...props },
    route: "/osoba/jozef-adam-pilch-pilch",
    global: { stubs: { DialogLogin: true } },
  });
}

async function open(wrapper: Awaited<ReturnType<typeof mount>>) {
  await wrapper.find("button").trigger("click");
  await flushPromises();
  await new Promise((resolve) => setTimeout(resolve, 0));
}

/** The dialog is teleported to the body, so it is read from the document. */
const overlay = () =>
  document.querySelector<HTMLElement>(".v-overlay-container .v-dialog");

/** The select labelled `label`, the way a reader finds it. */
function select(label: string) {
  const input = [...(overlay()?.querySelectorAll(".v-select") ?? [])].find(
    (el) => el.querySelector("label")?.textContent.trim() === label,
  );
  if (!input) throw new Error(`no select labelled ${label}`);
  return input as HTMLElement;
}

async function submit() {
  const button = [
    ...(overlay()?.querySelectorAll<HTMLButtonElement>("button") ?? []),
  ].find((b) => b.textContent.trim() === "Zaproponuj");
  if (!button) throw new Error("no „Zaproponuj” button");
  button.click();
  await flushPromises();
}

/** What reached /api/revisions/create. */
const sent = () =>
  mockAuthRequest.mock.calls.find(
    ([url]) => url === "/api/revisions/create",
  )?.[1]?.body as Record<string, unknown> | undefined;

beforeEach(() => {
  vi.clearAllMocks();
  document.body.innerHTML = "";
  currentUser.value = { uid: "reader" };
  mockAuthRequest.mockResolvedValue({
    id: "rev-1",
    node_id: "pilch",
    duplicate: false,
  });
});

/** Whether a select labelled `label` is on the form. */
const shows = (label: string) =>
  [...(overlay()?.querySelectorAll(".v-select") ?? [])].some(
    (el) => el.querySelector("label")?.textContent.trim() === label,
  );

describe("DialogProposeEditNode on a person", () => {
  it("offers the main party where there is a choice, set to the stored one", async () => {
    const wrapper = await mount(pilch());
    await open(wrapper);

    expect(shows("Partia główna")).toBe(true);
    expect(select("Partia główna").textContent).toContain("PSL");
    expect(shows("Partie: poparcie, relacja")).toBe(true);
  });

  it("offers no main party for somebody with one party", async () => {
    const wrapper = await mount(
      pilch({ parties: ["PO"], mainParty: undefined }),
    );
    await open(wrapper);

    expect(shows("Partia główna")).toBe(false);
  });

  it("restates the main party and says nothing of connections nobody made", async () => {
    const wrapper = await mount(pilch());
    await open(wrapper);

    await submit();

    expect(sent()).toMatchObject({
      node_id: "pilch",
      parties: ["PSL", "PiS"],
      mainParty: "PSL",
    });
    expect(sent()).not.toHaveProperty("connectedParties");
  });

  it("lists a party PKW only backs with the ties, as the page draws it", async () => {
    const wrapper = await mount(
      pilch({ parties: ["PO", "PSL"], mainParty: undefined }),
      { onlyBacked: ["PSL"] },
    );
    await open(wrapper);

    expect(select("Partie: bezpośrednie powiązanie").textContent).not.toContain(
      "PSL",
    );
    expect(select("Partie: poparcie, relacja").textContent).toContain("PSL");
    await submit();

    // Nobody moved it, so it stays where it was.
    expect(sent()).toMatchObject({ parties: ["PO", "PSL"] });
    expect(sent()).not.toHaveProperty("connectedParties");
    expect(sent()).not.toHaveProperty("confirmedParties");
  });

  it("states neither field for a person who had none", async () => {
    const wrapper = await mount(
      pilch({ parties: ["PO"], mainParty: undefined }),
    );
    await open(wrapper);

    await submit();

    expect(sent()).not.toHaveProperty("mainParty");
    expect(sent()).not.toHaveProperty("connectedParties");
  });
});
