import { describe, it, expect, vi, beforeEach } from "vitest";
import { useRuntimeConfig } from "#app";
import { getFirestore } from "firebase-admin/firestore";
import postsHandler from "../../../../server/api/admin/blog/posts.get";
import postHandler from "../../../../server/api/admin/blog/post.get";
import saveHandler from "../../../../server/api/admin/blog/save.post";
import previewHandler from "../../../../server/api/admin/blog/preview.post";
import publishHandler from "../../../../server/api/admin/blog/publish.post";
import { dropCachedResponses } from "../../../../server/utils/cachedResponses";

type Doc = Record<string, unknown>;
type Event = {
  headers: Record<string, string | undefined>;
  body?: unknown;
  query?: Record<string, string>;
};

const { stored, ids, files, writes, verifyIdToken, setHeader } = vi.hoisted(
  () => {
    const globals = globalThis as Record<string, unknown>;
    // Read by server/utils/auth, which runs for real: only the token is faked.
    globals.getRequestHeader = (event: Event, name: string) =>
      event.headers[name];
    globals.createError = (error: { message?: string }) =>
      Object.assign(new Error(error.message), error);
    return {
      /** Every document, keyed by `collection/id`. */
      stored: {} as Record<string, Doc>,
      /** The last id a new document was given. */
      ids: { generated: 0 },
      /** content/blog, as Nuxt Content would answer for it. */
      files: [] as { path: string; draft?: boolean }[],
      /** What the committed batches wrote, in order. */
      writes: [] as { op: "set" | "update"; path: string; data: Doc }[],
      verifyIdToken: vi.fn(),
      setHeader: vi.fn(),
    };
  },
);

vi.mock("h3", async (importOriginal) => {
  const actual = await importOriginal<typeof import("h3")>();
  return {
    ...actual,
    defineEventHandler: (fn: unknown) => fn,
    readBody: async (event: Event) => event.body,
    readValidatedBody: async (event: Event, parse: (b: unknown) => unknown) => {
      try {
        return parse(event.body);
      } catch {
        throw actual.createError({ statusCode: 400, message: "Bad Request" });
      }
    },
    getValidatedQuery: async (event: Event, parse: (q: unknown) => unknown) =>
      parse(event.query ?? {}),
    setResponseHeader: setHeader,
  };
});

vi.mock("firebase-admin/auth", () => ({ getAuth: () => ({ verifyIdToken }) }));

const { established } = vi.hoisted(() => ({
  /** Whether the caller is an administrator past their trial. */
  established: vi.fn(async () => true),
}));
vi.mock("~~/server/utils/contributors", () => ({
  isEstablishedAdmin: established,
}));
vi.mock("firebase-admin/app", () => ({ getApp: () => ({}) }));
vi.mock("firebase-functions/logger", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));
vi.mock("~~/server/utils/cachedResponses", () => ({
  dropCachedResponses: vi.fn(async () => {}),
}));
vi.mock("@nuxt/content/server", () => ({
  queryCollection: () => ({
    all: async () => files,
    path: (path: string) => ({
      first: async () => files.find((file) => file.path === path) ?? null,
    }),
  }),
}));

