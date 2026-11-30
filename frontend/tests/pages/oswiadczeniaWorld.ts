/** The page, its endpoints and stubs that the oswiadczenia*.test.ts files share,
 * split by subject so that no file runs long. Each file mocks auth and vuefire
 * itself (vi.mock is hoisted per test file) onto oswiadczeniaState.ts. */
import { expect, vi, beforeEach, afterEach } from "vitest";
import { defineComponent, h, nextTick, onMounted, ref, watch } from "vue";
import { flushPromises, renderToString } from "@vue/test-utils";
import { mountSuspended, registerEndpoint } from "@nuxt/test-utils/runtime";
import OswiadczeniaPage from "../../app/pages/oswiadczenia/index.vue";
import { useSignInMethod } from "../../app/composables/signInMethod";
import { newsletterAnswerNote } from "../../shared/campaigns";
import { SEEDED_DECLARATION_PEOPLE } from "../../scripts/declarationPeople";
import type {
  DeclarationAnswerResult,
  DeclarationQueue,
  DeclarationTask,
} from "../../shared/declarations";
import { refuse, REFUSED, type Refusing } from "../serverRefusals";
import { currentUser, mockAuthRequest, READER } from "./oswiadczeniaState";

export { currentUser, mockAuthRequest, READER };

// Vuetify's tooltip behind the (i) observes its activator, and happy-dom
// ships no ResizeObserver.
global.ResizeObserver = class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

/** Where this browser keeps the id of its readings without an account. */
export const READER_KEY = "koryta:declaration-reader";

export const crop = (id: string): DeclarationTask => ({
  id,
  unit: "Testowice (gmina miejsko-wiejska)",
  office: "Rada gminy",
  declarationYear: 2019,
  documentUrl: `https://bip.gmina-testowa.example/oswiadczenie-${id}.pdf`,
  host: "bip.gmina-testowa.example",
  images: { date: `data:image/png;base64,${id}`, name: null },
  imageSize: { date: { width: 950, height: 105 }, name: null },
});

export const served = (
  ids: string[],
  mine: DeclarationQueue["mine"],
): DeclarationQueue => ({
  task: crop(ids[0]!),
  upcoming: ids.slice(1).map(crop),
  open: 40,
  settledCrops: 60,
  mine,
});

/** What reached the server, in order. Through `authRequest` a request
 * carries the reader's token; without an account it is a plain `$fetch`
 * with this browser's reader id, served below so the header is the one that
 * went out. */
export type Asked = {
  url: string;
  method: string;
  token: boolean;
  readerId: string | null;
  body?: unknown;
};

/** What the tests and the endpoints below change as they go. */
export const world = {
  /** What reached the server, in order (`Asked`). */
  asked: [] as Asked[],
  /** The claim's answer: at once, unless a test holds it back to see what
   * the page does while the claim is on its way. */
  claimAnswer: undefined as unknown as Promise<{ claimed: number }>,
  /** What a stranger has read before, as their queue says: nothing unless a
   * test that signs in from the tally gives them a reading, which is what
   * puts the tally and its „Zaloguj się” on the page. */
  strangerMine: { today: 0, total: 0 } as DeclarationQueue["mine"],
  /** Whether the dialog's newsletter step asks its question, as it does an
   * account that never answered it. */
  newsletterAsked: true,
};

/** Holds the claim's answer back; the returned function lets it land. */
export function holdClaim() {
  let land!: (answer: { claimed: number }) => void;
  world.claimAnswer = new Promise((resolve) => {
    land = resolve;
  });
  return () => land({ claimed: 2 });
}

/** How the endpoints below turn a reader without an account down, by path,
 * if a test says so (`refuse`, the server's own way): every request until
 * the test takes it back, as a day's limit holds. */
export const refusing = new Map<string, Refusing>();

/** What a signed-in reader's request fails with, by url, if a test says so:
 * an error `$fetch` failed with (`failedWith`). */
export const failing = new Map<string, unknown>();

