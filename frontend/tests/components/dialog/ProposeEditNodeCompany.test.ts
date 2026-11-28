import { describe, it, expect, vi, beforeEach } from "vitest";
import { flushPromises } from "@vue/test-utils";
import { mountSuspended } from "@nuxt/test-utils/runtime";
import { ref } from "vue";
import ProposeEditNode from "../../../app/components/dialog/ProposeEditNode.vue";

/** A company's „Branże”: the sectors a person may correct, and not its owner,
 * „Skarb Państwa”, which follows Prokuratoria's list whatever the form says -
 * see `withRegisterFactsFrom` in shared/companyCategories.ts. */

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

/** PGE as the 2026-10-29 export has it, once the list has given it its
 * owner: „Energetyka” set by hand, so the categories are pinned. */
const pge = () => ({
  id: "pge",
  type: "place",
  name: "PGE Polska Grupa Energetyczna",
  krsNumber: "0000059307",
  categories: ["energetyka", "skarb-panstwa"],
  categoriesSource: "manual",
});

async function mount(entity: Record<string, unknown>, canApply = false) {
  return mountSuspended(ProposeEditNode, {
    props: { entity, skipRedirect: true, canApply },
    route: "/instytucja/pge-polska-grupa-energetyczna-pge",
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

/** The select or combobox labelled `label`, the way a reader finds it. */
function select(label: string) {
  const fields = overlay()?.querySelectorAll(".v-select, .v-combobox") ?? [];
  const input = [...fields].find(
    (el) => el.querySelector("label")?.textContent.trim() === label,
  );
  if (!input) throw new Error(`no select labelled ${label}`);
  return input as HTMLElement;
}

const chips = (label: string) =>
  [...select(label).querySelectorAll(".v-chip")].map((chip) =>
    chip.textContent.trim(),
  );

/** Types into the field labelled `label`, as a reader does, without Enter. */
async function type(label: string, text: string) {
  const input = select(label).querySelector("input");
  if (!input) throw new Error(`no input in ${label}`);
  input.value = text;
  input.dispatchEvent(new Event("input"));
  await flushPromises();
}

async function submit(label = "Zaproponuj") {
  const button = [
    ...(overlay()?.querySelectorAll<HTMLButtonElement>("button") ?? []),
  ].find((b) => b.textContent.trim() === label);
  if (!button) throw new Error(`no „${label}” button`);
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
    node_id: "pge",
    duplicate: false,
  });
});

describe("DialogProposeEditNode on a company", () => {
  it("shows a company's other names under „Inne nazwy”", async () => {
    const wrapper = await mount({ ...pge(), aliases: ["PGE", "PGE SA"] });
    await open(wrapper);

    expect(chips("Inne nazwy")).toEqual(["PGE", "PGE SA"]);
  });

  it("sends the other names, a name still being typed among them", async () => {
    const wrapper = await mount({ ...pge(), aliases: ["PGE"] });
    await open(wrapper);
    await type("Inne nazwy", "PGE SA");

    await submit();

    expect(sent()).toMatchObject({ aliases: ["PGE", "PGE SA"] });
  });

  it("sends them with an edit an admin applies, which sends only what changed", async () => {
    const wrapper = await mount({ ...pge(), aliases: ["PGE"] }, true);
    await open(wrapper);
    await type("Inne nazwy", "PGE SA");

    await submit("Zapisz zmianę");

    expect(sent()).toEqual({
      node_id: "pge",
      aliases: ["PGE", "PGE SA"],
      apply: true,
    });
  });

  it("makes a chip of each name a comma ends", async () => {
    const wrapper = await mount(pge());
    await open(wrapper);
    await type("Inne nazwy", "PGE, PGE SA,");

    expect(chips("Inne nazwy")).toEqual(["PGE", "PGE SA"]);
  });

  it("sends no other names for a company that has none", async () => {
    // Or every proposal would give one an empty list it never had.
    const wrapper = await mount(pge());
    await open(wrapper);

    await submit();

    expect(sent()).not.toHaveProperty("aliases");
  });

  it("sends an emptied list, which takes the names off", async () => {
    const wrapper = await mount({ ...pge(), aliases: ["PGE"] });
    await open(wrapper);
    const close =
      select("Inne nazwy").querySelector<HTMLElement>(".v-chip__close");
    close?.click();
    await flushPromises();

    await submit();

    expect(sent()).toMatchObject({ aliases: [] });
  });

  it("shows the sectors under „Branże”, without the owner", async () => {
    const wrapper = await mount(pge());
    await open(wrapper);

    expect(chips("Branże")).toEqual(["Energetyka"]);
  });

  it("sends the sectors alone, so a save cannot take the owner off", async () => {
    // `/api/revisions/create` lays the stored owner over what this sends,
    // which is what keeps „Skarb Państwa” on PGE through the edit.
    const wrapper = await mount(pge());
    await open(wrapper);

    await submit();

    expect(sent()).toMatchObject({
      node_id: "pge",
      categories: ["energetyka"],
    });
  });
});

