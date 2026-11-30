import { describe, expect, it } from "vitest";
import { Masker } from "./normalize";
import { GOLDEN_NOW, clockIsFrozen } from "./clock";

/** What the golden harness takes out of an answer before comparing it, and
 * the clock it holds the server to (scripts/golden/run.ts). */
const at = Date.parse(GOLDEN_NOW);
const day = 86_400_000;

describe("the golden masker", () => {
  it("masks the server's origin, wherever the run reaches the server", () => {
    for (const origin of [
      "http://127.0.0.1:23200",
      "http://koryta-final-bench-app:3000",
    ]) {
      const masker = new Masker(at, { origin, until: at });
      expect(
        masker.value({ url: `${origin}/api/nodes/nie-ma`, statusCode: 404 }),
      ).toEqual({ statusCode: 404, url: "<server>/api/nodes/nie-ma" });
    }
    // Another site's address is data, not the server.
    const masker = new Masker(at, { origin: "http://127.0.0.1:3000" });
    expect(masker.string("https://koryta.pl/osoba/x")).toBe(
      "https://koryta.pl/osoba/x",
    );
  });

  it("dates 'now' against the frozen clock, not the day the test runs", () => {
    // 39 days before the recording: inside the window, on any later day.
    const seedDate = new Date(at - 39 * day + 3_600_000).toISOString();
    const masker = new Masker(at, { until: at });
    expect(masker.string(seedDate)).toBe("<now>");
    expect(masker.string(new Date(at - 41 * day).toISOString())).not.toBe(
      "<now>",
    );
    // A seed date at midnight is the seed's own, not the run's.
    expect(masker.string("2026-11-20T00:00:00.000Z")).toBe(
      "2026-11-20T00:00:00.000Z",
    );
  });
});

describe("the golden clock", () => {
  it("takes the frozen clock and a run's length after it, not a later day", () => {
    expect(clockIsFrozen(at)).toBe(true);
    expect(clockIsFrozen(at + 3_600_000)).toBe(true);
    expect(clockIsFrozen(at + 2 * day)).toBe(false);
    expect(clockIsFrozen(at - day)).toBe(false);
  });
});
