import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { mountSuspended } from "@nuxt/test-utils/runtime";
import OrderRowSummary from "../../app/components/feedback/OrderRowSummary.vue";
import type { Feedback } from "../../shared/model";

const request = (fields: Partial<Feedback> = {}): Feedback => ({
  id: "req-1",
  kind: "gdpr",
  message: "Proszę poprawić stanowisko.",
  contact: "anna@example.pl",
  context: { route: "/rodo" },
  request: { type: "correction", subject: "Anna Nowak, Zarząd Dróg" },
  createdAt: "2026-10-21T10:00:00.000Z",
  dueAt: "2026-11-21",
  adminStatus: "new",
  ...fields,
});

const mount = (item: Feedback) =>
  mountSuspended(OrderRowSummary, { props: { item } });

describe("FeedbackOrderRowSummary on a request from /rodo", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-17T10:00:00Z"));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("puts the deadline on the line, red within a week", async () => {
    const tag = (await mount(request())).find("[data-gdpr-due-tag]");

    expect(tag.text()).toBe("do 21.11");
    expect(tag.classes()).toContain("bg-surface-danger");
  });

  it("keeps a deadline further off quiet", async () => {
    const tag = (await mount(request({ dueAt: "2026-12-15" }))).find(
      "[data-gdpr-due-tag]",
    );

    expect(tag.text()).toBe("do 15.12");
    expect(tag.classes()).toContain("bg-surface-muted");
  });

  it("says when the deadline has passed", async () => {
    const tag = (await mount(request({ dueAt: "2026-11-13" }))).find(
      "[data-gdpr-due-tag]",
    );

    expect(tag.text()).toBe("po terminie");
  });

  it("drops the deadline once the request is settled", async () => {
    const wrapper = await mount(request({ adminStatus: "resolved" }));

    expect(wrapper.find("[data-gdpr-due-tag]").exists()).toBe(false);
  });

  it("names the person a request names in words, not /rodo", async () => {
    const wrapper = await mount(request());

    expect(wrapper.find(".fb-where").text()).toBe("Anna Nowak, Zarząd Dróg");
  });
});
