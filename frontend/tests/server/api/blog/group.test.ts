import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { useRuntimeConfig } from "#app";
import handler from "../../../../server/api/blog/[slug]/group.get";
import type { BlogGroup } from "../../../../shared/blogGroup";

type Doc = Record<string, unknown>;
type Event = { context: { params: { slug?: string } } };

const { stored, files, reads, mockWantsLatest, wrappedWith } = vi.hoisted(
  () => {
    const globals = globalThis as Record<string, unknown>;
    globals.createError = (error: object) => Object.assign(new Error(), error);
    globals.getRouterParam = (event: Event, name: "slug") =>
      event.context.params[name];
    return {
      /** Every document, by `collection/id`. */
      stored: {} as Record<string, Doc>,
      /** content/blog, as Nuxt Content would answer for it. */
      files: [] as { path: string; draft?: boolean }[],
      /** What was read, as `collection` or `collection/id`. */
      reads: [] as string[],
      mockWantsLatest: vi.fn(async () => false),
      wrappedWith: [] as Record<string, unknown>[],
    };
  },
);

vi.mock("~~/server/utils/handlers", () => ({
  editorFreshCachedEventHandler: (
    fn: unknown,
    options: Record<string, unknown>,
  ) => {
    wrappedWith.push(options);
    return fn;
  },
  wantsLatest: mockWantsLatest,
}));

vi.mock("@nuxt/content/server", () => ({
  queryCollection: () => ({
    path: (path: string) => ({
      first: async () => files.find((file) => file.path === path) ?? null,
    }),
  }),
}));

