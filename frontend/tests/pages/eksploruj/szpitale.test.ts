import { beforeEach, describe, expect, it } from "vitest";
import { mountSuspended, registerEndpoint } from "@nuxt/test-utils/runtime";
import { clearNuxtData } from "#app";
import SzpitalePage from "../../../app/pages/eksploruj/szpitale.vue";
import type { CachedStats } from "../../../app/composables/stats/useHospitalBoards";
import { hospitalStatsFixture } from "../../visual/fixtures/hospitalStats";

let response: CachedStats = hospitalStatsFixture();
registerEndpoint("/api/stats/hospitals", () => response);

beforeEach(() => {
  response = hospitalStatsFixture();
  clearNuxtData();
});

/** What the page says, on one line. */
const said = (wrapper: { text: () => string }) =>
  wrapper.text().replace(/\s+/g, " ");

describe("/eksploruj/szpitale", () => {
  it("says who runs a hospital and who only sits there, before a click", async () => {
    const wrapper = await mountSuspended(SzpitalePage);

    const buttons = wrapper.findAll("[data-testid='hospitals-group'] button");
    expect(buttons.map(said)).toEqual([
      "Zarządy kierują",
      "Rady nadzorcze nadzorują",
      "Rady społeczne tylko opiniują",
    ]);
    // It opens on the councils, as it always has.
    expect(said(wrapper)).toContain("Miejsca w radach nadzorczych według");
    expect(wrapper.findAll(".stat-tile").map(said)).toContain(
      "Miejsca w zarządach 140w 130 szpitalach",
    );
  });

  it("shows the management, and says which hospitals its list holds", async () => {
    const wrapper = await mountSuspended(SzpitalePage);

    await wrapper
      .findAll("[data-testid='hospitals-group'] button")[0]!
      .trigger("click");
    expect(said(wrapper)).toContain("praca płatna");
    expect(said(wrapper)).toContain("Miejsca w zarządach według partii");

    await wrapper
      .findAll(".breakdown__dimensions button")
      .find((button) => button.text() === "Szpitala")!
      .trigger("click");
    expect(said(wrapper)).toContain("opublikowaliśmy: 130 z 612.");
    expect(wrapper.findAll(".breakdown__meta").map(said)).toContain("Dyrektor");
  });

  it("offers the councils alone over an answer from before the management", async () => {
    const { management: _, ...before } = hospitalStatsFixture();
    response = before;
    const wrapper = await mountSuspended(SzpitalePage);

    expect(
      wrapper.findAll("[data-testid='hospitals-group'] button"),
    ).toHaveLength(2);
    expect(said(wrapper)).not.toContain("Miejsca w zarządach");
  });
});