vi.mock("firebase-admin/firestore", () => {
  /** A field of a document, by a dotted path. */
  const field = (data: Doc, path: string): unknown =>
    path
      .split(".")
      .reduce<unknown>((value, key) => (value as Doc | undefined)?.[key], data);
  const ref = (collection: string, id: string) => ({
    id,
    path: `${collection}/${id}`,
    parent: { id: collection },
    get: async () => ({
      id,
      exists: stored[`${collection}/${id}`] !== undefined,
      data: () => stored[`${collection}/${id}`],
    }),
  });
  const query = (
    collection: string,
    filters: [string, unknown][],
    order?: string,
  ) => ({
    where: (path: string, _op: string, value: unknown) =>
      query(collection, [...filters, [path, value]], order),
    orderBy: (path: string) => query(collection, filters, path),
    limit: () => query(collection, filters, order),
    // The fields are not cut: no test reads past them.
    select: () => query(collection, filters, order),
    get: async () => {
      const docs = Object.entries(stored)
        .filter(([path]) => path.startsWith(`${collection}/`))
        .map(([path, data]) => ({ id: path.split("/")[1]!, data }))
        .filter(({ data }) => filters.every(([f, v]) => field(data, f) === v))
        .filter(({ data }) => !order || field(data, order) !== undefined)
        .sort((a, b) =>
          order
            ? String(field(b.data, order)).localeCompare(
                String(field(a.data, order)),
              )
            : 0,
        );
      return {
        docs: docs.map(({ id, data }) => ({
          id,
          ref: ref(collection, id),
          data: () => data,
        })),
      };
    },
  });
  const db = {
    collection: (name: string) => ({
      doc: (id?: string) => ref(name, id ?? `generated-${++ids.generated}`),
      where: (path: string, op: string, value: unknown) =>
        query(name, [], undefined).where(path, op, value),
      orderBy: (path: string) => query(name, [], path),
    }),
    // The fields are not cut: no test reads past them.
    getAll: async (...args: unknown[]) =>
      Promise.all(
        (args as { get?: () => Promise<unknown> }[])
          .filter((arg) => typeof arg.get === "function")
          .map((arg) => arg.get!()),
      ),
    batch: () => ({
      set: (target: { path: string }, data: Doc) => {
        writes.push({ op: "set", path: target.path, data });
        stored[target.path] = data;
      },
      update: (target: { path: string }, data: Doc) => {
        writes.push({ op: "update", path: target.path, data });
        stored[target.path] = { ...stored[target.path], ...data };
      },
      commit: async () => {},
    }),
  };
  return {
    getFirestore: vi.fn(() => db),
    Timestamp: { now: () => "now" },
    FieldValue: { delete: () => "<delete>" },
  };
});

const admin = { Authorization: "Bearer admin" };
const call = (handler: unknown, event: Partial<Event> = {}) =>
  (handler as (event: Event) => Promise<unknown>)({
    headers: admin,
    ...event,
  });

/** A post's `blog` map, as a save writes it less the reading time. */
const BLOG = {
  slug: "wzor-grupy",
  description: "Osoby i ich powiązania.",
  date: "2026-12-05",
  authors: ["Zespół Koryta.pl"],
};
/** What the editor sends besides the markdown. */
const META = { title: "Wzór grupy", ...BLOG };
const CONTENT = "## Kto\n\nTekst wpisu o **grupie**.\n";

/** A post node as a save leaves it, published or not. */
function storePost(id: string, fields: Doc = {}, blog: Doc = {}) {
  stored[`nodes/${id}`] = {
    type: "article",
    name: "Wzór grupy",
    sourceURL: "https://koryta.pl/blog/wzor-grupy",
    content: CONTENT,
    blog: { ...BLOG, readingMinutes: 1, ...blog },
    published: false,
    revision_id: { path: `revisions/rev-${id}` },
    stats: { nodeGroupSize: 0, isApproved: false },
    ...fields,
  };
}

const save = (body: Doc) =>
  call(saveHandler, { body: { meta: META, content: CONTENT, ...body } });

const nodeWrites = () =>
  writes.filter((write) => write.path.startsWith("nodes/"));
const revisionWrites = () =>
  writes.filter((write) => write.path.startsWith("revisions/"));
const auditWrites = () =>
  writes.filter((write) => write.path.startsWith("audit/"));

beforeEach(() => {
  vi.clearAllMocks();
  for (const key of Object.keys(stored)) Reflect.deleteProperty(stored, key);
  ids.generated = 0;
  files.length = 0;
  writes.length = 0;
  verifyIdToken.mockImplementation(async (token: string) =>
    token === "admin"
      ? { uid: "admin-uid", admin: true }
      : { uid: "reader-uid" },
  );
  (useRuntimeConfig().public as Record<string, unknown>).isLocal = false;
  vi.spyOn(console, "info").mockImplementation(() => {});
});

