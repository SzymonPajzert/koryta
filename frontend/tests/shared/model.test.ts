import { describe, it, expect } from "vitest";
import {
  approvedRevisionId,
  isBlogPostNode,
  isDraftBlogPost,
  noteNeedsAction,
  pageIsPublic,
  revisionCollection,
  revisionIsPending,
} from "../../shared/model";

describe("pageIsPublic", () => {
  it("reads the explicit flag when there is one", () => {
    expect(pageIsPublic({ published: true })).toBe(true);
    expect(pageIsPublic({ published: false })).toBe(false);
  });

  it("keeps a page with no flag hidden", () => {
    // Until the backfill ran this fell back to the approved revision, so an
    // absent flag on an approved page meant public. Every document carries the
    // field now, and an absent one is a draft nobody has put live.
    expect(pageIsPublic({})).toBe(false);
  });

  it("ignores the approved revision entirely", () => {
    // Approval says what the page would show, publication says who may see it.
    // The two came apart deliberately, so `revision_id` no longer votes - it
    // is not even a field this function reads any more.
    const approvedButHidden = { published: false, revision_id: "revisions/r1" };
    expect(pageIsPublic(approvedButHidden)).toBe(false);
    expect(pageIsPublic({ published: true })).toBe(true);
  });

  it("an approved removal outranks everything", () => {
    expect(pageIsPublic({ deleted: true, published: true })).toBe(false);
  });
});

describe("isBlogPostNode", () => {
  it("is an article with a blog slug, published or not", () => {
    expect(
      isBlogPostNode({ type: "article", blog: { slug: "grupa-wzor" } }),
    ).toBe(true);
  });

  it("is not an article without one, a person with a blog map, or an empty slug", () => {
    expect(isBlogPostNode({ type: "article" })).toBe(false);
    expect(
      isBlogPostNode({ type: "person", blog: { slug: "grupa-wzor" } }),
    ).toBe(false);
    expect(isBlogPostNode({ type: "article", blog: { slug: "" } })).toBe(false);
    expect(isBlogPostNode({ type: "article", blog: null })).toBe(false);
    expect(isBlogPostNode(undefined)).toBe(false);
  });
});

describe("isDraftBlogPost", () => {
  const post = { type: "article", blog: { slug: "grupa-wzor" } };

  it("is a post that is not on the site", () => {
    expect(isDraftBlogPost(post)).toBe(true);
    expect(isDraftBlogPost({ ...post, published: false })).toBe(true);
    expect(isDraftBlogPost({ ...post, published: true, deleted: true })).toBe(
      true,
    );
  });

  it("is not a live post, nor any other draft", () => {
    expect(isDraftBlogPost({ ...post, published: true })).toBe(false);
    expect(isDraftBlogPost({ type: "article", published: false })).toBe(false);
    expect(isDraftBlogPost(undefined)).toBe(false);
  });
});

describe("revisionCollection", () => {
  it("uses the recorded collection", () => {
    expect(revisionCollection({ collection: "edges", data: {} })).toBe("edges");
    expect(revisionCollection({ collection: "nodes", data: {} })).toBe("nodes");
  });

  it("infers edges from a revision carrying both ends of a link", () => {
    // `node_id` is the target's id whatever the target is, so the shape of the
    // data is all the older revisions left to go on.
    expect(
      revisionCollection({ data: { source: "a", target: "b", type: "owns" } }),
    ).toBe("edges");
  });

  it("infers nodes for anything else", () => {
    expect(revisionCollection({ data: { name: "Jan", type: "person" } })).toBe(
      "nodes",
    );
    expect(revisionCollection({})).toBe("nodes");
  });
});

describe("revisionIsPending", () => {
  it("treats a revision written before statuses existed as waiting", () => {
    expect(revisionIsPending({})).toBe(true);
  });

  it("is done with a reviewed one either way", () => {
    expect(revisionIsPending({ status: "approved" })).toBe(false);
    expect(revisionIsPending({ status: "rejected" })).toBe(false);
    expect(revisionIsPending({ status: "pending" })).toBe(true);
  });
});

describe("approvedRevisionId", () => {
  it("reads every shape a revision_id arrives in", () => {
    expect(approvedRevisionId("revisions/r1")).toBe("r1");
    expect(approvedRevisionId({ path: "revisions/r1" })).toBe("r1");
    expect(approvedRevisionId({ id: "r1" })).toBe("r1");
    expect(approvedRevisionId(undefined)).toBeUndefined();
    expect(approvedRevisionId(null)).toBeUndefined();
  });
});

describe("noteNeedsAction", () => {
  it("takes a correction or a reported gap as waiting on somebody the moment it is written", () => {
    expect(noteNeedsAction({ kind: "change_request" })).toBe(true);
    expect(noteNeedsAction({ kind: "missing" })).toBe(true);
  });

  it("leaves a source to a reviewer to flag", () => {
    expect(noteNeedsAction({ kind: "source" })).toBe(false);
    // Entries written before kinds existed are sources.
    expect(noteNeedsAction({})).toBe(false);
    expect(noteNeedsAction({ kind: null, adminStatus: null })).toBe(false);
  });

  it("lets an explicit status win over the kind, either way", () => {
    expect(
      noteNeedsAction({ kind: "change_request", adminStatus: "resolved" }),
    ).toBe(false);
    expect(noteNeedsAction({ kind: "missing", adminStatus: "resolved" })).toBe(
      false,
    );
    expect(noteNeedsAction({ kind: "source", adminStatus: "unresolved" })).toBe(
      true,
    );
  });
});
