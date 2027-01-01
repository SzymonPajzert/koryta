import { describe, it, expect } from "vitest";
import { mountSuspended } from "@nuxt/test-utils/runtime";
import Employment from "../../../app/components/card/Employment.vue";
import type { RecentEmployment } from "../../../server/api/edges/recentEmployments.get";

function employment(fields: Partial<RecentEmployment> = {}): RecentEmployment {
  return {
    id: "e1",
    personId: "abc123",
    personName: "Anna Nowak",
    parties: [],
    companyId: "orlen",
    companyName: "Orlen",
    role: "Prezes zarządu",
    start_date: "2024-01-01",
    end_date: null,
    ...fields,
  };
}

const mount = (fields: Partial<RecentEmployment> = {}) =>
  mountSuspended(Employment, { props: { employment: employment(fields) } });

describe("CardEmployment", () => {
  it("leads to the person's page, not the company's", async () => {
    // The card is about a job, but a reader clicking it wants to know who this
    // is - the company is one hop on from there.
    const card = (await mount()).findComponent({ name: "VCard" });

    expect(card.props("to")).toBe("/osoba/anna-nowak-abc123");
  });

  it("keeps the diacritics out of the url and the id on the end", async () => {
    const card = (
      await mount({ personName: "Łukasz Wiśniewski", personId: "xyz789" })
    ).findComponent({ name: "VCard" });

    expect(card.props("to")).toBe("/osoba/lukasz-wisniewski-xyz789");
  });

  it("names the person, the role and the company", async () => {
    const text = (await mount()).text();

    expect(text).toContain("Anna Nowak");
    expect(text).toContain("Prezes zarządu");
    expect(text).toContain("Orlen");
  });

  it("falls back to the relation's own name when no role was recorded", async () => {
    expect((await mount({ role: null })).text()).toContain("Zatrudniony/a w");
  });

  it("reads a spell with no end as still running", async () => {
    expect((await mount()).text()).toContain("2024-01-01 - obecnie");
  });

  it("prints both ends of a spell that finished", async () => {
    expect((await mount({ end_date: "2025-06-30" })).text()).toContain(
      "2024-01-01 - 2025-06-30",
    );
  });

  it("prints one date for a spell that began and ended the same day", async () => {
    const text = (await mount({ end_date: "2024-01-01" })).text();

    expect(text).toContain("2024-01-01");
    expect(text).not.toContain("2024-01-01 - ");
  });

  it("carries the parties the person is filed under, beside the name", async () => {
    const wrapper = await mount({ parties: ["PO", "PiS"] });
    const person = wrapper.find(".employment-card__person").text();

    expect(person).toContain("Anna Nowak");
    expect(person).toContain("PO");
    expect(person).toContain("PiS");
    expect(wrapper.findAllComponents({ name: "PartyChip" })).toHaveLength(2);
  });

  it("names the institution's sector, and not that it is public", async () => {
    const text = (await mount({ companyCategories: ["koleje"] })).text();

    expect(text).toContain("Koleje");
    expect(text).not.toContain("Instytucja publiczna");
  });
});