describe("/api/admin/blog", () => {
  const handlers = [
    [postsHandler, {}],
    [postHandler, { query: { id: "p1" } }],
    [saveHandler, { body: { meta: META, content: CONTENT } }],
    [previewHandler, { body: { content: CONTENT } }],
    [publishHandler, { body: { id: "p1", published: true } }],
  ] as const;

  it.each(handlers)(
    "is refused without a token, and to a reader who is not an admin",
    async (handler, event) => {
      storePost("p1");
      await expect(
        call(handler, { ...event, headers: {} }),
      ).rejects.toMatchObject({ statusCode: 401 });
      await expect(
        call(handler, {
          ...event,
          headers: { Authorization: "Bearer reader" },
        }),
      ).rejects.toMatchObject({ statusCode: 403 });
      expect(writes).toEqual([]);
    },
  );
});

describe("GET /api/admin/blog/posts", () => {
  it("lists every post node, drafts too, newest first, never cached", async () => {
    storePost("old", { published: true }, { date: "2026-11-01" });
    storePost("new", { name: "Nowy" }, { slug: "nowy", date: "2026-12-05" });
    stored["nodes/gone"] = { ...stored["nodes/old"], deleted: true };
    stored["nodes/plain"] = { type: "article", name: "Artykuł" };

    expect(await call(postsHandler)).toEqual({
      posts: [
        {
          id: "new",
          slug: "nowy",
          title: "Nowy",
          date: "2026-12-05",
          published: false,
          shadowedByRepoPost: false,
        },
        {
          id: "old",
          slug: "wzor-grupy",
          title: "Wzór grupy",
          date: "2026-11-01",
          published: true,
          shadowedByRepoPost: false,
        },
      ],
    });
    expect(setHeader).toHaveBeenCalledWith(
      expect.anything(),
      "Cache-Control",
      "private, no-store",
    );
  });

  it("says which slug a file this build serves holds", async () => {
    storePost("p1");
    files.push({ path: "/blog/wzor-grupy" });
    const [post] = ((await call(postsHandler)) as { posts: Doc[] }).posts;
    expect(post).toMatchObject({ shadowedByRepoPost: true });

    // A draft file is served by local builds only.
    files[0]!.draft = true;
    const [again] = ((await call(postsHandler)) as { posts: Doc[] }).posts;
    expect(again).toMatchObject({ shadowedByRepoPost: false });
  });
});

describe("GET /api/admin/blog/post", () => {
  it("opens a post at its approved revision, never cached", async () => {
    storePost("p1", {}, { tags: { 0: "sejm" } });

    expect(await call(postHandler, { query: { id: "p1" } })).toEqual({
      id: "p1",
      revisionId: "rev-p1",
      published: false,
      meta: { ...META, tags: ["sejm"] },
      content: CONTENT,
      shadowedByRepoPost: false,
    });
    expect(setHeader).toHaveBeenCalledWith(
      expect.anything(),
      "Cache-Control",
      "private, no-store",
    );
  });

  it("answers 404 for a plain article and for a removed post", async () => {
    stored["nodes/plain"] = { type: "article", name: "Artykuł" };
    storePost("gone", { deleted: true });

    for (const id of ["plain", "gone", "nothing"]) {
      await expect(call(postHandler, { query: { id } })).rejects.toMatchObject({
        statusCode: 404,
      });
    }
  });
});

