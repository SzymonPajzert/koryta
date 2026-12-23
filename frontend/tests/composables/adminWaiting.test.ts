import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { clearNuxtState } from "#imports";
import { useAdminWaiting, waitingWords } from "~/composables/adminWaiting";
import type { AdminWaiting } from "~~/server/api/admin/waiting.get";

const { mockAuthRequest } = vi.hoisted(() => ({ mockAuthRequest: vi.fn() }));

vi.mock("~/composables/auth", () => ({ authRequest: mockAuthRequest }));

const counts = (proposals: number, reports = 0): AdminWaiting => ({
  proposals,
  reports,
  decisions: null,
});
const somebody = {
  uid: "reader",
  proposals: 2,
  reports: 0,
  since: "2026-10-01T10:00:00.000Z",
  trusted: false,
};

/** An answer that comes when the test says so. */
function later() {
  let answer!: (value: AdminWaiting) => void;
  mockAuthRequest.mockReturnValueOnce(
    new Promise<AdminWaiting>((resolve) => (answer = resolve)),
  );
  return answer;
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  clearNuxtState([
    "admin-waiting",
    "admin-waiting-asked",
    "admin-waiting-failed",
  ]);
});

afterEach(() => {
  vi.useRealTimers();
});

describe("useAdminWaiting", () => {
  it("counts what others sent, without the owner's open decisions", async () => {
    mockAuthRequest.mockResolvedValue({ ...counts(187, 48), decisions: 248 });
    const { load, total, words } = useAdminWaiting();

    await load("me");

    expect(total.value).toBe(235);
    expect(words.value).toEqual({
      panel: ["187 propozycji", "48 zgłoszeń"],
      tasks: "248 decyzji",
    });
  });

  it("asks from page to page at most once a minute", async () => {
    mockAuthRequest.mockResolvedValue(counts(3));
    const { load, total } = useAdminWaiting();

    await load("me");
    vi.advanceTimersByTime(59_000);
    await load("me");
    expect(mockAuthRequest).toHaveBeenCalledOnce();
    expect(mockAuthRequest).toHaveBeenCalledWith("/api/admin/waiting", {
      method: "GET",
      query: { people: false },
    });

    vi.advanceTimersByTime(1000);
    mockAuthRequest.mockResolvedValue(counts(1));
    await load("me");
    expect(mockAuthRequest).toHaveBeenCalledTimes(2);
    expect(total.value).toBe(1);
  });

  it("asks for the people on every visit, and keeps them past the bar's answer", async () => {
    mockAuthRequest.mockResolvedValue({ ...counts(2), people: [somebody] });
    const { load, waiting } = useAdminWaiting();

    await load("me", { people: true });
    await load("me", { people: true });
    expect(mockAuthRequest).toHaveBeenCalledTimes(2);

    vi.advanceTimersByTime(60_000);
    mockAuthRequest.mockResolvedValue(counts(3));
    await load("me");
    expect(waiting.value).toEqual({ ...counts(3), people: [somebody] });
  });

  // /admin shows both, so the number has to be the list's.
  it("lets the list's answer stand when the bar's comes after it", async () => {
    const { load, total } = useAdminWaiting();
    const bar = later();
    const list = later();

    const asked = [load("me"), load("me", { people: true })];
    list({ ...counts(2), people: [somebody] });
    await asked[1];
    bar(counts(5));
    await asked[0];

    expect(total.value).toBe(2);
  });

  it("drops one admin's number the moment another asks", async () => {
    mockAuthRequest.mockResolvedValue(counts(7));
    const { load, total } = useAdminWaiting();
    await load("first");

    const answer = later();
    const asked = load("second");
    expect(total.value).toBe(0);

    answer(counts(4));
    await asked;
    expect(total.value).toBe(4);
  });

  it("asks again on the next page after a failure", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    mockAuthRequest.mockRejectedValueOnce(new Error("offline"));
    const { load, total, failed } = useAdminWaiting();

    await load("me");
    expect(total.value).toBe(0);
    // Only /admin says so: a bar without a number is nothing to read about.
    expect(failed.value).toBe(false);

    mockAuthRequest.mockResolvedValue(counts(3));
    await load("me");
    expect(total.value).toBe(3);
  });

  it("says when the list could not be read, until it is", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    mockAuthRequest.mockRejectedValue(new Error("offline"));
    const { load, failed } = useAdminWaiting();

    await load("me", { people: true });
    // The bar failing as well says nothing new about the list.
    await load("me");
    expect(mockAuthRequest).toHaveBeenCalledTimes(2);
    expect(failed.value).toBe(true);

    mockAuthRequest.mockResolvedValue({ ...counts(2), people: [somebody] });
    await load("me", { people: true });
    expect(failed.value).toBe(false);
  });
});

describe("waitingWords", () => {
  it("says only what there is", () => {
    expect(waitingWords(null)).toEqual({ panel: [], tasks: undefined });
    expect(waitingWords({ ...counts(1), decisions: 0 })).toEqual({
      panel: ["1 propozycja"],
      tasks: undefined,
    });
    expect(waitingWords({ ...counts(0, 3), decisions: 1 })).toEqual({
      panel: ["3 zgłoszenia"],
      tasks: "1 decyzja",
    });
  });
});
