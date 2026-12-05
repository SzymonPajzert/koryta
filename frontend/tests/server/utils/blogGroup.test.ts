import { describe, it, expect, vi, beforeEach } from "vitest";
import type { Firestore } from "firebase-admin/firestore";
import {
  blogGroupAdmin,
  changeBlogGroup,
  computeBlogGroup,
  publishReadyBlogMembers,
} from "../../../server/utils/blogGroup";
import { dropCachedResponses } from "../../../server/utils/cachedResponses";
import { BLOG_GROUP_MAX } from "../../../shared/blogMembers";

type Doc = Record<string, unknown>;
type Where = [string, string, unknown];
type Write = { op: "set" | "update"; path: string; data: Doc };

const { stored, queries, getAlls, commits, ids } = vi.hoisted(() => ({
  /** Every document, by `collection/id`. */
  stored: {} as Record<string, Doc>,
  queries: [] as { collection: string; wheres: Where[]; select?: string[] }[],
  getAlls: [] as { ids: string[]; fieldMask?: string[] }[],
  /** The writes of each committed batch, in order. */
  commits: [] as Write[][],
  ids: { next: 0 },
}));

vi.mock("firebase-admin/firestore", () => ({
  getFirestore: vi.fn(),
  Timestamp: { now: () => "now" },
  FieldValue: { delete: () => "<delete>" },
}));
vi.mock("firebase-admin/app", () => ({ getApp: () => ({}) }));
vi.mock("../../../server/utils/cachedResponses", () => ({
  dropCachedResponses: vi.fn(async () => {}),
}));

const field = (data: Doc | undefined, path: string): unknown =>
  path
    .split(".")
    .reduce<unknown>((value, key) => (value as Doc | undefined)?.[key], data);

const pick = (data: Doc, fields?: string[]) =>
  fields
    ? Object.fromEntries(
        Object.entries(data).filter(([key]) => fields.includes(key)),
      )
    : data;

const ref = (collection: string, id: string) => ({
  id,
  path: `${collection}/${id}`,
  parent: { id: collection },
  get: async () => snapshot(collection, id),
});

function snapshot(collection: string, id: string, fields?: string[]) {
  const data = stored[`${collection}/${id}`];
  return {
    id,
    exists: data !== undefined,
    ref: ref(collection, id),
    data: () => (data === undefined ? undefined : pick(data, fields)),
  };
}

function query(collection: string, wheres: Where[], select?: string[]) {
  return {
    where: (path: string, op: string, value: unknown) =>
      query(collection, [...wheres, [path, op, value]], select),
    select: (...fields: string[]) => query(collection, wheres, fields),
    get: async () => {
      queries.push({ collection, wheres, select });
      const docs = Object.keys(stored)
        .filter((path) => path.startsWith(`${collection}/`))
        .map((path) => path.slice(collection.length + 1))
        .filter((id) =>
          wheres.every(([path, op, value]) => {
            const held = field(stored[`${collection}/${id}`], path);
            if (op === "==") return held === value;
            if (op === "in") return (value as unknown[]).includes(held);
            throw new Error(`the double does not know "${op}"`);
          }),
        )
        .map((id) => snapshot(collection, id, select));
      return { docs };
    },
  };
}

const db = {
  collection: (name: string) => ({
    doc: (id?: string) => ref(name, id ?? `new-${++ids.next}`),
    where: (path: string, op: string, value: unknown) =>
      query(name, []).where(path, op, value),
  }),
  getAll: async (...args: unknown[]) => {
    const last = args.at(-1) as { fieldMask?: string[]; path?: string };
    const fieldMask = last.path === undefined ? last.fieldMask : undefined;
    const refs = (fieldMask ? args.slice(0, -1) : args) as ReturnType<
      typeof ref
    >[];
    getAlls.push({ ids: refs.map((r) => r.id), fieldMask });
    return refs.map((r) => snapshot(r.parent.id, r.id, fieldMask));
  },
  batch: () => {
    const writes: Write[] = [];
    return {
      set: (target: { path: string }, data: Doc) =>
        writes.push({ op: "set", path: target.path, data }),
      update: (target: { path: string }, data: Doc) =>
        writes.push({ op: "update", path: target.path, data }),
      commit: async () => {
        for (const write of writes) {
          stored[write.path] =
            write.op === "set"
              ? write.data
              : { ...stored[write.path], ...write.data };
        }
        commits.push(writes);
      },
    };
  },
} as unknown as Firestore;

