import { describe, it, expect, vi, beforeEach } from "vitest";
import { mountSuspended } from "@nuxt/test-utils/runtime";
import { ref } from "vue";
import RequestForm from "../../app/components/rodo/RequestForm.vue";
import { anonymousRequest, authRequest } from "~/composables/auth";

vi.mock("~/composables/auth", () => ({
  useAuthState: vi.fn(() => ({ user: ref(null) })),
  authRequest: vi.fn(),
  anonymousRequest: vi.fn(() =>
    Promise.resolve({ id: "req-1", dueAt: "2026-12-17" }),
  ),
}));

const person = {
  id: "node-1",
  name: "Jan Kowalski",
  url: "/osoba/jan-kowalski-node-1",
};

type Wrapper = Awaited<ReturnType<typeof mountSuspended>>;

const settle = () => new Promise((r) => setTimeout(r, 0));

async function pick(wrapper: Wrapper, index: number) {
  await wrapper.findAll("[data-rodo-types] .v-chip")[index]!.trigger("click");
}

const submit = (wrapper: Wrapper) =>
  wrapper.find("[data-rodo-submit]").element as HTMLButtonElement;

/** What reached the server, as `submitFeedback` sent it. */
const sent = () =>
  (anonymousRequest as ReturnType<typeof vi.fn>).mock.calls[0]?.[1]?.body;

describe("RodoRequestForm", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("sends a request about the page it came from, without the account", async () => {
    const wrapper = await mountSuspended(RequestForm, { props: { person } });

    expect(submit(wrapper).disabled).toBe(true);
    await pick(wrapper, 1);
    await wrapper
      .find("[data-rodo-message] textarea:not(.v-textarea__sizer)")
      .setValue("Nie jestem członkiem tej partii.");
    expect(submit(wrapper).disabled).toBe(true);
    await wrapper.find("[data-rodo-contact] input").setValue("jan@example.pl");
    expect(submit(wrapper).disabled).toBe(false);

    await wrapper.find("form").trigger("submit");
    await settle();

    expect(authRequest).not.toHaveBeenCalled();
    expect(sent()).toEqual({
      kind: "gdpr",
      message: "Nie jestem członkiem tej partii.",
      contact: "jan@example.pl",
      request: { type: "objection" },
      context: {
        route: "/osoba/jan-kowalski-node-1",
        nodeId: "node-1",
        pageTitle: "Jan Kowalski",
      },
    });
    // The person is told the date the answer is due by.
    expect(wrapper.find("[data-rodo-sent]").text()).toContain(
      "17 grudnia 2026",
    );
  });

  it("asks who the request is about when it came from no page", async () => {
    const wrapper = await mountSuspended(RequestForm);

    await pick(wrapper, 0);
    await wrapper
      .find("[data-rodo-message] textarea:not(.v-textarea__sizer)")
      .setValue("Stanowisko należy do innej osoby.");
    await wrapper.find("[data-rodo-contact] input").setValue("anna@example.pl");
    expect(submit(wrapper).disabled).toBe(true);
    await wrapper.find("[data-rodo-subject] input").setValue("  Anna Nowak ");
    expect(submit(wrapper).disabled).toBe(false);

    await wrapper.find("form").trigger("submit");
    await settle();

    expect(sent()).toMatchObject({
      request: { type: "correction", subject: "Anna Nowak" },
      context: { route: "/rodo" },
    });
  });

  it("lets a request for a copy go without a message", async () => {
    const wrapper = await mountSuspended(RequestForm, { props: { person } });

    await pick(wrapper, 3);
    await wrapper.find("[data-rodo-contact] input").setValue("jan@example.pl");

    expect(submit(wrapper).disabled).toBe(false);
  });

  it("does not take a string without an at sign for an address", async () => {
    const wrapper = await mountSuspended(RequestForm, { props: { person } });

    await pick(wrapper, 2);
    await wrapper
      .find("[data-rodo-message] textarea:not(.v-textarea__sizer)")
      .setValue("Proszę usunąć datę urodzenia.");
    await wrapper.find("[data-rodo-contact] input").setValue("jan kowalski");

    expect(submit(wrapper).disabled).toBe(true);
  });
});
