import { beforeEach, describe, expect, it, vi } from "vitest";
import { onOpenWeb } from "../../functions/src/openWeb";

const { resolved } = vi.hoisted(() => ({ resolved: vi.fn() }));
vi.mock("node:dns/promises", () => ({
  lookup: resolved,
  default: { lookup: resolved },
}));

const REFUSED = /is not on the open web/;

beforeEach(() => resolved.mockReset());

describe("onOpenWeb", () => {
  it.each([
    "http://127.0.0.1:8080/",
    "http://2130706433/",
    "http://[::1]/",
    "http://[::ffff:10.0.0.1]/",
    "http://10.1.2.3/",
    "http://172.31.0.1/",
    "http://192.168.1.1/",
    "http://169.254.169.254/computeMetadata/v1/",
    "http://[fd00::1]/",
  ])("refuses %s", (url) => {
    expect(() => onOpenWeb.check(url)).toThrow(REFUSED);
  });

  it.each([
    "https://example.pl/artykul",
    "http://172.32.0.1/",
    "http://8.8.8.8/",
    "http://[2a00:1450:4001::1]/",
  ])("lets %s through", (url) => {
    expect(() => onOpenWeb.check(url)).not.toThrow();
  });

  it("judges a name by every address it resolves to", async () => {
    resolved.mockResolvedValue([
      { address: "93.184.216.34", family: 4 },
      { address: "169.254.169.254", family: 4 },
    ]);
    await expect(
      onOpenWeb.request.lookup("metadata.example.internal"),
    ).rejects.toThrow(REFUSED);

    const open = [{ address: "93.184.216.34", family: 4 }];
    resolved.mockResolvedValue(open);
    expect(await onOpenWeb.request.lookup("example.pl")).toEqual([open]);
  });

  it("asks an address it is redirected to", () => {
    const { beforeRedirect } = onOpenWeb.request;
    expect(() => beforeRedirect({ hostname: "[::1]" })).toThrow(REFUSED);
    expect(() => beforeRedirect({ hostname: "10.0.0.1" })).toThrow(REFUSED);
    expect(() => beforeRedirect({ hostname: "example.pl" })).not.toThrow();
  });
});
