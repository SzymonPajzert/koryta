import { describe, it, expect } from "vitest";
import { mountSuspended } from "@nuxt/test-utils/runtime";
import { flushPromises } from "@vue/test-utils";
import BlogArticle from "../../../app/components/blog/Article.vue";
import type { BlogPost } from "../../../shared/blog";

const post: BlogPost = {
  slug: "wzor",
  path: "/blog/wzor",
  title: "Tytuł wpisu",
  description: "Lead wpisu.",
  date: "2026-12-05",
  authors: ["Zespół Koryta.pl"],
  draft: true,
  readingMinutes: 1,
  body: { type: "minimark", value: [["p", {}, "Tekst wpisu."]] },
};

describe("BlogArticle", () => {
  it("is one element, so a hydration mismatch inside cannot draw it twice", async () => {
    const wrapper = await mountSuspended(BlogArticle, { props: { post } });
    await flushPromises();

    // Title, line, lead and body under one element, not a fragment.
    const article = wrapper.get(".blog-article");
    expect(article.element.tagName).toBe("DIV");
    expect(article.find("h1").exists()).toBe(true);
    expect(article.find(".text-medium-emphasis").text()).toContain("szkic");
    expect(article.find(".blog-post__lead").exists()).toBe(true);
    expect(article.text()).toContain("Tekst wpisu.");
    expect(wrapper.findAll(".blog-post__lead")).toHaveLength(1);
    expect(wrapper.get("h1").text()).toBe("Tytuł wpisu");
    expect(wrapper.text()).toContain("Tekst wpisu.");
  });

  it("titles the editor's preview with a paragraph", async () => {
    const wrapper = await mountSuspended(BlogArticle, {
      props: { post, titleTag: "p" },
    });
    expect(wrapper.find("h1").exists()).toBe(false);
    expect(wrapper.get(".blog-post__title").element.tagName).toBe("P");
  });
});