vi.mock("firebase-admin/app", () => ({ getApp: () => ({}) }));
vi.mock("firebase-functions/logger", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

vi.mock("firebase-admin/firestore", () => {
  const field = (data: Doc | undefined, path: string): unknown =>
    path
      .split(".")
      .reduce<unknown>((value, key) => (value as Doc | undefined)?.[key], data);
  const snapshot = (collection: string, id: string) => {
    const data = stored[`${collection}/${id}`];
    return { id, exists: data !== undefined, data: () => data };
  };
  const query = (collection: string, wheres: [string, string, unknown][]) => ({
    where: (path: string, op: string, value: unknown) =>
      query(collection, [...wheres, [path, op, value]]),
    select: () => query(collection, wheres),
    limit: () => query(collection, wheres),
    get: async () => {
      reads.push(collection);
      return {
        docs: Object.keys(stored)
          .filter((path) => path.startsWith(`${collection}/`))
          .map((path) => path.slice(collection.length + 1))
          .filter((id) =>
            wheres.every(([path, op, value]) => {
              const held = field(stored[`${collection}/${id}`], path);
              return op === "in"
                ? (value as unknown[]).includes(held)
                : held === value;
            }),
          )
          .map((id) => snapshot(collection, id)),
      };
    },
  });
  const db = {
    collection: (name: string) => ({
      doc: (id: string) => ({
        id,
        get: async () => {
          reads.push(`${name}/${id}`);
          return snapshot(name, id);
        },
      }),
      where: (path: string, op: string, value: unknown) =>
        query(name, []).where(path, op, value),
    }),
    getAll: async (...args: unknown[]) => {
      const refs = args.slice(0, -1) as { id: string }[];
      reads.push(...refs.map((ref) => `nodes/${ref.id}`));
      return refs.map((ref) => snapshot("nodes", ref.id));
    },
    batch: () => {
      const writes: [string, Doc][] = [];
      return {
        set: (ref: { id: string }, data: Doc) =>
          writes.push([`stats/${ref.id}`, data]),
        commit: async () => {
          for (const [path, data] of writes) stored[path] = data;
        },
      };
    },
  };
  return { getFirestore: () => db };
});

// Everybody here is invented.
function storePost(fields: Doc = {}) {
  stored["nodes/post"] = {
    type: "article",
    name: "Wzór grupy",
    content: "::group\n::\n",
    published: true,
    content_changed_at: "2026-12-01T10:00:00.000Z",
    blog: { slug: "wzor-grupy" },
    ...fields,
  };
}
function storeMember(id: string, name: string, published = true) {
  stored[`nodes/${id}`] = { type: "person", name, published: true };
  stored[`edges/m-${id}`] = {
    type: "mentions",
    source: "post",
    target: id,
    published,
  };
}

const call = (slug = "wzor-grupy") =>
  (handler as unknown as (event: Event) => Promise<BlogGroup>)({
    context: { params: { slug } },
  });
const edgeReads = () => reads.filter((read) => read === "edges").length;

beforeEach(() => {
  vi.clearAllMocks();
  for (const key of Object.keys(stored)) Reflect.deleteProperty(stored, key);
  files.length = 0;
  reads.length = 0;
  mockWantsLatest.mockResolvedValue(false);
  (useRuntimeConfig().public as Record<string, unknown>).isLocal = false;
});

describe("/api/blog/[slug]/group", () => {
  it("is cached under the url, so the flag keeps editors apart", () => {
    // A key that ignored the query would store a signed-in reader's drafts
    // under the public answer's key.
    expect(wrappedWith).toEqual([
      { name: "blog", maxAge: 300, swr: false, editorMaxAge: 300 },
    ]);
    expect(wrappedWith[0]).not.toHaveProperty("getKey");
  });

  it("keeps no public answer past its five minutes", () => {
    // Nitro serves a stale answer under swr while each refresh throws, so an
    // unpublished post's 404 would never replace its group.
    expect(wrappedWith[0]).toMatchObject({ swr: false });
  });

  it("serves the members a logged out reader may see", async () => {
    storePost();
    storeMember("anna", "Anna Kowalska");
    storeMember("jan", "Jan Nowak", false);

    const group = await call();

    expect(group.members.map((m) => m.person.id)).toEqual(["anna"]);
    expect(group.includesDrafts).toBe(false);
  });

  it("serves the drafts to a signed-in reader asking for them", async () => {
    storePost();
    storeMember("anna", "Anna Kowalska");
    storeMember("jan", "Jan Nowak", false);
    mockWantsLatest.mockResolvedValue(true);

    const group = await call();

    expect(group.includesDrafts).toBe(true);
    expect(group.members.map((m) => [m.person.id, m.draft])).toEqual([
      ["anna", undefined],
      ["jan", true],
    ]);
  });

  it.each([
    ["a slug no post can have", "Wzor_Grupy", () => storePost()],
    [
      "a file's slug: a file has no group",
      "wzor-grupy",
      () => {
        storePost();
        files.push({ path: "/blog/wzor-grupy" });
      },
    ],
    ["a slug nobody holds", "nic-takiego", () => storePost()],
    ["a draft post", "wzor-grupy", () => storePost({ published: false })],
  ])("answers 404 for %s", async (_what, slug, setUp) => {
    setUp();
    await expect(call(slug)).rejects.toMatchObject({ statusCode: 404 });
    // To a signed-in reader as well: drafts are previewed in the editor.
    mockWantsLatest.mockResolvedValue(true);
    await expect(call(slug)).rejects.toMatchObject({ statusCode: 404 });
    expect(edgeReads()).toBe(0);
  });

  describe("stored once per backend and hour", () => {
    beforeEach(() => {
      vi.stubEnv("K_SERVICE", "prod");
      vi.stubEnv("K_REVISION", "prod-build-001");
      vi.useFakeTimers();
      // 11:30 in Warsaw.
      vi.setSystemTime(new Date("2026-12-05T10:30:00Z"));
      storePost();
      storeMember("anna", "Anna Kowalska");
    });

    afterEach(() => {
      vi.unstubAllEnvs();
      vi.useRealTimers();
    });

    it("computes once, then reads only the stored answer", async () => {
      const first = await call();
      expect(stored["stats/blogGroup_post_prod"]).toMatchObject({
        key: "prod-build-001|2026-12-05T11|2026-12-01T10:00:00.000Z",
      });

      reads.length = 0;
      expect(await call()).toEqual(first);
      expect(edgeReads()).toBe(0);
      expect(reads.filter((read) => read.startsWith("stats"))).toEqual([
        "stats/blogGroup_post_prod",
      ]);
    });

    it("computes again once the post is dated anew", async () => {
      await call();
      // Publishing, or a public change to its members, dates the post.
      storeMember("jan", "Jan Nowak");
      (stored["nodes/post"] as Doc).content_changed_at =
        "2026-12-05T10:20:00.000Z";
      reads.length = 0;

      const group = await call();

      expect(edgeReads()).toBeGreaterThan(0);
      expect(group.members).toHaveLength(2);
    });

    it("computes again the next hour", async () => {
      await call();
      vi.setSystemTime(new Date("2026-12-05T11:00:00Z"));
      reads.length = 0;

      await call();

      expect(edgeReads()).toBeGreaterThan(0);
    });

    it("computes for a signed-in reader without the stored answer", async () => {
      await call();
      mockWantsLatest.mockResolvedValue(true);
      reads.length = 0;

      await call();

      expect(edgeReads()).toBeGreaterThan(0);
      expect(reads.filter((read) => read.startsWith("stats"))).toEqual([]);
    });
  });
});
