import { describe, it, expect, beforeEach } from "vitest";
import { flushPromises } from "@vue/test-utils";
import { mountSuspended, registerEndpoint } from "@nuxt/test-utils/runtime";
import { clearNuxtData } from "#app";
import PageLinks from "../../../app/components/home/PageLinks.vue";
import type { HomeLinks } from "../../../server/api/nodes/homeLinks.get";

let answer: HomeLinks | null;
registerEndpoint("/api/nodes/homeLinks", () => {
  if (!answer) throw new Error("down");
  return answer;
});

async function mount() {
  const wrapper = await mountSuspended(PageLinks);
  await flushPromises();
  return wrapper;
}

beforeEach(() => {
  clearNuxtData("home-links");
  answer = {
    newest: [{ id: "a1", name: "Anna Przykładowa" }],
    people: [{ id: "b2", name: "Jan Testowy" }],
    places: [{ id: "c3", name: "Wodociągi Przykładowe" }],
  };
});

describe("HomePageLinks", () => {
  it("links every name to its own page, under what it is", async () => {
    const wrapper = await mount();
    const lists = wrapper.findAll("section").map((section) => ({
      title: section.get("h2").text(),
      links: section
        .findAll("a")
        .map((a) => [a.text(), a.attributes("href")] as const),
    }));
    expect(lists).toEqual([
      {
        title: "Ostatnio dodane",
        links: [["Anna Przykładowa", "/osoba/anna-przykladowa-a1"]],
      },
      {
        title: "Inne osoby",
        links: [["Jan Testowy", "/osoba/jan-testowy-b2"]],
      },
      {
        title: "Instytucje",
        links: [
          ["Wodociągi Przykładowe", "/instytucja/wodociagi-przykladowe-c3"],
        ],
      },
    ]);
  });

  it("leaves out a list with nobody in it", async () => {
    answer!.newest = [];
    const wrapper = await mount();
    expect(wrapper.findAll("h2").map((h2) => h2.text())).toEqual([
      "Inne osoby",
      "Instytucje",
    ]);
  });

  it("draws nothing, not even the gap, when the names do not come", async () => {
    answer = null;
    const wrapper = await mount();
    expect(wrapper.find("[data-testid=home-page-links]").exists()).toBe(false);
  });
});
