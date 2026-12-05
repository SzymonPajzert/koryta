import { describe, it, expect } from "vitest";
import {
  blogMemberLabelSchema,
  memberRefId,
  parseMemberLines,
} from "../../shared/blogMembers";

describe("memberRefId", () => {
  it.each([
    ["a bare id", "AbC123xyz", "AbC123xyz"],
    ["a seed id", "1", "1"],
    ["a person page", "https://koryta.pl/osoba/jan-kowalski-AbC123", "AbC123"],
    ["a page on another host", "autopush.koryta.pl/osoba/jan-kowalski-1", "1"],
    ["a path alone", "/osoba/anna-maria-nowak-zych-Xy9", "Xy9"],
    ["an entity url", "https://koryta.pl/entity/person/AbC123", "AbC123"],
    ["a trailing slash", "https://koryta.pl/osoba/jan-kowalski-1/", "1"],
    ["a query and a hash", "/osoba/jan-kowalski-1?tab=a#graf", "1"],
    [
      "a full stop after a link",
      "https://koryta.pl/osoba/jan-kowalski-1.",
      "1",
    ],
    ["a comma and a bracket", "AbC123),", "AbC123"],
  ])("reads %s", (_what, ref, id) => {
    expect(memberRefId(ref)).toBe(id);
  });

  it.each([
    ["a name", "Jan Kowalski"],
    ["a company page", "https://koryta.pl/instytucja/orlen-AbC123"],
    ["an entity url of a company", "/entity/place/AbC123"],
    ["a slug with no id", "jan-kowalski"],
    ["nothing", "   "],
  ])("reads nothing from %s", (_what, ref) => {
    expect(memberRefId(ref)).toBeNull();
  });
});

describe("parseMemberLines", () => {
  it.each([
    ["a tab", "AbC123\tza"],
    ["a semicolon", "AbC123; za"],
    ["a comma", "AbC123,za"],
    ["a space", "AbC123 za"],
  ])("takes the label after %s", (_what, text) => {
    expect(parseMemberLines(text)).toEqual([
      { line: text, ref: "AbC123", label: "za" },
    ]);
  });

  it("keeps a label of several words", () => {
    expect(
      parseMemberLines(
        "https://koryta.pl/osoba/jan-kowalski-1\twstrzymał  się",
      ),
    ).toEqual([
      {
        line: "https://koryta.pl/osoba/jan-kowalski-1\twstrzymał  się",
        ref: "https://koryta.pl/osoba/jan-kowalski-1",
        label: "wstrzymał się",
      },
    ]);
  });

  it("skips blank lines and comments", () => {
    expect(parseMemberLines("# posłowie\n\n  \nAbC123\r\n# koniec\n")).toEqual([
      { line: "AbC123", ref: "AbC123" },
    ]);
  });
});

describe("blogMemberLabelSchema", () => {
  it("trims and collapses the spaces", () => {
    expect(blogMemberLabelSchema.parse("  wstrzymał \t się ")).toBe(
      "wstrzymał się",
    );
  });

  it("takes an empty label, which clears one", () => {
    expect(blogMemberLabelSchema.parse("   ")).toBe("");
  });

  it("refuses more than 40 characters, counted after the trim", () => {
    expect(blogMemberLabelSchema.safeParse(` ${"a".repeat(40)} `).success).toBe(
      true,
    );
    const long = blogMemberLabelSchema.safeParse("a".repeat(41));
    expect(long.success).toBe(false);
    expect(long.error?.issues[0]?.message).toBe("etykieta: najwyżej 40 znaków");
  });
});
