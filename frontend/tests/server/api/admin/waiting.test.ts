import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, it, expect, vi, beforeEach } from "vitest";
import handler, {
  type AdminWaiting,
} from "../../../../server/api/admin/waiting.get";
import { expectResumable } from "../../resumable";

/** GET /api/admin/waiting: the number on „Admin” and the list on /admin, over
 * a fake store that answers the queries they are read with. */

type Data = Record<string, unknown>;
type FieldFilter = { field: string; op: string; value: unknown };
type AnyFilter = FieldFilter | { any: AnyFilter[] };

const store: Record<string, Data[]> = {};
/** Every query the endpoint sent, and whether it was only counted. */
const sent: { collection: string; filters: AnyFilter[]; counted: boolean }[] =
  [];

const mocks = vi.hoisted(() => {
  const globals = globalThis as Record<string, unknown>;
  globals.createError = (opts: { statusCode: number; message?: string }) =>
    Object.assign(new Error(opts.message), opts);
  globals.getRequestHeader = (
    event: { headers: Record<string, string> },
    name: string,
  ) => event.headers[name];
  // Keeps an answer under its key, as Nitro does for the minute.
  const memo = new Map<string, Promise<unknown>>();
  globals.defineCachedFunction =
    (
      fn: (...args: unknown[]) => Promise<unknown>,
      opts: { name: string; getKey: (...args: unknown[]) => string },
    ) =>
    async (...args: unknown[]) => {
      const key = `${opts.name}:${opts.getKey(...args)}`;
      if (!memo.has(key)) memo.set(key, fn(...args));
      return memo.get(key);
    };
  return { memo, verifyIdToken: vi.fn(), listUsers: vi.fn() };
});

/** Firestore's rules for the filters used here: a document that does not
 * carry the field at all matches none of them, `not-in` included. */
function matches(data: Data, filter: AnyFilter): boolean {
  if ("any" in filter) return filter.any.some((one) => matches(data, one));
  const { field, op, value } = filter;
  if (!(field in data)) return false;
  if (op === "==") return data[field] === value;
  const listed = (value as unknown[]).includes(data[field]);
  if (op === "in") return listed;
  if (op === "not-in") return data[field] !== null && !listed;
  throw new Error(`the fake does not know "${op}"`);
}

function queryOver(
  collection: string,
  filters: AnyFilter[] = [],
  ordered: string[] = [],
  selected?: string[],
) {
  const found = (counted: boolean) => {
    sent.push({ collection, filters, counted });
    return (store[collection] ?? []).filter((data) =>
      filters.every((filter) => matches(data, filter)),
    );
  };
  const query: Record<string, unknown> = {
    where: (first: string | AnyFilter, op?: string, value?: unknown) =>
      queryOver(
        collection,
        [
          ...filters,
          typeof first === "string" ? { field: first, op: op!, value } : first,
        ],
        ordered,
        selected,
      ),
    orderBy: (field: string) =>
      queryOver(collection, filters, [...ordered, field], selected),
    select: (...fields: string[]) =>
      queryOver(collection, filters, ordered, fields),
    limit: () => query,
    count: () => ({
      get: async () => ({ data: () => ({ count: found(true).length }) }),
    }),
    get: async () => {
      expectResumable(ordered, selected);
      return {
        docs: found(false).map((data) => ({
          data: () => data,
          get: (field: string) => data[field],
        })),
      };
    },
  };
  return query;
}

vi.mock("firebase-admin/firestore", () => ({
  getFirestore: () => ({ collection: (name: string) => queryOver(name) }),
  Filter: {
    where: (field: string, op: string, value: unknown) => ({
      field,
      op,
      value,
    }),
    or: (...any: unknown[]) => ({ any }),
  },
  // `server/utils/opsTasks` imports it as a value.
  Timestamp: vi.fn(),
}));

vi.mock("firebase-admin/auth", () => ({
  getAuth: () => ({
    verifyIdToken: mocks.verifyIdToken,
    listUsers: mocks.listUsers,
  }),
}));

