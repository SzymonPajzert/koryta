import { describe, it, expect, vi, beforeEach } from "vitest";
import { ref } from "vue";
// Before the world, which loads the page: the mocks below hand it these.
import { currentUser, mockAuthRequest } from "./oswiadczeniaState";
import { flushPromises } from "@vue/test-utils";
import { mountSuspended, registerEndpoint } from "@nuxt/test-utils/runtime";
import DialogLogin from "../../app/components/dialog/Login.vue";
import {
  failedWith,
  noAnswer,
  PAGE_SAYS,
  refuse,
  REFUSED,
} from "../serverRefusals";
import {
  ACCOUNT_QUEUE,
  CLAIM,
  CLAIM_REFUSED_KEY,
  cropShown,
  failing,
  LINK_SENT,
  loadFailed,
  mounted,
  mountPage,
  noteGoes,
  READER,
  READER_KEY,
  REAL_SIGN_IN,
  SAID_NO,
  signUp,
  snackbars,
  strangerTurnedDown,
  typed,
  world,
} from "./oswiadczeniaWorld";

/** Every request the page makes for a signed-in reader goes through
 * `authRequest`, which is what puts the token on it. */
vi.mock("~/composables/auth", () => ({ authRequest: mockAuthRequest }));
vi.mock("vuefire", async (importOriginal) => ({
  ...(await importOriginal<typeof import("vuefire")>()),
  useCurrentUser: () => currentUser,
  useIsCurrentUserLoaded: () => ref(true),
}));

/** A stranger who signs up in a sign-in dialog, as the banner's
 * „Rejestracja” invites, makes the only kind of account the registration
 * form makes: an e-mail address nobody has confirmed yet. The account exists
 * before the dialog is done with it, so the claim is turned down (403) while
 * the dialog still asks the newsletter question, and the dialog then closes
 * with a note of its own at the bottom of the window, where the page's line
 * goes. A line opened later sits on top: over the dialog, and over the note,
 * which it hides. One line at a time. */
