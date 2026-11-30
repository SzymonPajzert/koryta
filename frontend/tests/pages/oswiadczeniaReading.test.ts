import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { ref } from "vue";
// Before the world, which loads the page: the mocks below hand it these.
import { currentUser, mockAuthRequest } from "./oswiadczeniaState";
import { flushPromises } from "@vue/test-utils";
import { registerEndpoint } from "@nuxt/test-utils/runtime";
import type { DeclarationAnswerResult } from "../../shared/declarations";
import { failedWith, REFUSED } from "../serverRefusals";
import {
  ACCOUNT_QUEUE,
  CLAIM,
  cropShown,
  failing,
  holdClaim,
  loadFailed,
  mounted,
  mountPage,
  onAPhone,
  READER,
  READER_KEY,
  refusing,
  renderedOnServer,
  served,
  SignInStub,
  strangerTurnedDown,
  TALLY_INFO_SEEN_KEY,
  tallyRows,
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

/** What the reader has read so far, at the top of the page, once they have
 * read something and never before: how many
 * people, how many of them in companies when the server says, and for a
 * reader without an account the sign-in that keeps it. It takes the place
 * of the banner under the work. */
describe("/oswiadczenia, the tally at the top", () => {
  beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  const sendDate = async (wrapper: Awaited<ReturnType<typeof mountPage>>) => {
    await wrapper
      .get('[data-testid="declaration-date-input"]')
      .setValue("15.07.1979");
    await wrapper
      .get('[data-testid="declaration-task"] form')
      .trigger("submit");
  };

  it("says nothing before the reader has read anything, nor asks them to sign in", async () => {
    const wrapper = await mountPage();
    await cropShown(wrapper);

    expect(wrapper.find('[data-testid="declaration-tally"]').exists()).toBe(
      false,
    );
    expect(
      wrapper.find('[data-testid="declaration-tally-login"]').exists(),
    ).toBe(false);
  });

  it("says what a stranger read once they saved a date, and offers the sign-in in place of the banner", async () => {
    const wrapper = await mountPage();
    await cropShown(wrapper);

    await sendDate(wrapper);

    await vi.waitFor(() =>
      expect(wrapper.find('[data-testid="declaration-tally"]').exists()).toBe(
        true,
      ),
    );
    // Two lines: what was read, and what was found,
    // none until the server has found anybody.
    expect(tallyRows(wrapper)).toEqual(["Sprawdzono 1", "Znaleziono 0"]);
    expect(
      wrapper
        .get('[data-testid="declaration-tally"]')
        .text()
        .replace(/\s+/g, " "),
    ).toContain("Zaloguj się, by zapisać znalezione daty");
    expect(wrapper.find('[data-testid="declaration-login"]').exists()).toBe(
      false,
    );

    await wrapper
      .get('[data-testid="declaration-tally-login"]')
      .trigger("click");
    await flushPromises();
    expect(wrapper.get("[data-sign-in]").attributes("data-sign-in")).toBe(
      "login",
    );
  });

  it("shows a signed-in reader whom they found, in the column a stranger is asked to sign in in", async () => {
    window.localStorage.removeItem(READER_KEY);
    currentUser.value = READER;
    mockAuthRequest.mockImplementation(async () =>
      served(["b1", "b2", "b3"], { today: 2, total: 7, found: 3 }),
    );
    const wrapper = await mountPage();
    await cropShown(wrapper);

    await vi.waitFor(() =>
      expect(tallyRows(wrapper)).toEqual(["Sprawdzono 7", "Znaleziono 3"]),
    );
    const tally = wrapper.get('[data-testid="declaration-tally"]');
    expect(tally.text().replace(/\s+/g, " ")).toContain(
      "Znalezione osoby zapisujemy na Twoim koncie",
    );
    // The button is the router's link; the test's router draws no href.
    const list = wrapper
      .findAllComponents({ name: "VBtn" })
      .find(
        (button) =>
          button.attributes("data-testid") === "declaration-tally-found",
      );
    expect(list?.text()).toBe("Zobacz listę");
    expect(list?.props("to")).toBe("/oswiadczenia/znalezione");
    expect(
      wrapper.find('[data-testid="declaration-tally-login"]').exists(),
    ).toBe(false);
  });

  it("ends the tally with how far everybody got, in people, and what the reader read", async () => {
    window.localStorage.removeItem(READER_KEY);
    currentUser.value = READER;
    mockAuthRequest.mockImplementation(async () =>
      served(["b1", "b2", "b3"], { today: 2, total: 7, found: 3 }),
    );
    const wrapper = await mountPage();
    await cropShown(wrapper);

    await vi.waitFor(() =>
      expect(
        wrapper
          .find(
            '[data-testid="declaration-tally"] [data-testid="declaration-progress"]',
          )
          .exists(),
      ).toBe(true),
    );
    expect(
      wrapper
        .get('[data-testid="declaration-progress"]')
        .attributes("aria-label"),
    ).toBe("Gotowe osoby: 420 z 510. Twoje odczyty: 7.");
  });

  it("says how many of them it found in companies when the server counts them", async () => {
    const unregister = registerEndpoint("/api/declarations/a1/answer", {
      method: "POST",
      handler: () =>
        ({
          ...served(["a2", "a3"], { today: 3, total: 5, found: 2 }),
          settled: false,
          answered: { id: "a1" },
        }) satisfies DeclarationAnswerResult,
    });
    try {
      const wrapper = await mountPage();
      await cropShown(wrapper);

      await sendDate(wrapper);

      await vi.waitFor(() =>
        expect(wrapper.find('[data-testid="declaration-tally"]').exists()).toBe(
          true,
        ),
      );
      expect(tallyRows(wrapper)).toEqual(["Sprawdzono 5", "Znaleziono 2"]);
    } finally {
      unregister();
    }
  });
});

/** A stranger on a phone with work to lose: the reason to sign in, which a
 * phone keeps behind the tally's „?”, opens by itself once they have read ten
 * crops, once a browser, and never for a reader who opened it already. */
describe("/oswiadczenia, the reason to sign in after ten readings on a phone", () => {
  let unregister: () => void;

  beforeEach(() => {
    window.localStorage.removeItem(TALLY_INFO_SEEN_KEY);
    world.strangerMine = { today: 9, total: 9 };
    // The tenth reading, as the server counts it.
    unregister = registerEndpoint("/api/declarations/a1/answer", {
      method: "POST",
      handler: () =>
        ({
          ...served(["a2", "a3"], { today: 10, total: 10 }),
          settled: false,
          answered: { id: "a1" },
        }) satisfies DeclarationAnswerResult,
    });
  });

  afterEach(() => {
    unregister();
    window.localStorage.removeItem(TALLY_INFO_SEEN_KEY);
  });

  type Page = Awaited<ReturnType<typeof mountPage>>;
  const info = (wrapper: Page) =>
    wrapper.find('[data-testid="declaration-tally-info"]');
  const more = (wrapper: Page) =>
    wrapper.get('[data-testid="declaration-tally-more"]');
  const sendDate = async (wrapper: Page) => {
    await wrapper
      .get('[data-testid="declaration-date-input"]')
      .setValue("15.07.1979");
    await wrapper
      .get('[data-testid="declaration-task"] form')
      .trigger("submit");
  };
  /** The tally says `count`, with whatever that set going. */
  const tallyAt = async (wrapper: Page, count: number) => {
    await vi.waitFor(() =>
      expect(tallyRows(wrapper)[0]).toBe(`Sprawdzono ${count}`),
    );
    await flushPromises();
  };

  it("opens with the tenth reading, takes the caret out of the next date and brings the reason into view", async () => {
    onAPhone();
    const wrapper = await mountPage({ attached: true });
    await cropShown(wrapper);
    await tallyAt(wrapper, 9);
    expect(info(wrapper).exists()).toBe(false);
    const blurred = vi.spyOn(HTMLElement.prototype, "blur");
    const scrolled = vi.spyOn(Element.prototype, "scrollIntoView");

    await sendDate(wrapper);

    await vi.waitFor(() => expect(info(wrapper).exists()).toBe(true));
    expect(tallyRows(wrapper)[0]).toBe("Sprawdzono 10");
    expect(info(wrapper).text()).toContain(
      "Zaloguj się, by zapisać znalezione daty",
    );
    expect(more(wrapper).attributes("aria-expanded")).toBe("true");
    // The next crop's field had the caret, and a phone its keyboard up over
    // the page: it goes down, so the reason is read before the next date.
    const date = wrapper.get('[data-testid="declaration-date-input"]').element;
    expect(blurred.mock.contexts).toContain(date);
    expect(document.activeElement).not.toBe(date);
    await vi.waitFor(() =>
      expect(scrolled.mock.contexts).toContain(info(wrapper).element),
    );
    expect(scrolled).toHaveBeenCalledWith({ block: "center" });
    expect(window.localStorage.getItem(TALLY_INFO_SEEN_KEY)).toBe("1");
  });

  it("opens on a visit that starts past ten readings too", async () => {
    onAPhone();
    world.strangerMine = { today: 0, total: 12 };
    const wrapper = await mountPage({ attached: true });
    await cropShown(wrapper);

    await vi.waitFor(() => expect(info(wrapper).exists()).toBe(true));
  });

  it("does not open again in a browser where it was seen", async () => {
    onAPhone();
    window.localStorage.setItem(TALLY_INFO_SEEN_KEY, "1");
    world.strangerMine = { today: 0, total: 12 };
    const wrapper = await mountPage({ attached: true });
    await cropShown(wrapper);
    await tallyAt(wrapper, 12);

    expect(info(wrapper).exists()).toBe(false);
  });

  it("does not open for a reader who opened it with the „?” before", async () => {
    onAPhone();
    const wrapper = await mountPage({ attached: true });
    await cropShown(wrapper);
    await tallyAt(wrapper, 9);
    await more(wrapper).trigger("click");
    expect(info(wrapper).exists()).toBe(true);
    await more(wrapper).trigger("click");
    expect(info(wrapper).exists()).toBe(false);

    await sendDate(wrapper);
    await tallyAt(wrapper, 10);

    expect(info(wrapper).exists()).toBe(false);
  });

  it("does not open on a wider screen, where the reason stands beside the button", async () => {
    onAPhone({ phoneLayout: false });
    world.strangerMine = { today: 0, total: 12 };
    const wrapper = await mountPage({ attached: true });
    await cropShown(wrapper);
    await tallyAt(wrapper, 12);

    expect(info(wrapper).exists()).toBe(false);
    expect(window.localStorage.getItem(TALLY_INFO_SEEN_KEY)).toBeNull();
  });

  it("does not open for a signed-in reader, whose finds are kept", async () => {
    onAPhone();
    window.localStorage.removeItem(READER_KEY);
    currentUser.value = READER;
    mockAuthRequest.mockImplementation(async () =>
      served(["b1", "b2", "b3"], { today: 2, total: 12, found: 3 }),
    );
    const wrapper = await mountPage({ attached: true });
    await cropShown(wrapper);
    await tallyAt(wrapper, 12);

    expect(info(wrapper).exists()).toBe(false);
  });
});

/** /oswiadczenia is open to readers without an account, whose readings are
 * filed under this browser's reader id
 * and count once an account claims them. The claim has to reach the server
 * before the account's queue is asked for, or the queue would hand the
 * account the crops it has just read once more. */
describe("/oswiadczenia", () => {
  it("claims what was read without an account when the reader signs in, before asking for the account's queue", async () => {
    const wrapper = await mountPage();
    await cropShown(wrapper);
    expect(world.asked).toEqual([
      {
        url: "/api/declarations/next",
        method: "GET",
        token: false,
        readerId: "reader-1",
      },
    ]);

    const landClaim = holdClaim();
    currentUser.value = READER;
    await flushPromises();

    // The claim is out, with the token and the id this browser read under,
    // and nothing else until it lands. The id is kept until the server has
    // the readings.
    expect(world.asked.slice(1)).toEqual([CLAIM]);
    expect(window.localStorage.getItem(READER_KEY)).toBe("reader-1");

    landClaim();
    await vi.waitFor(() => expect(world.asked).toHaveLength(3));

    expect(world.asked.slice(1)).toEqual([CLAIM, ACCOUNT_QUEUE]);
    expect(window.localStorage.getItem(READER_KEY)).toBeNull();
    // The account's queue and its tally, and nothing asking to sign in.
    await vi.waitFor(() => expect(tallyRows(wrapper)[0]).toBe("Sprawdzono 2"));
    expect(
      wrapper.find('[data-testid="declaration-tally-login"]').exists(),
    ).toBe(false);
    expect(wrapper.find('[data-testid="declaration-login"]').exists()).toBe(
      false,
    );
  });

  it("claims a stored id for a reader already signed in when the page opens, before asking for the queue", async () => {
    currentUser.value = READER;
    const landClaim = holdClaim();

    const wrapper = await mountPage();
    await flushPromises();

    expect(world.asked).toEqual([CLAIM]);
    expect(window.localStorage.getItem(READER_KEY)).toBe("reader-1");

    landClaim();
    await cropShown(wrapper);

    expect(world.asked).toEqual([CLAIM, ACCOUNT_QUEUE]);
    expect(window.localStorage.getItem(READER_KEY)).toBeNull();
  });
});

/** When the server turns a reader down it says why, in words written for
 * them; the page says it in their place rather than its own lines, which
 * stay for a failure it gave no reason for. What the page decides is
 * whether asking again can help, and what to tell a reader whose claim it
 * turned down. */
describe("/oswiadczenia turned down by the server", () => {
  beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  it("says why it hands a reader without an account no crops, offers no retry, and starts again by itself once they sign in", async () => {
    refusing.set("/api/declarations/next", {
      status: 429,
      message: REFUSED.noAccount,
    });

    const wrapper = await mountPage();
    await loadFailed(wrapper);

    expect(wrapper.get('[data-testid="declaration-error"]').text()).toBe(
      REFUSED.noAccount,
    );
    // Asked once, not again by itself: every ask takes from the day's room.
    expect(world.asked).toEqual([
      {
        url: "/api/declarations/next",
        method: "GET",
        token: false,
        readerId: "reader-1",
      },
    ]);
    // Asked again, the server would say the same until tomorrow: the way on
    // is a sign-in, from the app bar.
    expect(wrapper.find('[data-testid="declaration-retry"]').exists()).toBe(
      false,
    );

    // Signed in from the app bar: the queue starts again as the account's.
    currentUser.value = READER;
    await cropShown(wrapper);

    expect(world.asked.filter((request) => request.token)).toEqual([
      CLAIM,
      ACCOUNT_QUEUE,
    ]);
    expect(wrapper.find('[data-testid="declaration-error"]').exists()).toBe(
      false,
    );
  });

  // The address confirmed since shows in a fresh token only: the server
  // reads it off the token, which can be an hour old.
  it("says why it hands an account nobody confirmed no crops, and asks again on a fresh token when told to", async () => {
    window.localStorage.removeItem(READER_KEY);
    const getIdToken = vi.fn(async (_force?: boolean) => "token");
    currentUser.value = { ...READER, getIdToken };
    failing.set(
      "/api/declarations/next",
      await failedWith(429, REFUSED.notConfirmed),
    );

    const wrapper = await mountPage();
    await loadFailed(wrapper);

    expect(wrapper.get('[data-testid="declaration-error"]').text()).toContain(
      REFUSED.notConfirmed,
    );
    // Never „e-” at the end of one line and „mail” at the start of the next.
    expect(
      wrapper
        .findAll('[data-testid="declaration-error"] .text-no-wrap')
        .map((word) => word.text()),
    ).toEqual(["e-mail"]);
    expect(getIdToken).not.toHaveBeenCalled();

    failing.delete("/api/declarations/next");
    await wrapper.get('[data-testid="declaration-retry"]').trigger("click");
    await cropShown(wrapper);

    expect(getIdToken).toHaveBeenCalledExactlyOnceWith(true);
    expect(world.asked).toEqual([ACCOUNT_QUEUE, ACCOUNT_QUEUE]);
  });

  it("keeps its own line and the retry when the queue failed to load for no reason it was given", async () => {
    refusing.set("/api/declarations/next", { status: 503 });

    const wrapper = await mountPage();
    await loadFailed(wrapper);

    expect(wrapper.get('[data-testid="declaration-error"]').text()).toContain(
      "Nie udało się wczytać wycinków do odczytania.",
    );
    expect(wrapper.find('[data-testid="declaration-retry"]').exists()).toBe(
      true,
    );
  });

  it("puts a stranger's answer the day turned down back in its field, with the server's reason in the failure line", async () => {
    const wrapper = await mountPage();
    await cropShown(wrapper);
    refusing.set("/api/declarations/a1/answer", {
      status: 429,
      message: REFUSED.noAccount,
    });

    await wrapper
      .get('[data-testid="declaration-date-input"]')
      .setValue("15.07.1979");
    await wrapper
      .get('[data-testid="declaration-task"] form')
      .trigger("submit");
    await vi.waitFor(() =>
      expect(wrapper.find("[data-snackbar]").exists()).toBe(true),
    );

    expect(wrapper.get("[data-snackbar]").text()).toBe(REFUSED.noAccount);
    const field = wrapper.get('[data-testid="declaration-date-input"]');
    expect((field.element as HTMLInputElement).value).toBe("15.07.1979");
    expect(
      wrapper.get('[data-testid="declaration-crop-date"]').attributes("src"),
    ).toBe("data:image/png;base64,a1");
    // Long enough to read two sentences: 70 ms a character, not the 5 s
    // the page's own one-line failure gets.
    expect(
      Number(wrapper.get("[data-snackbar]").attributes("data-timeout")),
    ).toBe(REFUSED.noAccount.length * 70);
  });

  // Moved now, the readings would never vote: they wait under the id for a
  // signed-in visit after the address is confirmed.
  it("says why the server turned a claim down, and keeps the reader id for a later visit", async () => {
    currentUser.value = READER;
    failing.set(
      "/api/declarations/claim",
      await failedWith(403, REFUSED.claimNotConfirmed),
    );

    const wrapper = await mountPage();
    await cropShown(wrapper);

    expect(world.asked).toEqual([CLAIM, ACCOUNT_QUEUE]);
    expect(wrapper.get("[data-snackbar]").text()).toBe(
      REFUSED.claimNotConfirmed,
    );
    expect(window.localStorage.getItem(READER_KEY)).toBe("reader-1");
  });

  // The id is made with the first ask for crops, answered or not. The server
  // turns a claim down only where there are readings to move, and answers 0
  // for a browser that only looked: a line saying its readings will move
  // would be untrue.
  it("says nothing of readings to move for a browser that only looked, signed in with an address nobody confirmed, and lets the id go", async () => {
    const wrapper = await mountPage();
    await cropShown(wrapper);
    expect(world.asked).toEqual([
      {
        url: "/api/declarations/next",
        method: "GET",
        token: false,
        readerId: "reader-1",
      },
    ]);

    world.claimAnswer = Promise.resolve({ claimed: 0 });
    currentUser.value = READER;
    await vi.waitFor(() => expect(world.asked).toHaveLength(3));
    await cropShown(wrapper);
    await flushPromises();

    expect(world.asked.slice(1)).toEqual([CLAIM, ACCOUNT_QUEUE]);
    expect(wrapper.find("[data-snackbar]").exists()).toBe(false);
    expect(window.localStorage.getItem(READER_KEY)).toBeNull();
  });
});

/** Signing in from the tally keeps the page: a crop that came back with what a stranger typed into it is
 * the account's to send, and leaving for /login would take it with the
 * page. */
describe("/oswiadczenia, signed in from its tally", () => {
  beforeEach(() => {
    // A reading before, so the tally and its „Zaloguj się” are there.
    world.strangerMine = { today: 1, total: 1 };
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  it("opens the sign-in on the page from the tally, and goes nowhere", async () => {
    const wrapper = await mountPage();
    await cropShown(wrapper);
    const router = useRouter();
    const before = router.currentRoute.value.fullPath;
    const login = wrapper.get('[data-testid="declaration-tally-login"]');
    // A button that opens a dialog, not a link somewhere else.
    expect(login.element.tagName).toBe("BUTTON");
    expect(wrapper.find("[data-sign-in]").exists()).toBe(false);

    await login.trigger("click");
    await flushPromises();

    expect(wrapper.get("[data-sign-in]").attributes("data-sign-in")).toBe(
      "login",
    );
    expect(router.currentRoute.value.fullPath).toBe(before);
  });

  it("keeps the crop that came back with what a stranger typed first through the sign-in, and lets their line go", async () => {
    const wrapper = await mountPage();
    await cropShown(wrapper);
    refusing.set("/api/declarations/a1/answer", {
      status: 429,
      message: REFUSED.noAccount,
    });
    await wrapper
      .get('[data-testid="declaration-date-input"]')
      .setValue("15.07.1979");
    await wrapper
      .get('[data-testid="declaration-task"] form')
      .trigger("submit");
    await vi.waitFor(() =>
      expect(wrapper.find("[data-snackbar]").text()).toBe(REFUSED.noAccount),
    );

    await wrapper
      .get('[data-testid="declaration-tally-login"]')
      .trigger("click");
    await flushPromises();
    expect(wrapper.get("[data-sign-in]").attributes("data-sign-in")).toBe(
      "login",
    );
    // Signed in, in the dialog.
    currentUser.value = READER;
    await vi.waitFor(() =>
      expect(world.asked.filter((request) => request.token)).toEqual([
        CLAIM,
        ACCOUNT_QUEUE,
      ]),
    );
    await cropShown(wrapper);
    await flushPromises();

    // The account's queue, with the crop the stranger typed into first and
    // the date still in its field, to send as the account's.
    expect(
      wrapper.get('[data-testid="declaration-crop-date"]').attributes("src"),
    ).toBe("data:image/png;base64,a1");
    expect(
      (
        wrapper.get('[data-testid="declaration-date-input"]')
          .element as HTMLInputElement
      ).value,
    ).toBe("15.07.1979");
    expect(tallyRows(wrapper)[0]).toBe("Sprawdzono 2");
    // „Zaloguj się albo załóż konto” said to a reader who just did.
    expect(wrapper.find("[data-snackbar]").exists()).toBe(false);
    expect(wrapper.find('[data-testid="declaration-login"]').exists()).toBe(
      false,
    );
  });

  it("says only why the claim was turned down once the stranger has signed in", async () => {
    const wrapper = await mountPage();
    await cropShown(wrapper);
    refusing.set("/api/declarations/a1/answer", {
      status: 429,
      message: REFUSED.noAccount,
    });
    await wrapper
      .get('[data-testid="declaration-date-input"]')
      .setValue("15.07.1979");
    await wrapper
      .get('[data-testid="declaration-task"] form')
      .trigger("submit");
    await vi.waitFor(() =>
      expect(wrapper.find("[data-snackbar]").text()).toBe(REFUSED.noAccount),
    );
    failing.set(
      "/api/declarations/claim",
      await failedWith(403, REFUSED.claimNotConfirmed),
    );

    currentUser.value = READER;
    await vi.waitFor(() =>
      expect(world.asked.filter((request) => request.token)).toEqual([
        CLAIM,
        ACCOUNT_QUEUE,
      ]),
    );
    await cropShown(wrapper);
    await flushPromises();

    expect(wrapper.get("[data-snackbar]").text()).toBe(
      REFUSED.claimNotConfirmed,
    );
  });

  // The dialog has no activator of its own to give focus back to: left
  // alone, focus falls to the page's body, where a reader on a keyboard has
  // to find their way back to the work from the top of the page.
  it("gives focus back to the button that opened the sign-in when it is closed without one", async () => {
    const wrapper = await mountPage({ attached: true });
    await cropShown(wrapper);
    const signup = wrapper.get('[data-testid="declaration-tally-login"]');
    (signup.element as HTMLElement).focus();

    await signup.trigger("click");
    await flushPromises();
    expect(document.activeElement?.closest("[data-sign-in]")).not.toBeNull();
    wrapper.findComponent(SignInStub).vm.$emit("update:modelValue", false);
    await flushPromises();

    expect(document.activeElement).toBe(signup.element);
  });

  it("puts the caret where the typed answer waits once the reader has signed in and the dialog closes", async () => {
    const wrapper = await mountPage({ attached: true });
    await cropShown(wrapper);
    refusing.set("/api/declarations/a1/answer", {
      status: 429,
      message: REFUSED.noAccount,
    });
    await wrapper
      .get('[data-testid="declaration-date-input"]')
      .setValue("15.07.1979");
    await wrapper
      .get('[data-testid="declaration-task"] form')
      .trigger("submit");
    await vi.waitFor(() =>
      expect(wrapper.find("[data-snackbar]").exists()).toBe(true),
    );
    const login = wrapper.get('[data-testid="declaration-tally-login"]');
    (login.element as HTMLElement).focus();
    await login.trigger("click");
    await flushPromises();

    // Signed in, in the dialog, which shuts once it is done.
    currentUser.value = READER;
    await vi.waitFor(() =>
      expect(world.asked.filter((request) => request.token)).toEqual([
        CLAIM,
        ACCOUNT_QUEUE,
      ]),
    );
    await cropShown(wrapper);
    const scrolled = vi.spyOn(Element.prototype, "scrollIntoView");
    // The real dialog holds focus in itself while it is open (Vuetify's
    // focus trap): the card that came back with the account's queue cannot
    // take it before the dialog shuts.
    (wrapper.get("[data-sign-in] input").element as HTMLElement).focus();
    wrapper.findComponent(SignInStub).vm.$emit("update:modelValue", false);
    await flushPromises();

    const date = wrapper.get('[data-testid="declaration-date-input"]');
    expect((date.element as HTMLInputElement).value).toBe("15.07.1979");
    expect(document.activeElement).toBe(date.element);
    // In the middle of the window, not at its edge under the app bar.
    expect(scrolled.mock.contexts).toEqual([date.element]);
    expect(scrolled).toHaveBeenCalledWith({ block: "center" });
  });

  // A phone's keyboard would cover the crop of a reader who has not answered
  // yet (`autofocus`): the crop comes back into the window, without the
  // caret.
  it("brings a phone back to the crop after a sign-in, without the caret, where the reader has not answered yet", async () => {
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: query === "(pointer: coarse)",
      media: query,
      onchange: null,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => false,
    }));
    const wrapper = await mountPage({ attached: true });
    await cropShown(wrapper);
    const login = wrapper.get('[data-testid="declaration-tally-login"]');
    (login.element as HTMLElement).focus();
    await login.trigger("click");
    await flushPromises();

    currentUser.value = READER;
    await vi.waitFor(() =>
      expect(world.asked.filter((request) => request.token)).toEqual([
        CLAIM,
        ACCOUNT_QUEUE,
      ]),
    );
    await cropShown(wrapper);
    const scrolled = vi.spyOn(Element.prototype, "scrollIntoView");
    (wrapper.get("[data-sign-in] input").element as HTMLElement).focus();
    wrapper.findComponent(SignInStub).vm.$emit("update:modelValue", false);
    await flushPromises();

    const date = wrapper.get('[data-testid="declaration-date-input"]').element;
    expect(scrolled.mock.contexts).toEqual([date]);
    expect(scrolled).toHaveBeenCalledWith({ block: "center" });
    expect(document.activeElement).not.toBe(date);
  });

  // An address nobody confirmed reads from the same room for the day as the
  // stranger did, so where that turned the stranger down, it turns the
  // account's queue down too: no date field to go back to.
  it("gives „Spróbuj ponownie” focus once the dialog closes, where the account's queue was turned down", async () => {
    const wrapper = await mountPage({ attached: true });
    await cropShown(wrapper);
    await strangerTurnedDown(wrapper);
    failing.set(
      "/api/declarations/next",
      await failedWith(429, REFUSED.notConfirmed),
    );
    const login = wrapper.get('[data-testid="declaration-tally-login"]');
    (login.element as HTMLElement).focus();
    await login.trigger("click");
    await flushPromises();

    currentUser.value = READER;
    await loadFailed(wrapper);
    const scrolled = vi.spyOn(Element.prototype, "scrollIntoView");
    (wrapper.get("[data-sign-in] input").element as HTMLElement).focus();
    wrapper.findComponent(SignInStub).vm.$emit("update:modelValue", false);
    await flushPromises();

    expect(document.activeElement).toBe(
      wrapper.get('[data-testid="declaration-retry"]').element,
    );
    // The alert in the middle of the window: the banner went with the
    // sign-in, and the page left a phone at its foot.
    expect(scrolled.mock.contexts).toEqual([
      wrapper.get('[data-testid="declaration-error"]').element,
    ]);
    expect(scrolled).toHaveBeenCalledWith({ block: "center" });
  });

  it("gives the work focus once the account's queue has answered, where the dialog closed first", async () => {
    const wrapper = await mountPage({ attached: true });
    await cropShown(wrapper);
    await strangerTurnedDown(wrapper);
    failing.set(
      "/api/declarations/next",
      await failedWith(429, REFUSED.notConfirmed),
    );
    const login = wrapper.get('[data-testid="declaration-tally-login"]');
    (login.element as HTMLElement).focus();
    await login.trigger("click");
    await flushPromises();

    // The claim, and the queue after it, still on their way as the dialog
    // shuts.
    const landClaim = holdClaim();
    currentUser.value = READER;
    await flushPromises();
    (wrapper.get("[data-sign-in] input").element as HTMLElement).focus();
    wrapper.findComponent(SignInStub).vm.$emit("update:modelValue", false);
    await flushPromises();
    expect(wrapper.find('[data-testid="declaration-retry"]').exists()).toBe(
      false,
    );

    const scrolled = vi.spyOn(Element.prototype, "scrollIntoView");
    landClaim();
    await loadFailed(wrapper);
    await flushPromises();

    expect(document.activeElement).toBe(
      wrapper.get('[data-testid="declaration-retry"]').element,
    );
    expect(scrolled.mock.contexts).toEqual([
      wrapper.get('[data-testid="declaration-error"]').element,
    ]);
  });
});