vi.mock("h3", async (importOriginal) => ({
  ...(await importOriginal<typeof import("h3")>()),
  defineEventHandler: (fn: unknown) => fn,
  getValidatedQuery: async (
    event: { query?: unknown },
    parse: (q: unknown) => unknown,
  ) => parse(event.query ?? {}),
  setResponseHeader: () => {},
}));

const OWNER = "owner-uid";
const TRIAL = "trial-uid";

const ask = (query: Data = {}) =>
  (handler as unknown as (event: unknown) => Promise<AdminWaiting>)({
    query,
    headers: { Authorization: "Bearer token" },
  });

/** Signs in as somebody holding these claims. */
const as = (uid: string, claims: Data) =>
  mocks.verifyIdToken.mockResolvedValue({ uid, ...claims });
const asOwner = () => as(OWNER, { admin: true, owner: true });
const asTrial = () => as(TRIAL, { admin: true, newAdmin: true });

const proposal = (update_user: string, fields: Data = {}) => ({
  update_user,
  update_automatic: false,
  status: "pending",
  update_time: "2026-11-01T10:00:00.000Z",
  ...fields,
});
const report = (userUid: string | null, fields: Data = {}) => ({
  // Sent without signing in, a report has no writer at all.
  ...(userUid ? { userUid } : {}),
  kind: "bug",
  adminStatus: "new",
  createdAt: "2026-11-02T10:00:00.000Z",
  ...fields,
});

const who = (answer: AdminWaiting) => answer.people!.map(({ uid }) => uid);