const user = { uid: "admin-uid" };

// Everybody here is invented.
const POST = "post";
function storePost(published: boolean) {
  stored[`nodes/${POST}`] = {
    type: "article",
    name: "Wzór grupy",
    published,
    blog: { slug: "wzor-grupy" },
  };
}
const storePerson = (id: string, name: string, extra: Doc = {}) => {
  stored[`nodes/${id}`] = { type: "person", name, published: true, ...extra };
};
let edgeIds = 0;
const storeEdge = (
  type: string,
  source: string,
  target: string,
  extra: Doc = {},
) => {
  const id = `${type}-${++edgeIds}`;
  stored[`edges/${id}`] = {
    type,
    source,
    target,
    published: true,
    revision_id: { id: `rev-${id}` },
    ...extra,
  };
  return id;
};

const writes = () => commits.flat();
const writesTo = (collection: string) =>
  writes().filter((write) => write.path.startsWith(`${collection}/`));
const liveMembership = (target: string) =>
  Object.values(stored).filter(
    (data) =>
      data.type === "mentions" &&
      data.deleted !== true &&
      (data.target === target || data.source === target),
  );

beforeEach(() => {
  vi.clearAllMocks();
  for (const key of Object.keys(stored)) Reflect.deleteProperty(stored, key);
  queries.length = 0;
  getAlls.length = 0;
  commits.length = 0;
  ids.next = 0;
  edgeIds = 0;
  vi.spyOn(console, "info").mockImplementation(() => {});
});

