import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { nextTick, ref } from "vue";
import { flushPromises } from "@vue/test-utils";
import { mountSuspended } from "@nuxt/test-utils/runtime";
import { onAuthStateChanged, type User } from "firebase/auth";
import LoginPage from "../../app/pages/login.vue";
import {
  useSignInMethod,
  type SignInMethod,
} from "../../app/composables/signInMethod";

/** Whether the newsletter question is due: not known until the account's
 * document is read. */
const due = ref<boolean>();
vi.mock("../../app/composables/newsletter", () => ({
  useNewsletterQuestion: () => ({ due }),
}));

const GREETING = "Wróć do przeglądania";

const reader = (over: Partial<User> = {}) =>
  ({
    uid: "anna",
    email: "anna@example.com",
    emailVerified: true,
    metadata: {
      creationTime: "2026-01-01T10:00:00Z",
      lastSignInTime: "2026-12-31T10:00:00Z",
    },
    ...over,
  }) as User;

let push: ReturnType<typeof vi.fn>;
const mounted: { unmount: () => void }[] = [];

beforeEach(() => {
  due.value = undefined;
  vi.mocked(onAuthStateChanged).mockReset();
  push = vi.fn().mockResolvedValue(undefined);
  vi.spyOn(useRouter(), "push").mockImplementation(push as never);
});

afterEach(() => {
  for (const wrapper of mounted.splice(0)) wrapper.unmount();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

/** The page, opened by somebody signed out or, with `already`, signed in. */
async function open(already: User | null = null) {
  const wrapper = await mountSuspended(LoginPage, {
    route: { path: "/", query: { redirect: "/o-nas" } },
    global: { stubs: { FormLoginForm: true, MailNewsletterQuestion: true } },
  });
  mounted.push(wrapper);
  const tell = vi.mocked(onAuthStateChanged).mock.calls.at(-1)![1] as (
    user: User | null,
  ) => void;
  tell(already);
  await nextTick();
  push.mockClear();
  return {
    wrapper,
    /** What the form and Firebase do on a sign-in. */
    async signIn(user: User, method: SignInMethod = "email-login") {
      useSignInMethod().value = method;
      tell(user);
      await flushPromises();
    },
  };
}

describe("signing in on /login", () => {
  it("goes on at once, with no greeting, once nothing is left to ask", async () => {
    const { wrapper, signIn } = await open();
    await signIn(reader());
    expect(push).not.toHaveBeenCalled();
    expect(wrapper.find("[aria-label=Logowanie]").exists()).toBe(true);

    due.value = false;
    await flushPromises();
    expect(push).toHaveBeenCalledExactlyOnceWith("/o-nas");
    expect(wrapper.text()).not.toContain(GREETING);
  });

  it("goes on at once after signing in with Google too", async () => {
    due.value = false;
    const { signIn } = await open();
    await signIn(reader(), "google");
    expect(push).toHaveBeenCalledExactlyOnceWith("/o-nas");
  });

  it("asks about the newsletter first, and greets with the answer", async () => {
    const { wrapper, signIn } = await open();
    await signIn(reader());
    due.value = true;
    await flushPromises();
    expect(push).not.toHaveBeenCalled();

    due.value = false;
    wrapper
      .getComponent({ name: "MailNewsletterQuestion" })
      .vm.$emit("answered", { note: "Zapisano." });
    await flushPromises();
    expect(wrapper.text()).toContain("Zapisano.");
    expect(wrapper.text()).toContain(`${GREETING} (5)`);
    expect(push).not.toHaveBeenCalled();
  });

  it("greets somebody whose address is not confirmed, who can have the link again", async () => {
    due.value = false;
    const { wrapper, signIn } = await open();
    await signIn(reader({ emailVerified: false }));
    expect(wrapper.text()).toContain("Zweryfikuj swój adres email.");
    expect(wrapper.text()).toContain("Wyślij ponownie");
    expect(wrapper.text()).toContain(`${GREETING} (5)`);
    expect(push).not.toHaveBeenCalled();
  });

  it("greets a new account", async () => {
    due.value = false;
    const { wrapper, signIn } = await open();
    await signIn(reader(), "email-signup");
    expect(wrapper.text()).toContain(GREETING);
    expect(push).not.toHaveBeenCalled();
  });

  // They may have come to sign out, which the greeting offers.
  it("greets somebody who was signed in before they came", async () => {
    due.value = false;
    useSignInMethod().value = "email-login";
    const { wrapper } = await open(reader());
    await flushPromises();
    expect(wrapper.text()).toContain("Wyloguj się teraz");
    expect(push).not.toHaveBeenCalled();
  });

  it("falls back on the greeting when the next page does not open", async () => {
    due.value = false;
    const { wrapper, signIn } = await open();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    await signIn(reader());
    expect(push).toHaveBeenCalledOnce();
    expect(wrapper.text()).not.toContain(GREETING);

    vi.advanceTimersByTime(5000);
    await nextTick();
    expect(wrapper.text()).toContain(GREETING);
  });
});
