import { describe, it, expect, vi, beforeEach } from "vitest";
import groupGetHandler from "../../../../server/api/admin/blog/group.get";
import groupPostHandler from "../../../../server/api/admin/blog/group.post";

type Doc = Record<string, unknown>;
type Event = {
  headers: Record<string, string | undefined>;
  body?: unknown;
  query?: Record<string, string>;
};

const { stored, ids, verifyIdToken, setHeader } = vi.hoisted(() => {
  const globals = globalThis as Record<string, unknown>;
  // Read by server/utils/auth, which runs for real: only the token is faked.
  globals.getRequestHeader = (event: Event, name: string) =>
    event.headers[name];
  return {
    /** Every document, keyed by `collection/id`. */
    stored: {} as Record<string, Doc>,
    ids: { generated: 0 },
    verifyIdToken: vi.fn(),
    setHeader: vi.fn(),
  };
});

vi.mock("h3", async (importOriginal) => {
  const actual = await importOriginal<typeof import("h3")>();
  return {
    ...actual,
    defineEventHandler: (fn: unknown) => fn,
    readBody: async (event: Event) => event.body,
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

vi.mock("firebase-admin/firestore", () => {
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
  const query = (collection: string, wheres: [string, string, unknown][]) => ({
    where: (path: string, op: string, value: unknown) =>
      query(collection, [...wheres, [path, op, value]]),
    select: () => query(collection, wheres),
    get: async () => ({
      docs: Object.entries(stored)
        .filter(([path]) => path.startsWith(`${collection}/`))
        .map(([path, data]) => ({ id: path.split("/")[1]!, data }))
        .filter(({ data }) =>
          wheres.every(([path, op, value]) =>
            op === "in"
              ? (value as unknown[]).includes(data[path])
              : data[path] === value,
          ),
        )
        .map(({ id, data }) => ({
          id,
          ref: ref(collection, id),
          data: () => data,
        })),
    }),
  });
  const db = {
    collection: (name: string) => ({
      doc: (id?: string) => ref(name, id ?? `generated-${++ids.generated}`),
      where: (path: string, op: string, value: unknown) =>
        query(name, []).where(path, op, value),
    }),
    getAll: async (...args: unknown[]) =>
      Promise.all(
        (args as { get?: () => Promise<unknown> }[])
          .filter((arg) => typeof arg.get === "function")
          .map((arg) => arg.get!()),
      ),
    batch: () => ({
      set: (target: { path: string }, data: Doc) => {
        stored[target.path] = data;
      },
      update: (target: { path: string }, data: Doc) => {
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
  (handler as (event: Event) => Promise<unknown>)({ headers: admin, ...event });

// Everybody here is invented.
function storePost(published: boolean) {
  stored["nodes/p1"] = {
    type: "article",
    name: "Wzór grupy",
    content: "::group\n::\n",
    published,
    blog: { slug: "wzor-grupy" },
  };
}
const storePerson = (id: string, name: string, published = true) => {
  stored[`nodes/${id}`] = { type: "person", name, published };
};

beforeEach(() => {
  vi.clearAllMocks();
  for (const key of Object.keys(stored)) Reflect.deleteProperty(stored, key);
  ids.generated = 0;
  verifyIdToken.mockImplementation(async (token: string) =>
    token === "admin"
      ? { uid: "admin-uid", admin: true }
      : { uid: "reader-uid" },
  );
  vi.spyOn(console, "info").mockImplementation(() => {});
});

describe("/api/admin/blog/group", () => {
  it.each([
    [groupGetHandler, { query: { id: "p1" } }],
    [groupPostHandler, { body: { id: "p1", add: [{ ref: "anna" }] } }],
  ] as const)(
    "is refused without a token, and to a reader who is not an admin",
    async (handler, event) => {
      storePost(true);
      storePerson("anna", "Anna Kowalska");
      await expect(
        call(handler, { ...event, headers: {} }),
      ).rejects.toMatchObject({ statusCode: 401 });
      await expect(
        call(handler, {
          ...event,
          headers: { Authorization: "Bearer reader" },
        }),
      ).rejects.toMatchObject({ statusCode: 403 });
      expect(Object.keys(stored).filter((k) => k.startsWith("edges/"))).toEqual(
        [],
      );
    },
  );

  it("shows every member to the editor, with the counts, never cached", async () => {
    storePost(true);
    storePerson("anna", "Anna Kowalska");
    storePerson("bogdan", "Bogdan Gotowy");
    storePerson("celina", "Celina Czeka", false);
    stored["edges/e1"] = {
      type: "mentions",
      source: "p1",
      target: "anna",
      published: true,
    };
    stored["edges/e2"] = {
      type: "mentions",
      source: "p1",
      target: "bogdan",
      published: false,
    };
    stored["edges/e3"] = {
      type: "mentions",
      source: "celina",
      target: "p1",
      name: "wstrzymał się",
    };

    const answer = (await call(groupGetHandler, { query: { id: "p1" } })) as {
      view: { members: { person: { id: string }; label: string | null }[] };
      counts: unknown;
    };

    expect(answer.counts).toEqual({
      total: 3,
      public: 1,
      ready: 1,
      waiting: 1,
    });
    expect(answer.view.members.map((m) => [m.person.id, m.label])).toEqual([
      ["anna", null],
      ["bogdan", null],
      ["celina", "wstrzymał się"],
    ]);
    expect(setHeader).toHaveBeenCalledWith(
      expect.anything(),
      "Cache-Control",
      "private, no-store",
    );
  });

  it("answers 404 for an id that is no post", async () => {
    stored["nodes/plain"] = { type: "article", name: "Artykuł" };
    for (const handler of [groupGetHandler, groupPostHandler]) {
      await expect(
        call(handler, { query: { id: "plain" }, body: { id: "plain" } }),
      ).rejects.toMatchObject({ statusCode: 404 });
    }
  });

  it("changes the group, and answers with it as it now is", async () => {
    storePost(false);
    storePerson("anna", "Anna Kowalska");
    storePerson("jan", "Jan Nowak");
    stored["edges/e1"] = {
      type: "mentions",
      source: "p1",
      target: "jan",
      published: false,
    };

    const answer = (await call(groupPostHandler, {
      body: {
        id: "p1",
        add: [
          { ref: "https://koryta.pl/osoba/anna-kowalska-anna", label: " za " },
          { ref: "Nikt Taki" },
        ],
        remove: ["jan"],
      },
    })) as {
      changed: Record<string, unknown>;
      group: { view: { members: { person: { id: string }; label: string }[] } };
    };

    expect(answer.changed).toMatchObject({
      added: ["anna"],
      removed: ["jan"],
      unresolved: [{ ref: "Nikt Taki", reason: "nie rozpoznano adresu" }],
    });
    expect(
      answer.group.view.members.map((m) => [m.person.id, m.label]),
    ).toEqual([["anna", "za"]]);
    expect(stored["edges/e1"]).toMatchObject({ deleted: true });
  });

  it("lets an administrator on trial change a draft's group, and no live one", async () => {
    established.mockResolvedValue(false);
    storePost(true);
    storePerson("anna", "Anna Kowalska");
    const change = { body: { id: "p1", add: [{ ref: "anna" }] } };

    await expect(call(groupPostHandler, change)).rejects.toMatchObject({
      statusCode: 403,
    });
    expect(Object.keys(stored).filter((k) => k.startsWith("edges/"))).toEqual(
      [],
    );

    storePost(false);
    await expect(call(groupPostHandler, change)).resolves.toMatchObject({
      changed: { added: ["anna"] },
    });
    established.mockResolvedValue(true);
  });

  it.each([
    [
      "a label over 40 characters",
      { add: [{ ref: "a", label: "x".repeat(41) }] },
    ],
    [
      "over 500 people",
      { remove: Array.from({ length: 501 }, (_, i) => `p${i}`) },
    ],
    ["a field it does not know", { dodaj: [{ ref: "a" }] }],
  ])("refuses %s, listing why", async (_what, body) => {
    storePost(false);
    await expect(
      call(groupPostHandler, { body: { id: "p1", ...body } }),
    ).rejects.toMatchObject({
      statusCode: 400,
      message: "Lista ma błędy.",
      data: { problems: [expect.any(String)] },
    });
  });
});
