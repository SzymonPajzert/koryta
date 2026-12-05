import { describe, it, expect } from "vitest";
import { mountSuspended } from "@nuxt/test-utils/runtime";
import BlogPostMeta from "../../../app/components/blog/PostMeta.vue";
import type { BlogPostSummary } from "../../../shared/blog";

function post(fields: Partial<BlogPostSummary> = {}): BlogPostSummary {
  return {
    slug: "grupa-wzor",
    path: "/blog/grupa-wzor",
    title: "Wzór grupy",
    description: "Opis.",
    date: "2026-12-05",
    authors: ["Anna", "Jan"],
    draft: false,
    readingMinutes: 4,
    ...fields,
  };
}

const text = async (fields: Partial<BlogPostSummary> = {}) =>
  (
    await mountSuspended(BlogPostMeta, { props: { post: post(fields) } })
  ).text();

describe("BlogPostMeta", () => {
  it("says when, who and for how long", async () => {
    expect(await text()).toBe("5 grudnia 2026 · Anna, Jan · 4 min czytania");
  });

  it("marks a draft without putting the chip's div in a paragraph", async () => {
    // A browser ends a <p> at a <div>, so the server's page and the one Vue
    // hydrates part, and /blog/wzor-wpisu came out twice.
    const wrapper = await mountSuspended(BlogPostMeta, {
      props: { post: post({ draft: true }) },
    });
    expect(wrapper.text()).toContain("szkic");
    expect(wrapper.find("div").exists()).toBe(true);
    expect(wrapper.find("p div").exists()).toBe(false);
    expect(wrapper.element.tagName).not.toBe("P");
  });

  it("states no reading time where the post has none", async () => {
    expect(await text({ readingMinutes: null })).toBe(
      "5 grudnia 2026 · Anna, Jan",
    );
  });
});