describe("/oswiadczenia, signed up in a sign-in dialog", () => {
  beforeEach(() => {
    // A reading before, so the tally and its „Zaloguj się” are there.
    world.strangerMine = { today: 1, total: 1 };
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  it("says nothing over the newsletter question, then the dialog's note alone, then why the claim was turned down", async () => {
    const wrapper = await mountPage({ realSignIn: true });
    await cropShown(wrapper);
    await strangerTurnedDown(wrapper);
    failing.set(
      "/api/declarations/claim",
      await failedWith(403, REFUSED.claimNotConfirmed),
    );

    await wrapper
      .get('[data-testid="declaration-tally-login"]')
      .trigger("click");
    await flushPromises();
    // The stranger's line goes as the sign-in opens: they are doing what it
    // asked.
    expect(wrapper.find("[data-dialog]").exists()).toBe(true);
    expect(snackbars(wrapper)).toEqual([]);

    await signUp(wrapper);

    expect(wrapper.find("[data-newsletter-question]").exists()).toBe(true);
    expect(world.asked.filter((request) => request.token)).toEqual([
      CLAIM,
      ACCOUNT_QUEUE,
    ]);
    expect(snackbars(wrapper)).toEqual([]);
    // Not said yet, so not noted as said.
    expect(window.sessionStorage.getItem(CLAIM_REFUSED_KEY)).toBeNull();

    await wrapper.get("[data-newsletter-no]").trigger("click");
    await flushPromises();

    expect(wrapper.find("[data-dialog]").exists()).toBe(false);
    expect(snackbars(wrapper)).toEqual([SAID_NO]);
    expect(window.sessionStorage.getItem(CLAIM_REFUSED_KEY)).toBeNull();

    await noteGoes(wrapper);

    expect(snackbars(wrapper)).toEqual([REFUSED.claimNotConfirmed]);
    expect(window.sessionStorage.getItem(CLAIM_REFUSED_KEY)).not.toBeNull();
    // Behind it, the crop the stranger typed into, first, with the date.
    expect(typed(wrapper)).toBe("15.07.1979");
  });

  it("says why the claim was turned down only once the note the dialog closed with has gone, where it asks nothing", async () => {
    world.newsletterAsked = false;
    const wrapper = await mountPage({ realSignIn: true });
    await cropShown(wrapper);
    failing.set(
      "/api/declarations/claim",
      await failedWith(403, REFUSED.claimNotConfirmed),
    );
    await wrapper
      .get('[data-testid="declaration-tally-login"]')
      .trigger("click");
    await flushPromises();

    await signUp(wrapper);
    await vi.waitFor(() =>
      expect(world.asked.filter((request) => request.token)).toEqual([
        CLAIM,
        ACCOUNT_QUEUE,
      ]),
    );
    await flushPromises();

    expect(wrapper.find("[data-dialog]").exists()).toBe(false);
    expect(snackbars(wrapper)).toEqual([LINK_SENT]);

    await noteGoes(wrapper);

    expect(snackbars(wrapper)).toEqual([REFUSED.claimNotConfirmed]);
  });

  // Said once a browser session, and noted as said only once it has been:
  // a reader who left while the note was up has not seen it.
  it("says why the claim was turned down on the next visit when the reader left before the dialog's note had gone", async () => {
    world.newsletterAsked = false;
    const first = await mountPage({ realSignIn: true });
    await cropShown(first);
    failing.set(
      "/api/declarations/claim",
      await failedWith(403, REFUSED.claimNotConfirmed),
    );
    await first.get('[data-testid="declaration-tally-login"]').trigger("click");
    await flushPromises();
    await signUp(first);
    await vi.waitFor(() =>
      expect(world.asked.filter((request) => request.token)).toEqual([
        CLAIM,
        ACCOUNT_QUEUE,
      ]),
    );
    expect(snackbars(first)).toEqual([LINK_SENT]);
    first.unmount();
    mounted.splice(0);

    expect(window.sessionStorage.getItem(CLAIM_REFUSED_KEY)).toBeNull();

    world.asked = [];
    const next = await mountPage({ realSignIn: true });
    await cropShown(next);
    await flushPromises();

    expect(world.asked).toEqual([CLAIM, ACCOUNT_QUEUE]);
    expect(snackbars(next)).toEqual([REFUSED.claimNotConfirmed]);
  });

  it("lets a stranger's line go as the sign-in opens, and does not bring it back when the dialog is closed without one", async () => {
    const wrapper = await mountPage({ realSignIn: true });
    await cropShown(wrapper);
    await strangerTurnedDown(wrapper);

    await wrapper
      .get('[data-testid="declaration-tally-login"]')
      .trigger("click");
    await flushPromises();
    expect(wrapper.find("[data-dialog]").exists()).toBe(true);
    expect(snackbars(wrapper)).toEqual([]);

    // The dialog's close button.
    await wrapper.get("[data-dialog] .v-card-title button").trigger("click");
    await flushPromises();

    expect(wrapper.find("[data-dialog]").exists()).toBe(false);
    expect(snackbars(wrapper)).toEqual([]);
    expect(typed(wrapper)).toBe("15.07.1979");
  });

  // The answer's line is the one to say then: its crop came back with what
  // was typed. The claim's is for a later visit, which claims again.
  it("holds a line that comes while the dialog's note is up until the note has gone, and leaves the claim's for a later visit", async () => {
    world.newsletterAsked = false;
    const wrapper = await mountPage({ realSignIn: true });
    await cropShown(wrapper);
    failing.set(
      "/api/declarations/claim",
      await failedWith(403, REFUSED.claimNotConfirmed),
    );
    await wrapper
      .get('[data-testid="declaration-tally-login"]')
      .trigger("click");
    await flushPromises();
    await signUp(wrapper);
    // The account's own queue, under the note.
    await vi.waitFor(() =>
      expect(
        wrapper.get('[data-testid="declaration-crop-date"]').attributes("src"),
      ).toBe("data:image/png;base64,b1"),
    );
    failing.set("/api/declarations/b1/answer", await failedWith(503));

    await wrapper
      .get('[data-testid="declaration-date-input"]')
      .setValue("15.07.1979");
    await wrapper
      .get('[data-testid="declaration-task"] form')
      .trigger("submit");
    await vi.waitFor(() => {
      expect(
        world.asked.filter(
          (request) => request.url === "/api/declarations/b1/answer",
        ),
      ).toHaveLength(1);
      expect(typed(wrapper)).toBe("15.07.1979");
    });
    await flushPromises();

    expect(snackbars(wrapper)).toEqual([LINK_SENT]);

    await noteGoes(wrapper);

    expect(snackbars(wrapper)).toEqual([
      "Nie udało się zapisać odpowiedzi. Wycinek wrócił na początek kolejki.",
    ]);
    expect(window.sessionStorage.getItem(CLAIM_REFUSED_KEY)).toBeNull();
  });

  // The app bar keeps a sign-in dialog of its own on every page, and the
  // page claims after a sign-in there just the same.
  it("holds why the claim was turned down for a sign-up in the app bar's dialog too", async () => {
    const page = await mountPage({ realSignIn: true });
    await cropShown(page);
    failing.set(
      "/api/declarations/claim",
      await failedWith(403, REFUSED.claimNotConfirmed),
    );
    const appBar = await mountSuspended(DialogLogin, {
      props: { hideActivator: true, modelValue: false },
      global: { stubs: REAL_SIGN_IN },
    });
    mounted.push(appBar);
    await appBar.setProps({ modelValue: true });
    // „Nie masz konta? Zarejestruj się”
    await appBar.get("[data-dialog] .v-card-text .mb-4 a").trigger("click");

    await signUp(appBar);

    expect(appBar.find("[data-newsletter-question]").exists()).toBe(true);
    await vi.waitFor(() =>
      expect(world.asked.filter((request) => request.token)).toEqual([
        CLAIM,
        ACCOUNT_QUEUE,
      ]),
    );
    expect(snackbars(page)).toEqual([]);

    await appBar.get("[data-newsletter-no]").trigger("click");
    await flushPromises();

    expect(snackbars(appBar)).toEqual([SAID_NO]);
    expect(snackbars(page)).toEqual([]);

    await noteGoes(appBar);

    expect(snackbars(page)).toEqual([REFUSED.claimNotConfirmed]);
  });
});

/** The claim's other ways to fail, and its refusal on the visits after. */
describe("/oswiadczenia, a claim that does not go through", () => {
  beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  // Nothing the reader can do about it, and the id is kept for the next
  // signed-in visit to claim again.
  it.each([
    ["a 503", () => failedWith(503)],
    ["no answer at all", noAnswer],
  ])(
    "says nothing of a claim that failed with %s, keeps the reader id and loads the queue",
    async (_, failure) => {
      currentUser.value = READER;
      failing.set("/api/declarations/claim", await failure());

      const wrapper = await mountPage();
      await cropShown(wrapper);
      await flushPromises();

      expect(world.asked).toEqual([CLAIM, ACCOUNT_QUEUE]);
      expect(wrapper.find("[data-snackbar]").exists()).toBe(false);
      expect(window.localStorage.getItem(READER_KEY)).toBe("reader-1");
    },
  );

  // Until the address is confirmed every signed-in visit claims, and is
  // turned down: said every time, the line would stand over a phone's date
  // field and „Zapisz” for seconds of each visit.
  it("says why a claim was turned down once a browser session, and claims again on the next visit all the same", async () => {
    currentUser.value = READER;
    failing.set(
      "/api/declarations/claim",
      await failedWith(403, REFUSED.claimNotConfirmed),
    );
    const first = await mountPage();
    await cropShown(first);
    expect(first.get("[data-snackbar]").text()).toBe(REFUSED.claimNotConfirmed);
    first.unmount();
    mounted.splice(0);
    world.asked = [];

    const next = await mountPage();
    await cropShown(next);
    await flushPromises();

    expect(world.asked).toEqual([CLAIM, ACCOUNT_QUEUE]);
    expect(next.find("[data-snackbar]").exists()).toBe(false);
    expect(window.localStorage.getItem(READER_KEY)).toBe("reader-1");
  });
});

/** A token the server will not take, from a sign-in that lapsed or was ended
 * elsewhere: the server's words for it speak of a token. */
describe("/oswiadczenia, a sign-in that lapsed", () => {
  beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    window.localStorage.removeItem(READER_KEY);
  });

  it("says so in its own words when the queue is turned down, and offers to ask again", async () => {
    currentUser.value = { ...READER, getIdToken: async () => "token" };
    failing.set(
      "/api/declarations/next",
      await failedWith(401, REFUSED.badToken),
    );

    const wrapper = await mountPage();
    await loadFailed(wrapper);

    const alert = wrapper.get('[data-testid="declaration-error"]').text();
    expect(alert).toContain(PAGE_SAYS.signedOut);
    expect(alert).not.toMatch(/token/i);
    expect(wrapper.find('[data-testid="declaration-retry"]').exists()).toBe(
      true,
    );
  });

  it("says so in its own words when an answer is turned down, with the crop back first", async () => {
    currentUser.value = READER;
    const wrapper = await mountPage();
    await cropShown(wrapper);
    failing.set(
      "/api/declarations/b1/answer",
      await failedWith(401, REFUSED.badToken),
    );

    await wrapper
      .get('[data-testid="declaration-date-input"]')
      .setValue("15.07.1979");
    await wrapper
      .get('[data-testid="declaration-task"] form')
      .trigger("submit");
    await vi.waitFor(() =>
      expect(wrapper.find("[data-snackbar]").exists()).toBe(true),
    );

    expect(wrapper.get("[data-snackbar]").text()).toBe(PAGE_SAYS.signedOut);
    expect(
      (
        wrapper.get('[data-testid="declaration-date-input"]')
          .element as HTMLInputElement
      ).value,
    ).toBe("15.07.1979");
  });
});