// How far the declarations got, in people, which the line along the tally's
// bottom draws: 420 read, 90 waiting.
registerEndpoint("/api/declarations/people", () => ({
  people: SEEDED_DECLARATION_PEOPLE,
}));
registerEndpoint("/api/declarations/next", (event) => {
  world.asked.push({
    url: "/api/declarations/next",
    method: event.method,
    token: event.headers.has("authorization"),
    readerId: event.headers.get("x-reader-id"),
  });
  const refusal = refusing.get("/api/declarations/next");
  if (refusal) return refuse(event, refusal);
  return served(["a1", "a2", "a3"], world.strangerMine);
});
registerEndpoint("/api/declarations/a1/answer", {
  method: "POST",
  handler: (event) => {
    world.asked.push({
      url: "/api/declarations/a1/answer",
      method: event.method,
      token: event.headers.has("authorization"),
      readerId: event.headers.get("x-reader-id"),
    });
    const refusal = refusing.get("/api/declarations/a1/answer");
    if (refusal) return refuse(event, refusal);
    return {
      ...served(["a2", "a3"], { today: 1, total: 1 }),
      settled: false,
      answered: { id: "a1" },
    } satisfies DeclarationAnswerResult;
  },
});

/** Renders what the page tells its failure line, in place, with the
 * timeout it gives it: the real snackbar is an overlay teleported out of the
 * wrapper and closed on a timer. */
export const SnackbarStub = defineComponent({
  props: { modelValue: Boolean, timeout: { type: [Number, String] } },
  setup(props, { slots }) {
    return () =>
      props.modelValue
        ? h(
            "div",
            { "data-snackbar": "", "data-timeout": String(props.timeout) },
            slots.default?.(),
          )
        : null;
  },
});

/** Renders what the page tells its sign-in dialog, in place: open or not,
 * and on which form. The real one is an overlay over a form that signs in
 * with Firebase; what the page does once somebody has signed in is what
 * `currentUser` stands for here. Like the real one, it takes focus into
 * itself once open, so that closing it leaves focus nowhere. */
export const SignInStub = defineComponent({
  props: { modelValue: Boolean, form: String },
  emits: ["update:modelValue"],
  setup(props) {
    const email = ref<HTMLInputElement | null>(null);
    watch(
      () => props.modelValue,
      async (open) => {
        if (!open) return;
        await nextTick();
        email.value?.focus();
      },
    );
    return () =>
      props.modelValue
        ? h("div", { "data-sign-in": props.form ?? "" }, [
            h("input", { ref: email }),
          ])
        : null;
  },
});

/** Where the page notes, for the tab's life, that it has said why a claim
 * was turned down. */
export const CLAIM_REFUSED_KEY = "koryta:declaration-claim-refused";

beforeEach(() => {
  world.asked = [];
  world.strangerMine = { today: 0, total: 0 };
  refusing.clear();
  failing.clear();
  currentUser.value = null;
  world.newsletterAsked = true;
  world.claimAnswer = Promise.resolve({ claimed: 2 });
  window.localStorage.setItem(READER_KEY, "reader-1");
  window.sessionStorage.removeItem(CLAIM_REFUSED_KEY);
  mockAuthRequest.mockReset();
  mockAuthRequest.mockImplementation(
    async (url: string, options: { method: string; body?: unknown }) => {
      world.asked.push({
        url,
        method: options.method,
        token: true,
        readerId: null,
        ...(options.body === undefined ? {} : { body: options.body }),
      });
      if (failing.has(url)) throw failing.get(url);
      if (url === "/api/declarations/claim") return world.claimAnswer;
      // The account's own queue, with the two readings it just claimed.
      return served(["b1", "b2", "b3"], { today: 2, total: 2 });
    },
  );
});

export const mounted: { unmount: () => void }[] = [];