describe("computeBlogGroup", () => {
  it("reads typed edges 30 ids at a time, and every page by a field mask", async () => {
    storePost(true);
    for (let i = 0; i < 35; i++) {
      storePerson(`m${i}`, `Poseł ${i}`);
      storeEdge("mentions", POST, `m${i}`);
    }
    storePerson("jan", "Jan Nowak");
    storeEdge("connection", "jan", "m3", { name: "brat" });
    stored["nodes/firma"] = {
      type: "place",
      name: "Firma SA",
      published: true,
      isPublic: true,
    };
    storeEdge("employed", "jan", "firma", { start_date: "2024-01-01" });

    const group = await computeBlogGroup(db, POST, { includeDrafts: false });

    expect(group.members).toHaveLength(35);
    expect(group.members[0]).toMatchObject({
      person: { id: "m3" },
      connections: [
        {
          person: { id: "jan" },
          relation: "brat",
          job: { company: { id: "firma" } },
        },
      ],
    });
    const edgeQueries = queries.filter((q) => q.collection === "edges");
    for (const q of edgeQueries) {
      const [end, op, values] = q.wheres[0]!;
      expect(["source", "target"]).toContain(end);
      expect(op).toBe("in");
      expect((values as string[]).length).toBeLessThanOrEqual(30);
      expect(q.wheres[1]?.[0]).toBe("type");
      expect(q.select?.length).toBeGreaterThan(0);
      expect(q.select).not.toContain("stats");
    }
    expect(
      edgeQueries
        .filter((q) => q.wheres[1]?.[2] === "connection")
        .map((q) => [q.wheres[0]![0], (q.wheres[0]![2] as string[]).length]),
    ).toEqual([
      ["source", 30],
      ["target", 30],
      ["source", 5],
      ["target", 5],
    ]);
    // A job runs from the person who holds it.
    expect(
      edgeQueries
        .filter((q) => q.wheres[1]?.[2] === "employed")
        .map((q) => q.wheres[0]),
    ).toEqual([["source", "in", ["jan"]]]);
    expect(getAlls.length).toBeGreaterThan(0);
    for (const call of getAlls) {
      expect(call.fieldMask).not.toContain("stats");
      expect(call.fieldMask?.length).toBeGreaterThan(0);
      expect(call.ids.length).toBeLessThanOrEqual(100);
    }
  });

  it("reads a person's main party, and one held through somebody else", async () => {
    storePost(true);
    storePerson("anna", "Anna Kowalska", {
      parties: ["Partia A", "Partia B"],
      mainParty: "Partia B",
    });
    storePerson("jan", "Jan Nowak", { connectedParties: ["Partia C"] });
    storeEdge("mentions", POST, "anna");
    storeEdge("connection", "jan", "anna");

    const { members } = await computeBlogGroup(db, POST, {
      includeDrafts: false,
    });

    expect(members[0]).toMatchObject({
      person: { mainParty: "Partia B" },
      connections: [{ person: { connectedParties: ["Partia C"] } }],
    });
  });

  it("reads no further from what a logged out reader is not shown", async () => {
    storePost(true);
    storePerson("anna", "Anna Kowalska");
    storePerson("szkicPosla", "Poseł Szkicowy", { published: false });
    storePerson("bezLinku", "Poseł Bez Członkostwa");
    storeEdge("mentions", POST, "anna");
    storeEdge("mentions", POST, "szkicPosla");
    storeEdge("mentions", POST, "bezLinku", { published: false });
    storePerson("jan", "Jan Nowak");
    storePerson("ola", "Ola Szkic", { published: false });
    storeEdge("connection", "jan", "anna");
    storeEdge("connection", "ola", "anna");
    storeEdge("connection", "piotr", "anna", { published: false });
    stored["nodes/firma"] = { type: "place", name: "Firma", published: true };
    storeEdge("employed", "jan", "firma", { published: false });

    const group = await computeBlogGroup(db, POST, { includeDrafts: false });

    expect(group.members.map((m) => m.person.id)).toEqual(["anna"]);
    const asked = (type: string) =>
      queries
        .filter((q) => q.collection === "edges" && q.wheres[1]?.[2] === type)
        .flatMap((q) => q.wheres[0]![2] as string[]);
    expect(asked("connection")).toEqual(["anna", "anna"]);
    expect(asked("employed")).toEqual(["jan"]);
    // Neither the draft member's page is read past its membership, nor
    // `piotr`, tied in by a draft edge, nor the company of a draft job.
    const read = getAlls.flatMap((call) => call.ids);
    expect(read).not.toContain("bezLinku");
    expect(read).not.toContain("piotr");
    expect(read).not.toContain("firma");
  });

  it("reads the drafts too for a signed-in reader", async () => {
    storePost(true);
    storePerson("anna", "Anna Kowalska", { published: false });
    storeEdge("mentions", POST, "anna", { published: false });
    storePerson("jan", "Jan Nowak", { published: false });
    storeEdge("connection", "jan", "anna", { published: false });

    const group = await computeBlogGroup(db, POST, { includeDrafts: true });

    expect(group).toMatchObject({
      includesDrafts: true,
      members: [
        {
          draft: true,
          person: { id: "anna", draft: true },
          connections: [{ draft: true, person: { id: "jan", draft: true } }],
        },
      ],
    });
  });

  it("follows a merged member to the page it became", async () => {
    storePost(true);
    stored["nodes/stara"] = {
      type: "person",
      name: "Anna Kowalska",
      deleted: true,
      merged_into: "anna",
    };
    storePerson("anna", "Anna Kowalska");
    storeEdge("mentions", POST, "stara");
    storePerson("jan", "Jan Nowak");
    // Still pointing at the page merged away.
    storeEdge("connection", "jan", "stara");

    const group = await computeBlogGroup(db, POST, { includeDrafts: false });

    expect(group.members).toMatchObject([
      { person: { id: "anna" }, connections: [{ person: { id: "jan" } }] },
    ]);
  });

  it("reads a company a connection ends at with what its jobs need", async () => {
    storePost(true);
    storePerson("anna", "Anna Kowalska");
    storeEdge("mentions", POST, "anna");
    storePerson("jan", "Jan Nowak");
    storeEdge("connection", "jan", "anna", { name: "brat" });
    stored["nodes/firma"] = {
      type: "place",
      name: "Szpital SPZOZ",
      published: true,
      isPublic: true,
      supervisoryOrgan: "rada_spoleczna",
    };
    stored["nodes/prywatna"] = {
      type: "place",
      name: "Prywatna Sp. z o.o.",
      published: true,
      isPublic: false,
    };
    // A legacy connection to the company, read before the jobs are.
    storeEdge("connection", "anna", "firma");
    storeEdge("employed", "jan", "firma", {
      name: "Rada Nadzorcza",
      start_date: "2020-01-01",
    });
    storeEdge("employed", "jan", "prywatna", {
      name: "Prezes",
      start_date: "2024-01-01",
      end_date: "2025-01-01",
    });

    const group = await computeBlogGroup(db, POST, { includeDrafts: false });

    expect(group.members[0]?.connections).toMatchObject([
      {
        person: { id: "jan" },
        job: {
          company: { id: "firma", isPublic: true },
          role: "Rada Społeczna",
        },
      },
    ]);
  });
});