describe("POST /api/admin/blog/save", () => {
  it("creates a draft post with an approved revision", async () => {
    const saved = await save({});

    expect(saved).toEqual({
      id: "generated-1",
      slug: "wzor-grupy",
      revisionId: "generated-2",
      published: false,
      unchanged: false,
    });
    expect(stored["nodes/generated-1"]).toEqual({
      type: "article",
      name: "Wzór grupy",
      sourceURL: "https://koryta.pl/blog/wzor-grupy",
      content: CONTENT,
      blog: { ...BLOG, readingMinutes: 1 },
      published: false,
      stats: { nodeGroupSize: 0, isApproved: false },
      revision_id: expect.objectContaining({ id: "generated-2" }),
    });
    expect(revisionWrites()[0]?.data).toMatchObject({
      node_id: "generated-1",
      status: "approved",
      review_user: "admin-uid",
      update_automatic: false,
    });
    // An admin's save is the review: no audit row.
    expect(auditWrites()).toEqual([]);
    expect(dropCachedResponses).toHaveBeenCalledWith(
      "nitro:handlers:blog",
      "nitro:routes",
    );
  });

  it("stores CRLF as LF", async () => {
    await save({ content: "Tekst\r\nwpisu.\r\n" });

    expect(stored["nodes/generated-1"]?.content).toBe("Tekst\nwpisu.\n");
  });

  it.each([
    ["a first-level heading", { content: "# Tytuł\n\nTekst.\n" }, /„#”/],
    ["an embed it does not know", { content: "::wykres\n::\n" }, /wykres/],
    [
      "front matter",
      { content: "---\ntitle: x\n---\nTekst.\n" },
      /blokiem „---”/,
    ],
    ["a misspelt field", { meta: { ...META, drafts: true } }, /^meta: /],
    ["an address with capitals", { meta: { ...META, slug: "Wzor" } }, /slug/],
  ])("refuses %s with the problems listed", async (_what, body, problem) => {
    await expect(save(body)).rejects.toMatchObject({
      statusCode: 400,
      message: "Wpis ma błędy.",
      data: { problems: [expect.stringMatching(problem)] },
    });
    expect(writes).toEqual([]);
  });

  it("refuses an address a file holds, a draft file too", async () => {
    files.push({ path: "/blog/wzor-grupy" });
    await expect(save({})).rejects.toMatchObject({
      statusCode: 409,
      message: "Adres /blog/wzor-grupy ma już wpis w repozytorium.",
      data: { field: "slug" },
    });

    files[0]!.draft = true;
    await expect(save({})).rejects.toMatchObject({
      statusCode: 409,
      data: { field: "slug" },
    });
    expect(writes).toEqual([]);
  });

  it("refuses an address another post node holds", async () => {
    storePost("other");

    await expect(save({})).rejects.toMatchObject({
      statusCode: 409,
      message: "Adres /blog/wzor-grupy ma już inny wpis.",
      data: { field: "slug" },
    });
    expect(writes).toEqual([]);
  });

  it("refuses to save over a revision the editor did not open", async () => {
    storePost("p1");

    await expect(
      save({ id: "p1", baseRevisionId: "rev-older" }),
    ).rejects.toMatchObject({ statusCode: 409, data: { field: "base" } });
    expect(writes).toEqual([]);
  });

  it("keeps the address of a live post", async () => {
    storePost("p1", { published: true });

    await expect(
      save({
        id: "p1",
        baseRevisionId: "rev-p1",
        meta: { ...META, slug: "nowy-adres" },
      }),
    ).rejects.toMatchObject({
      statusCode: 409,
      message:
        "Opublikowany wpis nie zmienia adresu. Najpierw wycofaj publikację.",
      data: { field: "slug" },
    });
  });

  it("moves a draft to a new address", async () => {
    storePost("p1");

    const saved = await save({
      id: "p1",
      baseRevisionId: "rev-p1",
      meta: { ...META, slug: "nowy-adres" },
    });

    expect(saved).toMatchObject({ id: "p1", slug: "nowy-adres" });
    expect(stored["nodes/p1"]).toMatchObject({
      sourceURL: "https://koryta.pl/blog/nowy-adres",
      blog: { slug: "nowy-adres" },
    });
  });

  it("writes nothing for a save that changes nothing", async () => {
    const first = (await save({})) as { id: string; revisionId: string };
    writes.length = 0;

    expect(
      await save({ id: first.id, baseRevisionId: first.revisionId }),
    ).toEqual({ ...first, published: false, unchanged: true });
    expect(writes).toEqual([]);
  });

  it("keeps a live post live, and dates the change", async () => {
    storePost("p1", {
      published: true,
      content_changed_at: "2026-12-01T00:00:00.000Z",
    });

    const saved = await save({
      id: "p1",
      baseRevisionId: "rev-p1",
      content: "Nowy tekst.\n",
    });

    expect(saved).toMatchObject({ published: true, unchanged: false });
    const node = stored["nodes/p1"]!;
    expect(node).toMatchObject({ published: true, content: "Nowy tekst.\n" });
    expect(node.content_changed_at).not.toBe("2026-12-01T00:00:00.000Z");
    // The node's own field: never in the revision.
    expect(revisionWrites()[0]?.data).toMatchObject({
      data: expect.not.objectContaining({
        content_changed_at: expect.anything(),
      }),
    });
  });

  it("on trial changes a draft, and no live post", async () => {
    established.mockResolvedValue(false);
    storePost("p1", { published: true });
    const change = { id: "p1", baseRevisionId: "rev-p1", content: "Nowy.\n" };

    await expect(save(change)).rejects.toMatchObject({ statusCode: 403 });
    expect(writes).toEqual([]);

    storePost("p1");
    await expect(save(change)).resolves.toMatchObject({ unchanged: false });
    established.mockResolvedValue(true);
  });

  it("does not date a change to a draft", async () => {
    storePost("p1");

    await save({ id: "p1", baseRevisionId: "rev-p1", content: "Nowy.\n" });

    expect(stored["nodes/p1"]).not.toHaveProperty("content_changed_at");
    expect(stored["nodes/p1"]).toMatchObject({ published: false });
  });

  it("stores no reading time for a post holding a group", async () => {
    storePost("p1");

    await save({
      id: "p1",
      baseRevisionId: "rev-p1",
      content: "::group\n::\n",
    });

    expect(stored["nodes/p1"]?.blog).toEqual(BLOG);
  });

  it("drops a field the form no longer sends", async () => {
    storePost("p1", {}, { image: "/stary.png", tags: ["sejm"] });

    await save({ id: "p1", baseRevisionId: "rev-p1" });

    expect(stored["nodes/p1"]?.blog).toEqual({ ...BLOG, readingMinutes: 1 });
  });

  it("answers 404 for an id that is no post", async () => {
    stored["nodes/plain"] = { type: "article", name: "Artykuł" };

    await expect(save({ id: "plain" })).rejects.toMatchObject({
      statusCode: 404,
    });
  });
});

describe("POST /api/admin/blog/preview", () => {
  it("parses the markdown and lists its problems, reading nothing", async () => {
    const preview = (await call(previewHandler, {
      body: { content: "# Tytuł\n\nTekst :callout dalej.\n" },
    })) as { body: { value: unknown[] }; problems: string[] };

    expect(preview.problems).toEqual([
      expect.stringMatching(/„#”/),
      expect.stringMatching(/„callout” stoi w akapicie/),
    ]);
    expect(preview.body.value[0]).toEqual(["h1", expect.any(Object), "Tytuł"]);
    expect(preview).toMatchObject({ readingMinutes: 1 });
    expect(getFirestore).not.toHaveBeenCalled();
  });

  it("states no reading time for a post holding a group", async () => {
    expect(
      await call(previewHandler, {
        body: { content: "Wstęp.\n\n::group\n::\n" },
      }),
    ).toMatchObject({ problems: [], readingMinutes: null });
  });
});

describe("POST /api/admin/blog/publish", () => {
  it("puts a draft live, dates it and files the decision", async () => {
    storePost("p1");

    expect(
      await call(publishHandler, { body: { id: "p1", published: true } }),
    ).toEqual({ id: "p1", published: true, membersPublished: 0 });
    expect(nodeWrites()).toEqual([
      {
        op: "update",
        path: "nodes/p1",
        data: { published: true, content_changed_at: expect.any(String) },
      },
    ]);
    expect(auditWrites()[0]?.data).toMatchObject({
      action: "publish",
      collection: "nodes",
      target_id: "p1",
      user: "admin-uid",
    });
    expect(dropCachedResponses).toHaveBeenCalledWith(
      "nitro:handlers:blog",
      "nitro:routes",
    );
  });

  it("leaves putting a post up and taking it down to somebody past their trial", async () => {
    established.mockResolvedValue(false);
    storePost("p1");

    for (const published of [true, false]) {
      await expect(
        call(publishHandler, { body: { id: "p1", published } }),
      ).rejects.toMatchObject({ statusCode: 403 });
    }
    expect(writes).toEqual([]);
    established.mockResolvedValue(true);
  });

  it("takes a post down with every relation leaning on it", async () => {
    storePost("p1", { published: true });
    stored["edges/member"] = {
      source: "p1",
      target: "person-1",
      type: "mentions",
      published: true,
    };
    stored["edges/draft-member"] = {
      source: "p1",
      target: "person-2",
      type: "mentions",
      published: false,
    };

    expect(
      await call(publishHandler, { body: { id: "p1", published: false } }),
    ).toEqual({ id: "p1", published: false, membersPublished: 0 });
    expect(stored["edges/member"]).toMatchObject({ published: false });
    expect(stored["nodes/p1"]).toMatchObject({ published: false });
    expect(auditWrites().map((write) => write.data.action)).toEqual([
      "unpublish",
      "unpublish",
    ]);
  });

  it("puts live with it the members whose pages are public", async () => {
    storePost("p1");
    stored["nodes/person-1"] = {
      type: "person",
      name: "Anna",
      published: true,
    };
    stored["nodes/person-2"] = {
      type: "person",
      name: "Jan",
      published: false,
    };
    for (const target of ["person-1", "person-2"]) {
      stored[`edges/to-${target}`] = {
        source: "p1",
        target,
        type: "mentions",
        published: false,
        revision_id: { path: `revisions/rev-${target}` },
      };
    }

    expect(
      await call(publishHandler, { body: { id: "p1", published: true } }),
    ).toMatchObject({ published: true, membersPublished: 1 });
    expect(stored["edges/to-person-1"]).toMatchObject({ published: true });
    expect(stored["edges/to-person-2"]).toMatchObject({ published: false });
    expect(
      auditWrites().map((write) => [write.data.action, write.data.target_id]),
    ).toEqual([
      ["publish", "p1"],
      ["publish", "to-person-1"],
    ]);

    // Asked again of the live post, once the page went live too.
    (stored["nodes/person-2"] as Record<string, unknown>).published = true;
    expect(
      await call(publishHandler, { body: { id: "p1", published: true } }),
    ).toMatchObject({ membersPublished: 1 });
    expect(stored["edges/to-person-2"]).toMatchObject({ published: true });
  });

  it("refuses to put live a post whose markdown no longer passes", async () => {
    storePost("p1", { content: "# Tytuł\n\nTekst.\n" });

    await expect(
      call(publishHandler, { body: { id: "p1", published: true } }),
    ).rejects.toMatchObject({
      statusCode: 400,
      data: { problems: [expect.stringMatching(/„#”/)] },
    });
    expect(writes).toEqual([]);
  });

  it("files nothing for a post already where it was asked to be", async () => {
    storePost("p1", { published: true });

    await call(publishHandler, { body: { id: "p1", published: true } });

    expect(writes).toEqual([]);
  });
});
