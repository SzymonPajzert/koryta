import { describe, it, expect } from "vitest";
import { mountSuspended } from "@nuxt/test-utils/runtime";
import BlogPostCard from "../../../app/components/card/BlogPost.vue";
import type { BlogPostSummary } from "../../../shared/blog";

function post(fields: Partial<BlogPostSummary> = {}): BlogPostSummary {
  return {
    slug: "rady-szpitali",
    path: "/blog/rady-szpitali",
    title: "Rady nadzorcze szpitali powiatowych",
    description: "Przejrzeliśmy składy rad 312 szpitali powiatowych.",
    date: "2026-10-24",
    authors: ["Zespół Koryta.pl"],
    draft: false,
    readingMinutes: 5,
    ...fields,
  };
}

const mount = (fields: Partial<BlogPostSummary> = {}) =>
  mountSuspended(BlogPostCard, { props: { post: post(fields) } });

describe("CardBlogPost", () => {
  it("titles the post with an h3, under the feed's h2", async () => {
    const title = (await mount()).find("h3");

    expect(title.text()).toBe("Rady nadzorcze szpitali powiatowych");
    expect(title.attributes("id")).toBe("blog-insert-rady-szpitali-title");
  });

  it("links to the post, named by the flag and the title alone", async () => {
    const link = (await mount()).find("a");

    expect(link.attributes("href")).toBe("/blog/rady-szpitali");
    expect(link.attributes("aria-labelledby")).toBe(
      "blog-insert-rady-szpitali-kicker blog-insert-rady-szpitali-title",
    );
    expect(link.attributes("aria-describedby")).toBe(
      "blog-insert-rady-szpitali-when blog-insert-rady-szpitali-lead blog-insert-rady-szpitali-authors",
    );
  });

  it("says when, for how long and by whom", async () => {
    const text = (await mount()).text();

    expect(text).toContain("24 października 2026");
    expect(text).toContain("5 min czytania");
    expect(text).toContain("Zespół Koryta.pl");
    expect(text).toContain("Czytaj wpis");
  });

  it("states no reading time where the post has none", async () => {
    const when = (await mount({ readingMinutes: null })).find(
      "#blog-insert-rady-szpitali-when",
    );

    expect(when.text()).toBe("24 października 2026");
  });

  it("is the text-only insert without a picture", async () => {
    const wrapper = await mount();

    expect(wrapper.find("figure").exists()).toBe(false);
    expect(wrapper.find("a").classes()).toContain("blog-insert--text-only");
  });

  it("frames the picture when the post names one", async () => {
    const wrapper = await mount({ image: "/social-card.png" });

    expect(wrapper.find("figure").exists()).toBe(true);
    expect(wrapper.find("a").classes()).not.toContain("blog-insert--text-only");
  });

  it("names two authors and shortens three", async () => {
    expect((await mount({ authors: ["Anna", "Jan"] })).text()).toContain(
      "Anna, Jan",
    );
    expect((await mount({ authors: ["Anna", "Jan", "Ewa"] })).text()).toContain(
      "Anna i in.",
    );
  });

  it("marks a draft the way /blog does", async () => {
    expect((await mount({ draft: true })).text()).toContain("szkic");
    expect((await mount()).text()).not.toContain("szkic");
  });
});