// A page left mounted would go on watching the reader, and claim and ask in
// the next test's name.
afterEach(() => {
  for (const wrapper of mounted.splice(0)) wrapper.unmount();
  window.localStorage.removeItem(READER_KEY);
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

/** An account made a moment ago with an e-mail address, which nobody has
 * confirmed yet: what the registration form, which takes only e-mail, makes. */
export const NEW_ACCOUNT = {
  uid: "nowe-konto",
  metadata: {},
  email: "nowe.konto@example.com",
  emailVerified: false,
};

/** Renders the dialog's content in place while it is open: the real one is
 * an overlay teleported out of the wrapper. */
export const DialogStub = defineComponent({
  props: { modelValue: Boolean },
  setup(props, { slots }) {
    return () =>
      props.modelValue
        ? h("div", { "data-dialog": "" }, slots.default?.())
        : null;
  },
});

/** The registration form: one button that makes `NEW_ACCOUNT` and signs it
 * in, as `register()` does once Firebase has made the account. */
export const SignUpFormStub = defineComponent({
  props: { isLogin: Boolean },
  emits: ["success"],
  setup(props, { emit }) {
    const method = useSignInMethod();
    return () =>
      h(
        "button",
        {
          type: "button",
          "data-sign-up": props.isLogin ? "login" : "signup",
          onClick: () => {
            method.value = "email-signup";
            currentUser.value = NEW_ACCOUNT;
            emit("success");
          },
        },
        "Stwórz konto",
      );
  },
});

/** The dialog's newsletter step (MailNewsletterSignInStep): the question,
 * whose „Nie, dziękuję” closes the dialog with the answer's note; or, not
 * asked, the note that the confirmation link went out, at once. */
export const NewsletterStepStub = defineComponent({
  props: { signedUp: Boolean },
  emits: ["done"],
  setup(_, { emit }) {
    onMounted(() => {
      if (world.newsletterAsked) return;
      emit(
        "done",
        `Konto założone. Link potwierdzający wysłaliśmy na ${NEW_ACCOUNT.email}.`,
      );
    });
    return () =>
      world.newsletterAsked
        ? h("section", { "data-newsletter-question": "" }, [
            h(
              "button",
              {
                type: "button",
                "data-newsletter-no": "",
                onClick: () =>
                  emit(
                    "done",
                    newsletterAnswerNote({
                      yes: false,
                      awaitingConfirmation: false,
                      email: NEW_ACCOUNT.email,
                    }),
                  ),
              },
              "Nie, dziękuję",
            ),
          ])
        : h("div");
  },
});

/** The real sign-in dialog, its overlay, form and newsletter step stubbed:
 * what is under test is what it shows, and when, beside the page's line. */
export const REAL_SIGN_IN = {
  VSnackbar: SnackbarStub,
  VDialog: DialogStub,
  FormLoginForm: SignUpFormStub,
  MailNewsletterSignInStep: NewsletterStepStub,
};

/** `attached` puts the page in the document, which is where an element can
 * take focus. `realSignIn` mounts the real sign-in dialog (`REAL_SIGN_IN`)
 * in place of `SignInStub`. */
export const mountPage = async ({
  attached = false,
  realSignIn = false,
} = {}) => {
  const wrapper = await mountSuspended(OswiadczeniaPage, {
    global: {
      stubs: realSignIn
        ? REAL_SIGN_IN
        : { VSnackbar: SnackbarStub, DialogLogin: SignInStub },
    },
    ...(attached ? { attachTo: document.body } : {}),
  });
  mounted.push(wrapper);
  return wrapper;
};

/** Until a crop is on the card: `<ClientOnly>` draws the work once mounted,
 * and the crops arrive after. */
export const cropShown = (wrapper: Awaited<ReturnType<typeof mountPage>>) =>
  vi.waitFor(() =>
    expect(wrapper.find('[data-testid="declaration-task"]').exists()).toBe(
      true,
    ),
  );

/** The tally's two lines, label and figure, as a reader reads them. */
export const tallyRows = (wrapper: Awaited<ReturnType<typeof mountPage>>) =>
  wrapper
    .findAll("[data-tally-row]")
    .map((row) =>
      `${row.get("dt").text()} ${row.get("dd").text()}`.replace(/\s+/g, " "),
    );

export const CLAIM = {
  url: "/api/declarations/claim",
  method: "POST",
  token: true,
  readerId: null,
  body: { readerId: "reader-1" },
};
export const ACCOUNT_QUEUE = {
  url: "/api/declarations/next",
  method: "GET",
  token: true,
  readerId: null,
};

/** A phone: a finger for a pointer and, unless told otherwise, the page's
 * phone layout, where the tally's reason to sign in waits behind its „?”. */
export function onAPhone({ phoneLayout = true } = {}) {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches:
      query === "(pointer: coarse)" ||
      (phoneLayout && query === "(max-width: 599.98px)"),
    media: query,
    onchange: null,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
  }));
}