describe("blogGroupAdmin", () => {
  it("counts who is public, ready to go live and waiting for a page", async () => {
    storePost(true);
    storePerson("live", "Anna Live");
    storeEdge("mentions", POST, "live");
    storePerson("ready", "Bogdan Gotowy");
    storeEdge("mentions", POST, "ready", { published: false });
    storePerson("waits", "Celina Czeka", { published: false });
    storeEdge("mentions", POST, "waits", { published: false });

    const admin = await blogGroupAdmin(db, POST, true);

    expect(admin.counts).toEqual({ total: 3, public: 1, ready: 1, waiting: 1 });
    expect(admin.view.includesDrafts).toBe(true);
    expect((await blogGroupAdmin(db, POST, false)).counts.ready).toBe(0);
  });
});

describe("changeBlogGroup", () => {
  it("adds by id and by a page's address, approved, from the post", async () => {
    storePost(false);
    storePerson("anna", "Anna Kowalska");
    storePerson("jan", "Jan Nowak");

    const changed = await changeBlogGroup(
      db,
      user,
      { id: POST, live: false },
      {
        add: [
          { ref: "anna" },
          { ref: "https://koryta.pl/osoba/jan-nowak-jan", label: "za" },
        ],
      },
    );

    expect(changed).toMatchObject({
      added: ["anna", "jan"],
      published: [],
      unresolved: [],
    });
    const edges = writesTo("edges").map((write) => write.data);
    expect(edges).toEqual([
      expect.objectContaining({
        source: POST,
        target: "anna",
        type: "mentions",
        published: false,
      }),
      expect.objectContaining({
        source: POST,
        target: "jan",
        type: "mentions",
        name: "za",
        published: false,
      }),
    ]);
    expect(edges[0]).not.toHaveProperty("name");
    expect(writesTo("revisions")[0]?.data).toMatchObject({
      status: "approved",
      review_user: "admin-uid",
    });
    // A draft change files no decision, and dates nothing.
    expect(writesTo("audit")).toEqual([]);
    expect(writesTo("nodes")).toEqual([]);
    expect(dropCachedResponses).toHaveBeenCalledWith(
      "nitro:handlers:blog",
      "nitro:routes",
    );
  });

  it("puts a member live at once where the post and the page are", async () => {
    storePost(true);
    storePerson("anna", "Anna Kowalska");
    storePerson("szkic", "Szymon Szkic", { published: false });

    const changed = await changeBlogGroup(
      db,
      user,
      { id: POST, live: true },
      { add: [{ ref: "anna" }, { ref: "szkic" }] },
    );

    expect(changed).toMatchObject({
      added: ["anna", "szkic"],
      published: ["anna"],
    });
    expect(liveMembership("anna")[0]).toMatchObject({ published: true });
    expect(liveMembership("szkic")[0]).toMatchObject({ published: false });
    expect(writesTo("audit").map((write) => write.data)).toEqual([
      expect.objectContaining({
        action: "publish",
        collection: "edges",
        user: "admin-uid",
        revision_id: expect.any(String),
      }),
    ]);
    // A public change dates the post, which the stored answer is keyed on.
    expect(writesTo("nodes")).toEqual([
      {
        op: "update",
        path: `nodes/${POST}`,
        data: { content_changed_at: expect.any(String) },
      },
    ]);
  });

  it("follows a merged page and says what it could not read", async () => {
    storePost(false);
    storePerson("anna", "Anna Kowalska");
    stored["nodes/stara"] = {
      type: "person",
      name: "Anna Kowalska",
      deleted: true,
      merged_into: "anna",
    };
    stored["nodes/firma"] = { type: "place", name: "Firma", published: true };
    storePerson("usunieta", "Usunięta Osoba", { deleted: true });

    const changed = await changeBlogGroup(
      db,
      user,
      { id: POST, live: false },
      {
        add: [
          { ref: "https://koryta.pl/osoba/anna-kowalska-stara" },
          { ref: "Anna Kowalska" },
          { ref: "brak" },
          { ref: "firma" },
          { ref: "usunieta" },
        ],
      },
    );

    expect(changed.added).toEqual(["anna"]);
    expect(changed.unresolved).toEqual([
      { ref: "Anna Kowalska", reason: "nie rozpoznano adresu" },
      { ref: "brak", reason: "nie ma takiej strony" },
      { ref: "firma", reason: "to nie osoba" },
      { ref: "usunieta", reason: "strona usunięta" },
    ]);
    expect(getAlls[0]?.fieldMask).toContain("merged_into");
  });

  it("keeps a label unless told, sets one and clears one", async () => {
    storePost(false);
    storePerson("anna", "Anna Kowalska");
    const edge = storeEdge("mentions", POST, "anna", {
      name: "za",
      published: false,
    });
    const change = (label?: string | null) =>
      changeBlogGroup(
        db,
        user,
        { id: POST, live: false },
        { add: [{ ref: "anna", ...(label === undefined ? {} : { label }) }] },
      );

    expect((await change()).unchanged).toEqual(["anna"]);
    expect((await change("za")).unchanged).toEqual(["anna"]);
    expect(writes()).toEqual([]);

    expect((await change("wstrzymał się")).relabeled).toEqual(["anna"]);
    expect(stored[`edges/${edge}`]).toMatchObject({
      name: "wstrzymał się",
      source: POST,
      target: "anna",
      published: false,
    });

    expect((await change(null)).relabeled).toEqual(["anna"]);
    expect(stored[`edges/${edge}`]).not.toHaveProperty("name");
    expect(liveMembership("anna")).toHaveLength(1);
    // A draft's label is no public change.
    expect(writesTo("nodes")).toEqual([]);
  });

  it("dates a live post when a public member is relabeled", async () => {
    storePost(true);
    storePerson("anna", "Anna Kowalska");
    const edge = storeEdge("mentions", POST, "anna", { name: "za" });

    const changed = await changeBlogGroup(
      db,
      user,
      { id: POST, live: true },
      { add: [{ ref: "anna", label: "przeciw" }] },
    );

    expect(changed.relabeled).toEqual(["anna"]);
    expect(stored[`edges/${edge}`]).toMatchObject({
      name: "przeciw",
      published: true,
    });
    // The stored answer is keyed on the post's date.
    expect(writesTo("nodes")).toEqual([
      {
        op: "update",
        path: `nodes/${POST}`,
        data: { content_changed_at: expect.any(String) },
      },
    ]);
    expect(commits.at(-1)?.at(-1)?.path).toBe(`nodes/${POST}`);
  });

  describe("with a membership naming a page merged into the member's", () => {
    let stale: string;
    beforeEach(() => {
      storePost(true);
      storePerson("anna", "Anna Kowalska");
      stored["nodes/stara"] = {
        type: "person",
        name: "Anna Kowalska",
        deleted: true,
        merged_into: "anna",
      };
      stale = storeEdge("mentions", POST, "stara", { name: "za" });
    });
    const change = (body: Parameters<typeof changeBlogGroup>[3]) =>
      changeBlogGroup(db, user, { id: POST, live: true }, body);

    it("takes the member out by the page the editor sees", async () => {
      expect((await change({ remove: ["anna"] })).removed).toEqual(["anna"]);
      expect(stored[`edges/${stale}`]).toMatchObject({ deleted: true });
      expect(liveMembership("stara")).toEqual([]);
    });

    it("adds no second copy, and relabels the one there is", async () => {
      expect((await change({ add: [{ ref: "anna" }] })).unchanged).toEqual([
        "anna",
      ]);
      expect(writes()).toEqual([]);

      const changed = await change({
        add: [{ ref: "anna", label: "przeciw" }],
      });
      expect(changed.relabeled).toEqual(["anna"]);
      expect(stored[`edges/${stale}`]).toMatchObject({
        name: "przeciw",
        target: "stara",
      });
      expect(
        Object.keys(stored).filter(
          (path) =>
            path.startsWith("edges/") && stored[path]!.type === "mentions",
        ),
      ).toEqual([`edges/${stale}`]);
    });

    it("puts its draft copy live once the member's page is public", async () => {
      stored[`edges/${stale}`]!.published = false;

      expect(await publishReadyBlogMembers(db, user, POST)).toEqual(["anna"]);
      expect(stored[`edges/${stale}`]).toMatchObject({ published: true });
    });
  });

  it("counts a membership stored person -> post, writing no second", async () => {
    storePost(false);
    storePerson("anna", "Anna Kowalska");
    storeEdge("mentions", "anna", POST, { published: false });

    const changed = await changeBlogGroup(
      db,
      user,
      { id: POST, live: false },
      { add: [{ ref: "anna" }] },
    );

    expect(changed.unchanged).toEqual(["anna"]);
    expect(writes()).toEqual([]);
    expect(dropCachedResponses).not.toHaveBeenCalled();
  });

  it("takes out every copy, softly, filing each", async () => {
    storePost(true);
    storePerson("anna", "Anna Kowalska");
    const first = storeEdge("mentions", POST, "anna");
    const second = storeEdge("mentions", "anna", POST, {
      published: false,
      deleted: false,
    });

    const changed = await changeBlogGroup(
      db,
      user,
      { id: POST, live: true },
      { remove: ["anna", "nikt"] },
    );

    expect(changed.removed).toEqual(["anna"]);
    for (const id of [first, second]) {
      expect(stored[`edges/${id}`]).toMatchObject({
        deleted: true,
        delete_reason: "Usunięte z grupy wpisu.",
        published: false,
      });
    }
    expect(writesTo("audit").map((write) => write.data)).toEqual([
      expect.objectContaining({ action: "delete", target_id: first }),
      expect.objectContaining({ action: "delete", target_id: second }),
    ]);
    // The published copy was public.
    expect(writesTo("nodes")).toHaveLength(1);
  });

  it("refuses to grow a group past its limit, writing nothing", async () => {
    storePost(false);
    for (let i = 0; i < BLOG_GROUP_MAX; i++) {
      storeEdge("mentions", POST, `m${i}`, { published: false });
    }
    storePerson("anna", "Anna Kowalska");

    await expect(
      changeBlogGroup(
        db,
        user,
        { id: POST, live: false },
        { add: [{ ref: "anna" }] },
      ),
    ).rejects.toMatchObject({
      statusCode: 400,
      message: "Grupa może mieć najwyżej 1000 osób.",
    });
    expect(writes()).toEqual([]);

    // One out, one in, is no growth.
    await changeBlogGroup(
      db,
      user,
      { id: POST, live: false },
      { add: [{ ref: "anna" }], remove: ["m0"] },
    );
    expect(liveMembership("anna")).toHaveLength(1);
  });

  it("commits 150 members a batch", async () => {
    storePost(true);
    const add = [];
    for (let i = 0; i < 160; i++) {
      storePerson(`p${i}`, `Osoba ${i}`);
      add.push({ ref: `p${i}` });
    }

    await changeBlogGroup(db, user, { id: POST, live: true }, { add });

    expect(commits.map((batch) => batch.length)).toEqual([150 * 3, 10 * 3 + 1]);
    // The post is dated once, in the last.
    expect(commits[1]?.at(-1)).toMatchObject({
      op: "update",
      path: `nodes/${POST}`,
    });
  });
});