describe("api/admin/waiting", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.memo.clear();
    sent.length = 0;
    mocks.listUsers.mockResolvedValue({
      users: [
        { uid: OWNER, customClaims: { admin: true, owner: true } },
        { uid: TRIAL, customClaims: { admin: true, newAdmin: true } },
        { uid: "reader" },
      ],
    });
    store.revisions = [
      proposal(OWNER, { update_time: "2026-07-01T10:00:00.000Z" }),
      proposal(OWNER),
      proposal(TRIAL),
      proposal("reader"),
      proposal("reader", { update_time: "2026-10-01T10:00:00.000Z" }),
      // Settled, the pipeline's, or by nobody anybody could answer.
      proposal("reader", { status: "approved" }),
      proposal("reader", { update_automatic: true }),
      { ...proposal(""), update_user: undefined },
    ].map(
      (row) =>
        Object.fromEntries(
          Object.entries(row).filter(([, value]) => value !== undefined),
        ) as Data,
    );
    store.feedback = [
      report(OWNER),
      report(TRIAL, { adminStatus: "in_progress" }),
      report("reader"),
      report(null, { createdAt: "2026-08-26T08:00:00.000Z" }),
      report("reader", { adminStatus: "resolved" }),
    ];
    store.tasks = [
      { kind: "decision", status: "open" },
      { kind: "decision", status: "open" },
      { kind: "decision", status: "doing" },
      { kind: "decision", status: "doing", picked: { key: "A" } },
      { kind: "decision", status: "parked" },
      { kind: "task", status: "open" },
    ];
  });

  it("refuses somebody who is not an admin", async () => {
    as("reader", {});

    await expect(ask()).rejects.toMatchObject({ statusCode: 403 });
    expect(sent).toEqual([]);
  });

  it("counts for the owner what everybody else sent", async () => {
    asOwner();

    expect(await ask()).toEqual({
      // The trial editor's and the reader's two; the reader's, the trial
      // editor's and an unsigned one.
      proposals: 3,
      reports: 3,
      decisions: 3,
    });
  });

  it("leaves the owner's out of another admin's as well as their own", async () => {
    asTrial();

    expect(await ask()).toEqual({ proposals: 2, reports: 2, decisions: null });
    expect(who(await ask({ people: "true" }))).toEqual([null, "reader"]);
  });

  it("only counts the proposals and the reports, whatever waits", async () => {
    asTrial();
    await ask();
    // The proposals, the open reports, and those of them left out.
    expect(sent.map(({ counted }) => counted)).toEqual([true, true, true]);

    sent.length = 0;
    asOwner();
    await ask();
    // And the decisions, of which only the few in progress are read.
    expect(sent).toHaveLength(5);
    expect(sent.filter(({ counted }) => !counted)).toEqual([
      expect.objectContaining({ collection: "tasks" }),
    ]);
  });

  it("lists who waits, longest first, adding up to the same counts", async () => {
    asOwner();

    const { people, ...counts } = await ask({ people: "true" });

    expect(people).toEqual([
      {
        uid: null,
        proposals: 0,
        reports: 1,
        since: "2026-08-26T08:00:00.000Z",
        trusted: false,
      },
      {
        uid: "reader",
        proposals: 2,
        reports: 1,
        since: "2026-10-01T10:00:00.000Z",
        trusted: false,
      },
      {
        uid: TRIAL,
        proposals: 1,
        reports: 1,
        since: "2026-11-01T10:00:00.000Z",
        trusted: false,
      },
    ]);
    expect(counts).toEqual(await ask());
  });

  // Only the owner reads a request from /rodo, so to any other admin it is
  // neither a row, nor a date, nor one more in the number.
  it("keeps the requests from /rodo to the owner", async () => {
    store.feedback!.push(
      report(null, { kind: "gdpr", createdAt: "2026-08-01T08:00:00.000Z" }),
      report("asked", { kind: "gdpr" }),
      // Left out once, though both his own and one he may not read.
      report(TRIAL, { kind: "gdpr" }),
    );

    asTrial();
    const trial = await ask({ people: "true" });
    expect(trial).toMatchObject({ proposals: 2, reports: 2 });
    expect(who(trial)).toEqual([null, "reader"]);
    expect(trial.people![0]!.since).toBe("2026-08-26T08:00:00.000Z");
    expect(await ask()).toMatchObject({ proposals: 2, reports: 2 });

    asOwner();
    const owner = await ask({ people: "true" });
    expect(owner).toMatchObject({ proposals: 3, reports: 6 });
    expect(who(owner)).toEqual([null, "reader", TRIAL, "asked"]);
    expect(owner.people![0]!.since).toBe("2026-08-01T08:00:00.000Z");
    expect(await ask()).toMatchObject({ proposals: 3, reports: 6 });
  });

  it("still answers when the task list cannot be counted", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    store.tasks = new Proxy([], {
      get: () => {
        throw new Error("no such database");
      },
    });
    asOwner();

    expect(await ask()).toEqual({ proposals: 3, reports: 3, decisions: null });
  });

  it("walks the accounts for the owner once, and never for the owner", async () => {
    asOwner();
    await ask({ people: "true" });
    expect(mocks.listUsers).not.toHaveBeenCalled();

    asTrial();
    await ask();
    await ask({ people: "true" });
    expect(mocks.listUsers).toHaveBeenCalledOnce();
  });

  // The emulator runs a query without its index; production refuses it. The
  // `not-in` sorts where a `!=` does, after the explicit order and in its
  // direction (see the review queue's own test).
  it("reads the proposals off an index there is", async () => {
    asOwner();
    await ask();

    const asked = sent.find(({ collection }) => collection === "revisions")!;
    const root = existsSync(resolve(process.cwd(), "firestore.indexes.json"))
      ? process.cwd()
      : resolve(process.cwd(), "..");
    const { indexes } = JSON.parse(
      readFileSync(resolve(root, "firestore.indexes.json"), "utf8"),
    ) as {
      indexes: {
        collectionGroup: string;
        fields: { fieldPath: string; order: string }[];
      }[];
    };
    expect(
      indexes
        .filter((index) => index.collectionGroup === "revisions")
        .map((index) =>
          index.fields.map((f) => `${f.fieldPath} ${f.order}`).join(", "),
        ),
    ).toContain(
      [
        ...(asked.filters as FieldFilter[])
          .filter(({ op }) => op === "==")
          .map(({ field }) => `${field} ASCENDING`),
        "update_time DESCENDING",
        "update_user DESCENDING",
      ].join(", "),
    );
  });
});