describe("/oswiadczenia, an answer still on its way when the stranger signs in", () => {
  beforeEach(() => {
    // A reading before, so the tally and its „Zaloguj się” are there.
    world.strangerMine = { today: 1, total: 1 };
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  it("does not tell the signed-in reader the stranger's refusal once the dialog has gone", async () => {
    const wrapper = await mountPage({ realSignIn: true });
    await cropShown(wrapper);
    let release!: () => void;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const unregister = registerEndpoint("/api/declarations/a1/answer", {
      method: "POST",
      handler: async (event) => {
        world.asked.push({
          url: "/api/declarations/a1/answer",
          method: event.method,
          token: event.headers.has("authorization"),
          readerId: event.headers.get("x-reader-id"),
        });
        await held;
        return refuse(event, { status: 429, message: REFUSED.noAccount });
      },
    });
    try {
      await wrapper
        .get('[data-testid="declaration-date-input"]')
        .setValue("15.07.1979");
      await wrapper
        .get('[data-testid="declaration-task"] form')
        .trigger("submit");
      await vi.waitFor(() =>
        expect(
          world.asked.filter((r) => r.url === "/api/declarations/a1/answer"),
        ).toHaveLength(1),
      );

      await wrapper
        .get('[data-testid="declaration-tally-login"]')
        .trigger("click");
      await flushPromises();
      expect(wrapper.find("[data-dialog]").exists()).toBe(true);

      // Signed in, in the dialog (Google, say): the claim, then the account's queue.
      currentUser.value = READER;
      await vi.waitFor(() =>
        expect(world.asked.filter((request) => request.token)).toEqual([
          CLAIM,
          ACCOUNT_QUEUE,
        ]),
      );
      await cropShown(wrapper);

      // The stranger's answer comes back now, turned down for want of an account.
      release();
      await vi.waitFor(() => expect(typed(wrapper)).toBe("15.07.1979"));
      await flushPromises();

      // The reader closes the dialog.
      await wrapper.get("[data-dialog] .v-card-title button").trigger("click");
      await flushPromises();

      expect(snackbars(wrapper)).not.toContain(REFUSED.noAccount);
    } finally {
      unregister();
    }
  });
});

describe("/oswiadczenia, a date typed but not sent when the reader signs in", () => {
  beforeEach(() => {
    // A reading before, so the tally and its „Zaloguj się” are there.
    world.strangerMine = { today: 1, total: 1 };
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  it("keeps it on the crop it was typed into", async () => {
    const wrapper = await mountPage();
    await cropShown(wrapper);
    await wrapper
      .get('[data-testid="declaration-date-input"]')
      .setValue("15.07.1979");

    await wrapper
      .get('[data-testid="declaration-tally-login"]')
      .trigger("click");
    await flushPromises();
    currentUser.value = READER;
    await vi.waitFor(() =>
      expect(world.asked.filter((request) => request.token)).toEqual([
        CLAIM,
        ACCOUNT_QUEUE,
      ]),
    );
    await cropShown(wrapper);
    await flushPromises();

    expect(typed(wrapper)).toBe("15.07.1979");
  });
});
