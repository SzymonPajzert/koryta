import { beforeEach, describe, expect, it, vi } from "vitest";
import { mountSuspended, registerEndpoint } from "@nuxt/test-utils/runtime";
import { createError } from "h3";
import EntityPage from "../../app/pages/[seoType]/[slug].vue";

/** What the page asked the server for, in order, and what a look-up of the
 * page itself is answered with, one after another. */
const asked: string[] = [];
let answers: (() => unknown)[] = [];
const closed = () => {
  throw createError({ statusCode: 404 });
};
const failed = () => {
  throw createError({ statusCode: 500 });
};

/** A person's page as a reader without an account opens it by a link on the
 * site. Each test names a person of its own: answers are kept by the id. */
async function open(id: string, ...next: (() => unknown)[]) {
  answers = next;
  registerEndpoint(`/api/nodes/${id}`, () => {
    asked.push("page");
    return answers.length > 1 ? answers.shift()!() : answers[0]!();
  });
  for (const [what, address] of Object.entries({
    teaser: `/api/nodes/${id}/teaser`,
    declarations: `/api/nodes/${id}/declarations`,
    relations: `/api/graph/local/${id}`,
  })) {
    registerEndpoint(address, () => {
      asked.push(what);
      return what === "relations"
        ? { nodes: {}, edges: [], nodeGroups: [] }
        : closed();
    });
  }
  await mountSuspended(EntityPage, {
    route: `/osoba/jan-testowy-${id}`,
    global: {
      // They ask for things of their own.
      stubs: {
        EntityDetailsCard: true,
        ExtractionPersonFacts: true,
        GraphSection: true,
        MentionArticleList: true,
        NoteEditor: true,
        PersonReadingAsk: true,
      },
    },
  });
}

describe("the route and the view of a person's page together", () => {
  beforeEach(() => {
    asked.length = 0;
  });

  it("look a page nobody has published up once, and ask for its teaser alone", async () => {
    await open("zamkniety", closed);
    await vi.waitFor(() => expect(asked).toContain("teaser"));
    expect(asked).toEqual(["page", "teaser"]);
  });

  it("look a published page up once, and ask for what it shows", async () => {
    await open("otwarty", () => ({
      node: {
        id: "otwarty",
        type: "person",
        name: "Jan Testowy",
        published: true,
      },
    }));
    expect(asked.sort()).toEqual(["declarations", "page", "relations"]);
  });

  it("try again where the look-up failed, rather than call the page unverified", async () => {
    // The browser sends a failed request twice by itself.
    await open("zawodny", failed, failed, () => ({
      node: {
        id: "zawodny",
        type: "person",
        name: "Jan Testowy",
        published: true,
      },
    }));
    expect(asked.filter((what) => what === "page")).toHaveLength(3);
    expect(asked).not.toContain("teaser");
  });
});
