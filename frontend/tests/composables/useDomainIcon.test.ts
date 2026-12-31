import { describe, expect, it } from "vitest";
import { useDomainIcon } from "../../app/composables/useDomainIcon";

describe("useDomainIcon", () => {
  const { getDomainIcon } = useDomainIcon();

  it("asks our own server, not a third party", () => {
    expect(getDomainIcon("https://www.example.pl/artykul?id=1")).toBe(
      "/api/icons/www.example.pl",
    );
  });

  it.each(["", "example", "nie adres"])("has none for %j", (address) => {
    expect(getDomainIcon(address)).toBe("");
  });
});