/** Where this browser notes that its reader without an account has seen the
 * reason to sign in. */
export const TALLY_INFO_SEEN_KEY = "koryta:declaration-tally-info-seen";

/** Until the page says the queue could not load. */
export const loadFailed = (wrapper: Awaited<ReturnType<typeof mountPage>>) =>
  vi.waitFor(() =>
    expect(wrapper.find('[data-testid="declaration-error"]').exists()).toBe(
      true,
    ),
  );

export type Mounted = Awaited<ReturnType<typeof mountPage>>;

/** Every snackbar on screen, the page's and a sign-in dialog's, by what it
 * says. */
export const snackbars = (wrapper: Pick<Mounted, "findAll">) =>
  wrapper.findAll("[data-snackbar]").map((bar) => bar.text());

/** Lets the sign-in dialog's note go, as Vuetify does once its 6 s are up. */
export async function noteGoes(wrapper: Pick<Mounted, "findAllComponents">) {
  const note = wrapper
    .findAllComponents(SnackbarStub)
    .find((bar) => "data-login-snackbar" in bar.vm.$attrs);
  if (!note) throw new Error("no sign-in dialog in this wrapper");
  note.vm.$emit("update:modelValue", false);
  await flushPromises();
}

/** A stranger's answer the day turned down for want of an account: the crop
 * back first with 15.07.1979 in its field, and the server's reason in the
 * failure line. */
export async function strangerTurnedDown(wrapper: Mounted) {
  refusing.set("/api/declarations/a1/answer", {
    status: 429,
    message: REFUSED.noAccount,
  });
  await wrapper
    .get('[data-testid="declaration-date-input"]')
    .setValue("15.07.1979");
  await wrapper.get('[data-testid="declaration-task"] form').trigger("submit");
  await vi.waitFor(() =>
    expect(snackbars(wrapper)).toEqual([REFUSED.noAccount]),
  );
}

/** Signs up in the open dialog: over to its registration form by its own
 * link (the tally's button opens it on the sign-in), then the form. Waits
 * for what the dialog does next: ask the newsletter question, or close with
 * its note. It waits half a second for Firebase before either. */
export async function signUp(
  wrapper: Pick<Mounted, "get" | "find" | "findAll">,
) {
  if (wrapper.find('[data-sign-up="login"]').exists()) {
    const toRegister = wrapper
      .findAll("[data-dialog] a")
      .find((link) => link.text().includes("Zarejestruj się"));
    await toRegister!.trigger("click");
  }
  await wrapper.get('[data-sign-up="signup"]').trigger("click");
  await vi.waitFor(
    () =>
      expect(
        wrapper
          .find("[data-newsletter-question], [data-login-snackbar]")
          .exists(),
      ).toBe(true),
    { timeout: 3000 },
  );
}

export const typed = (wrapper: Mounted) =>
  (
    wrapper.get('[data-testid="declaration-date-input"]')
      .element as HTMLInputElement
  ).value;

/** What the dialog closes with after „Nie, dziękuję”. */
export const SAID_NO = newsletterAnswerNote({
  yes: false,
  awaitingConfirmation: false,
  email: NEW_ACCOUNT.email,
});
/** What it closes with when it asks nothing of a new account. */
export const LINK_SENT = `Konto założone. Link potwierdzający wysłaliśmy na ${NEW_ACCOUNT.email}.`;

/** The page as the server renders it: its setup and its template run, and
 * nothing that waits for the page to be mounted, which only a browser does.
 * The app's components, directives and what it provides are the test
 * environment's Nuxt app's, as `mountSuspended` hands them to a mount. */
export async function renderedOnServer() {
  const { vueApp } = useNuxtApp();
  return await renderToString(OswiadczeniaPage, {
    global: {
      provide: vueApp._context.provides,
      components: vueApp._context.components,
      directives: vueApp._context.directives,
      stubs: { VSnackbar: SnackbarStub, DialogLogin: SignInStub },
    },
  });
}