describe("publishReadyBlogMembers", () => {
  it("puts live one draft copy a member, where the page is public", async () => {
    storePost(true);
    storePerson("gotowa", "Anna Gotowa");
    const ready = storeEdge("mentions", POST, "gotowa", { published: false });
    storePerson("czeka", "Bogdan Czeka", { published: false });
    storeEdge("mentions", POST, "czeka", { published: false });
    storePerson("jest", "Celina Jest");
    storeEdge("mentions", POST, "jest");
    storeEdge("mentions", "jest", POST, { published: false });
    storePerson("dwa", "Dawid Dwa Razy");
    const reverse = storeEdge("mentions", "dwa", POST, { published: false });
    const own = storeEdge("mentions", POST, "dwa", { published: false });

    const result = await publishReadyBlogMembers(db, user, POST);

    expect(result).toEqual(["gotowa", "dwa"]);
    expect(stored[`edges/${ready}`]).toMatchObject({ published: true });
    // The post's own copy, not the one the pipeline would have written.
    expect(stored[`edges/${own}`]).toMatchObject({ published: true });
    expect(stored[`edges/${reverse}`]).toMatchObject({ published: false });
    expect(
      writesTo("audit").map((write) => [
        write.data.action,
        write.data.target_id,
      ]),
    ).toEqual([
      ["publish", ready],
      ["publish", own],
    ]);
    expect(writesTo("nodes")).toHaveLength(1);
    // Every copy points at its revision: none to look up.
    expect(queries.filter((q) => q.collection === "revisions")).toEqual([]);
  });

  it("writes nothing when nobody is ready", async () => {
    storePost(true);
    storePerson("czeka", "Bogdan Czeka", { published: false });
    storeEdge("mentions", POST, "czeka", { published: false });

    expect(await publishReadyBlogMembers(db, user, POST)).toEqual([]);
    expect(writes()).toEqual([]);
    expect(dropCachedResponses).not.toHaveBeenCalled();
  });
});
