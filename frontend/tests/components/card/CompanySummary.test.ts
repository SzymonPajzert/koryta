import { describe, it, expect } from "vitest";
import { mountSuspended } from "@nuxt/test-utils/runtime";
import { nextTick } from "vue";
import CompanySummary from "../../../app/components/card/CompanySummary.vue";
import type { Company } from "../../../shared/model";

const company = {
  id: "chain-company",
  type: "place",
  name: "Firma Testowa",
  regonNumber: "123456785",
  nipNumber: "5260250274",
  krsNumber: "0000357114",
} as Company;

describe("CardCompanySummary", () => {
  it("keeps a register apart from its number", async () => {
    const wrapper = await mountSuspended(CompanySummary, {
      props: { company, location: "Powiat Testowy" },
    });
    // The template writes this gap out: whitespace between two tags is dropped
    // by the compiler, and "REGON:123456785" reads as one long number. The
    // linked identifiers lose it the same way, hence KRS here too.
    expect(wrapper.text().replace(/\s+/g, " ")).toContain("REGON: 123456785");
    expect(wrapper.text().replace(/\s+/g, " ")).toContain("NIP: 5260250274");
    expect(wrapper.text().replace(/\s+/g, " ")).toContain("KRS: 0000357114");
  });

  it("leads to the company's own page when asked to", async () => {
    // Hyphen-free id: /instytucja/<slug>-<id> reads the id back off the last
    // dash segment, so `chain-company` above would not round-trip.
    const wrapper = await mountSuspended(CompanySummary, {
      props: {
        company: { ...company, id: "ZBcdQ9tUxVyv0o1mnpLH" } as Company,
        location: "Powiat Testowy",
        linkToPage: true,
      },
    });

    const link = wrapper.find("a[href^='/instytucja/']");
    expect(link.attributes("href")).toBe(
      "/instytucja/firma-testowa-ZBcdQ9tUxVyv0o1mnpLH",
    );
    // The name keeps the ink colour it had as a heading, so the arrow is the
    // only thing saying this goes somewhere - and it is under the visual
    // suite's diff threshold, which is why it is asserted here instead.
    expect(link.find(".v-icon").exists()).toBe(true);
  });

  it("links its categories, since nothing around them is a link", async () => {
    // The one caller of ChipCompanyCategories that may: every other one puts
    // the chips inside a row that already links somewhere.
    const wrapper = await mountSuspended(CompanySummary, {
      props: {
        company: { ...company, categories: ["koleje"] } as Company,
        location: "Powiat Testowy",
      },
    });

    expect(wrapper.find("a.v-chip--link").exists()).toBe(true);
  });

  it("links the company's Wikipedia article when it has one", async () => {
    const wrapper = await mountSuspended(CompanySummary, {
      props: {
        company: {
          ...company,
          wikipedia: "https://pl.wikipedia.org/wiki/Energa",
        } as Company,
        location: "Powiat Testowy",
      },
    });

    const link = wrapper.find("[data-testid='company-wikipedia'] a");
    expect(link.attributes("href")).toBe(
      "https://pl.wikipedia.org/wiki/Energa",
    );
    expect(link.attributes("target")).toBe("_blank");
    expect(link.text()).toContain("Artykuł z Wikipedii");
  });

  it("says nothing about Wikipedia when there is no article", async () => {
    const wrapper = await mountSuspended(CompanySummary, {
      props: { company, location: "Powiat Testowy" },
    });

    expect(wrapper.find("[data-testid='company-wikipedia']").exists()).toBe(
      false,
    );
  });

  it("names the company's other names under its name, on its own page", async () => {
    const wrapper = await mountSuspended(CompanySummary, {
      props: {
        company: { ...company, aliases: ["PGE GiEK", "GiEK"] } as Company,
        location: "Powiat Testowy",
      },
    });

    expect(
      wrapper
        .find("[data-testid='company-aliases']")
        .text()
        .replace(/\s+/g, " "),
    ).toBe("Inne nazwy: PGE GiEK, GiEK");
  });

  it("says „Inna nazwa” of one", async () => {
    const wrapper = await mountSuspended(CompanySummary, {
      props: {
        company: { ...company, aliases: ["TVP"] } as Company,
        location: "Powiat Testowy",
      },
    });

    expect(
      wrapper
        .find("[data-testid='company-aliases']")
        .text()
        .replace(/\s+/g, " "),
    ).toBe("Inna nazwa: TVP");
  });

  it("says nothing of other names where there are none, or on a list of companies", async () => {
    const plain = await mountSuspended(CompanySummary, {
      props: { company, location: "Powiat Testowy" },
    });
    expect(plain.find("[data-testid='company-aliases']").exists()).toBe(false);

    const linked = await mountSuspended(CompanySummary, {
      props: {
        company: {
          ...company,
          id: "ZBcdQ9tUxVyv0o1mnpLH",
          aliases: ["PGE GiEK"],
        } as Company,
        location: "Powiat Testowy",
        linkToPage: true,
      },
    });
    expect(linked.find("[data-testid='company-aliases']").exists()).toBe(false);
  });

  it("leaves the name as text on the company's own page", async () => {
    // place/DetailView renders this card as the heading of the page it links
    // to, and a heading that links to itself is a dead end.
    const wrapper = await mountSuspended(CompanySummary, {
      props: { company, location: "Powiat Testowy" },
    });

    expect(wrapper.find("a[href^='/instytucja/']").exists()).toBe(false);
  });
});

describe("CardCompanySummary, an edit that goes live", () => {
  /** Left off rather than passed undefined, as every other host leaves it. */
  const mountCard = (canApply?: boolean) =>
    mountSuspended(CompanySummary, {
      props: {
        company,
        location: "Powiat Testowy",
        ...(canApply === undefined ? {} : { canApply }),
      },
    });

  const dialogOf = (wrapper: Awaited<ReturnType<typeof mountCard>>) =>
    wrapper.findComponent({ name: "DialogProposeEditNode" });

  it("lets the dialog save straight to the page only when the page says so", async () => {
    expect(dialogOf(await mountCard(true)).props("canApply")).toBe(true);
    expect(dialogOf(await mountCard()).props("canApply")).toBe(false);
  });

  it("still confirms a proposal", async () => {
    const wrapper = await mountCard();

    dialogOf(wrapper).vm.$emit("submitted", "rev-1", false, false);
    await nextTick();

    expect(
      wrapper.get("[data-testid='propose-confirmation']").text(),
    ).toContain("Zaproponowano zmianę.");
    expect(wrapper.emitted("submitted")).toEqual([["rev-1"]]);
    expect(wrapper.emitted("applied")).toBeUndefined();
  });

  it("says nothing was proposed once an edit went live, and asks the page to read it again", async () => {
    const wrapper = await mountCard(true);

    dialogOf(wrapper).vm.$emit("submitted", "rev-2", false, true);
    await nextTick();

    expect(wrapper.find("[data-testid='propose-confirmation']").exists()).toBe(
      false,
    );
    expect(wrapper.emitted("applied")).toHaveLength(1);
    expect(wrapper.emitted("submitted")).toBeUndefined();
  });
});