describe("DialogProposeEditNode on a KRS number another page has", () => {
  const link = () => overlay()?.querySelector<HTMLAnchorElement>(".v-alert a");

  it("links to that page under the refusal, until the next try", async () => {
    mockAuthRequest.mockRejectedValueOnce({
      data: {
        message: "Ten numer KRS ma już strona „Therma”.",
        data: { url: "/instytucja/therma-uploaded" },
      },
    });
    const wrapper = await mount(pge());
    await open(wrapper);
    await submit();

    expect(overlay()?.querySelector(".v-alert")?.textContent).toContain(
      "Ten numer KRS ma już strona „Therma”.",
    );
    expect(link()?.textContent.trim()).toBe("Otwórz tę stronę");
    expect(link()?.getAttribute("href")).toBe("/instytucja/therma-uploaded");

    mockAuthRequest.mockRejectedValueOnce({
      data: {
        message: "Ta propozycja niczego nie zmienia - wpis już to zawiera.",
      },
    });
    await submit();
    expect(link()).toBeNull();
  });

  it("says under the field that a number is not one", async () => {
    const wrapper = await mount(pge());
    await open(wrapper);
    const field = [...(overlay()?.querySelectorAll(".v-input") ?? [])].find(
      (el) => el.querySelector("label")?.textContent.trim() === "Numer KRS",
    );
    const control = field!.querySelector("input")!;
    control.value = "brak";
    control.dispatchEvent(new Event("input"));
    await flushPromises();

    expect(field?.textContent).toContain("Numer KRS jest niepoprawny");
  });
});

describe("DialogProposeEditNode on whether a company's seats are paid", () => {
  /** A union of powiaty the pipelines answered from its statute. */
  const zpp = () => ({
    id: "zpp",
    type: "place",
    name: "Związek Powiatów Polskich",
    krsNumber: "0000094303",
    isPublic: true,
    paidSeats: false,
    paidSeatsReason: "Statut, § 12 ust. 2: funkcje pełnione honorowo",
  });

  const reasonField = () =>
    overlay()?.querySelector<HTMLTextAreaElement>(
      '[data-testid="paid-seats-reason"] textarea',
    );

  it("brings the stored answer and its reason", async () => {
    const wrapper = await mount(zpp());
    await open(wrapper);

    expect(select("Wynagrodzenie za funkcje").textContent).toContain(
      "Bez wynagrodzenia",
    );
    expect(reasonField()?.value).toBe(
      "Statut, § 12 ust. 2: funkcje pełnione honorowo",
    );
  });

  it("sends the answer back unchanged on an edit of something else", async () => {
    // The server pins it as a person's answer only when it changed.
    const wrapper = await mount(zpp());
    await open(wrapper);

    await submit();

    expect(sent()).toMatchObject({
      node_id: "zpp",
      paidSeats: false,
      paidSeatsReason: "Statut, § 12 ust. 2: funkcje pełnione honorowo",
    });
  });

  it("leaves an unanswered company unanswered", async () => {
    const wrapper = await mount(pge());
    await open(wrapper);

    expect(reasonField()).toBeNull();
    await submit();

    expect(sent()).not.toHaveProperty("paidSeats");
    expect(sent()).not.toHaveProperty("paidSeatsReason");
  });
});