/** Every crop is fetched in the browser, with the reader's token or this
 * browser's reader id: the server has neither, and a request it sent would
 * only be turned down (401) and logged as a failure, on every visit. */
describe("/oswiadczenia on the server", () => {
  it.each([
    ["nobody", null],
    ["a reader", READER],
  ])(
    "asks for no crops and claims nothing while it renders the page for %s",
    async (_, reader) => {
      currentUser.value = reader;

      const html = await renderedOnServer();
      await flushPromises();
      await new Promise((resolve) => setTimeout(resolve, 50));

      expect(html).toContain("Odczytaj datę urodzenia");
      expect(world.asked).toEqual([]);
    },
  );
});

/** A private window can refuse storage outright. The page still says why a
 * claim was turned down only once, for as long as it is open.
 *
 * Last in the file: the note lives in the module, as it does in the page. */
describe("/oswiadczenia in a browser that refuses storage", () => {
  const refuse = () => {
    throw new DOMException("The operation is insecure.", "SecurityError");
  };
  const refusing = {
    length: 0,
    key: refuse,
    clear: refuse,
    getItem: refuse,
    setItem: refuse,
    removeItem: refuse,
  } satisfies Storage;

  beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("says why a claim was turned down once while the page is open", async () => {
    currentUser.value = READER;
    failing.set(
      "/api/declarations/claim",
      await failedWith(403, REFUSED.claimNotConfirmed),
    );
    vi.stubGlobal("sessionStorage", refusing);

    const first = await mountPage();
    await cropShown(first);
    expect(first.get("[data-snackbar]").text()).toBe(REFUSED.claimNotConfirmed);
    first.unmount();
    mounted.splice(0);

    const next = await mountPage();
    await cropShown(next);
    await flushPromises();

    expect(next.find("[data-snackbar]").exists()).toBe(false);
  });
});

describe("/oswiadczenia, a click that leaves focus on nothing (WebKit, Firefox on macOS)", () => {
  beforeEach(() => {
    // A reading before, so the tally and its „Zaloguj się” are there.
    world.strangerMine = { today: 1, total: 1 };
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  it("brings the work back after a sign-in when the banner's button never took focus", async () => {
    const wrapper = await mountPage({ attached: true });
    await cropShown(wrapper);
    await strangerTurnedDown(wrapper);
    // WebKit blurs what had focus when a button is clicked and focuses
    // nothing: buttons are not mouse-focusable on Apple platforms.
    (document.activeElement as HTMLElement | null)?.blur();
    expect(document.activeElement).toBe(document.body);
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
    const scrolled = vi.spyOn(Element.prototype, "scrollIntoView");
    (wrapper.get("[data-sign-in] input").element as HTMLElement).focus();
    wrapper.findComponent(SignInStub).vm.$emit("update:modelValue", false);
    await flushPromises();

    const date = wrapper.get('[data-testid="declaration-date-input"]');
    expect(scrolled.mock.contexts).toEqual([date.element]);
    expect(document.activeElement).toBe(date.element);
  });
});
