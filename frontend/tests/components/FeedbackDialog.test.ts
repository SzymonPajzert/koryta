import { describe, it, expect, vi, beforeEach } from "vitest";
import { mountSuspended } from "@nuxt/test-utils/runtime";
import { ref } from "vue";
import FeedbackDialog from "../../app/components/feedback/Dialog.vue";
import {
  useAuthState,
  authRequest,
  anonymousRequest,
} from "~/composables/auth";
import { useFeedbackDialogKind } from "~/composables/feedbackDialog";

// The two transports the dialog picks between. Which one carries the report is
// the whole subject of this file: `authRequest` attaches an ID token,
// `anonymousRequest` has nothing to attach.
vi.mock("~/composables/auth", () => ({
  useAuthState: vi.fn(() => ({ user: ref(null) })),
  authRequest: vi.fn(() => Promise.resolve({ id: "fb-1" })),
  anonymousRequest: vi.fn(() => Promise.resolve({ id: "fb-1" })),
}));

vi.mock("@plausible-analytics/tracker", () => ({
  init: vi.fn(),
  track: vi.fn(),
}));

// Vuetify's overlay measures the viewport and observes resizes; neither exists
// in the test DOM.
global.ResizeObserver = class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as never;

global.visualViewport = {
  width: 1000,
  height: 1000,
  offsetLeft: 0,
  offsetTop: 0,
  pageLeft: 0,
  pageTop: 0,
  scale: 1,
  onresize: null,
  onscroll: null,
  addEventListener: () => {},
  removeEventListener: () => {},
  dispatchEvent: () => true,
} as never;

const signedInAs = (email: string | null) =>
  (useAuthState as any).mockReturnValue({
    user: ref({ uid: "user-a", email }),
  });

const openDialog = async (route = "/") => {
  const wrapper = await mountSuspended(FeedbackDialog, {
    props: { modelValue: false },
    route,
  });
  // The dialog snapshots its context and prefills on open, not on mount.
  await wrapper.setProps({ modelValue: true });
  await new Promise((r) => setTimeout(r, 0));
  return wrapper;
};

const contactInput = () =>
  document.querySelector<HTMLInputElement>(
    '.v-overlay-container input[type="text"]:not([tabindex="-1"])',
  );

const clickButton = async (label: string) => {
  const button = [
    ...document.querySelectorAll<HTMLElement>(".v-overlay-container button"),
  ].find((b) => b.textContent.includes(label));
  button?.click();
  await new Promise((r) => setTimeout(r, 0));
};

describe("FeedbackDialog attribution", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    document.body.innerHTML = "";
  });

  it("prefills a signed-in reporter's address", async () => {
    signedInAs("jan@example.com");
    await openDialog();

    expect(contactInput()?.value).toBe("jan@example.com");
  });

  it("leaves the field empty for a signed-out visitor", async () => {
    (useAuthState as any).mockReturnValue({ user: ref(null) });
    await openDialog();

    expect(contactInput()?.value).toBe("");
  });

  it("signs the report when the address is left in", async () => {
    signedInAs("jan@example.com");
    const wrapper = await openDialog();

    const textarea = document.querySelector("textarea:not([aria-hidden])");
    (textarea as HTMLTextAreaElement).value = "Coś nie gra";
    textarea?.dispatchEvent(new Event("input"));
    await new Promise((r) => setTimeout(r, 0));

    await clickButton("Wyślij");

    // authRequest attaches the ID token, which is what the server attributes.
    expect(authRequest).toHaveBeenCalled();
    expect(anonymousRequest).not.toHaveBeenCalled();
    expect((authRequest as any).mock.calls[0][1].body.contact).toBe(
      "jan@example.com",
    );
    wrapper.unmount();
  });

  it("sends without a token once the address is cleared", async () => {
    signedInAs("jan@example.com");
    const wrapper = await openDialog();

    const input = contactInput()!;
    input.value = "";
    input.dispatchEvent(new Event("input"));

    const textarea = document.querySelector("textarea:not([aria-hidden])");
    (textarea as HTMLTextAreaElement).value = "Coś nie gra";
    textarea?.dispatchEvent(new Event("input"));
    await new Promise((r) => setTimeout(r, 0));

    await clickButton("Wyślij");

    // The whole point: no token goes out, so the server cannot attribute the
    // report even to itself. Anonymity is a property of the request.
    expect(anonymousRequest).toHaveBeenCalled();
    expect(authRequest).not.toHaveBeenCalled();
    expect(
      (anonymousRequest as any).mock.calls[0][1].body.contact,
    ).toBeUndefined();
    wrapper.unmount();
  });
});

describe("FeedbackDialog's kinds", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    document.body.innerHTML = "";
    (useAuthState as any).mockReturnValue({ user: ref(null) });
  });

  it("starts with a missing person, and sends it as one", async () => {
    const wrapper = await openDialog();

    const first = document.querySelector(
      ".v-overlay-container .v-chip-group .v-chip",
    );
    expect(first?.textContent).toContain("Brakuje osoby");
    expect(first?.classList).toContain("v-chip--selected");
    expect(
      document.querySelector(".v-overlay-container .v-textarea")?.textContent,
    ).toContain("Kogo brakuje i gdzie pracuje?");

    const textarea = document.querySelector<HTMLTextAreaElement>(
      "textarea:not([aria-hidden])",
    )!;
    textarea.value = "Jan Testowy, wodociągi";
    textarea.dispatchEvent(new Event("input"));
    await new Promise((r) => setTimeout(r, 0));
    await clickButton("Wyślij");

    expect((anonymousRequest as any).mock.calls[0][1].body.kind).toBe("person");
    wrapper.unmount();
  });

  it("opens on the kind the way in names, but not over a message begun", async () => {
    const selected = () =>
      document.querySelector(".v-overlay-container .v-chip--selected")
        ?.textContent;
    const opensOn = useFeedbackDialogKind();
    opensOn.value = "bug";
    const wrapper = await openDialog();
    expect(selected()).toContain("Coś nie działa");

    const textarea = document.querySelector<HTMLTextAreaElement>(
      "textarea:not([aria-hidden])",
    )!;
    textarea.value = "Literówka";
    textarea.dispatchEvent(new Event("input"));
    await wrapper.setProps({ modelValue: false });
    opensOn.value = "person";
    await wrapper.setProps({ modelValue: true });
    await new Promise((r) => setTimeout(r, 0));

    expect(selected()).toContain("Coś nie działa");
    wrapper.unmount();
  });
});

describe("FeedbackDialog's way to /rodo", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    document.body.innerHTML = "";
  });

  const hint = () => document.querySelector("[data-feedback-gdpr-hint]");
  const hintHref = () => hint()?.querySelector("a")?.getAttribute("href");

  it("names the person whose page the dialog was opened on", async () => {
    const wrapper = await openDialog("/osoba/jan-kowalski-p1");

    expect(hint()?.textContent).toContain("Piszesz o sobie?");
    expect(hintHref()).toBe("/rodo?osoba=p1");
    wrapper.unmount();
  });

  it("is offered on every other page too, naming nobody", async () => {
    for (const route of ["/o-nas", "/instytucja/orlen-c1"]) {
      const wrapper = await openDialog(route);

      expect(hintHref(), route).toBe("/rodo");
      wrapper.unmount();
      document.body.innerHTML = "";
    }
  });

  it("is left out on /rodo, which has the form itself", async () => {
    const wrapper = await openDialog("/rodo?osoba=p1");

    expect(hint()).toBeNull();
    wrapper.unmount();
  });
});
