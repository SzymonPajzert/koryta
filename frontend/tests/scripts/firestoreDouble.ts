import { vi } from "vitest";

/** `firebase-admin/firestore` over a map, for the tests of the migrations that
 * keep a receipt: what they check is the documents a run leaves. */

export type Doc = Record<string, unknown>;

export class Timestamp {
  constructor(
    public seconds: number,
    public nanoseconds: number,
  ) {}
  isEqual(other: unknown) {
    return JSON.stringify(other) === JSON.stringify(this);
  }
  toMillis() {
    return this.seconds * 1000;
  }
  static now = () => Timestamp.fromDate(new Date());
  static fromDate = (date: Date) => new Timestamp(date.getTime() / 1000, 0);
}

const GONE = { gone: true };

/** The documents by path, `nodes/abc`. */
export const stored = new Map<string, Doc>();
/** How many times a document was written, by path. */
const writes = new Map<string, number>();
let ids = 0;

/** What a run meets on its way. */
export const next: { failFrom: number; meanwhile?: () => void } = {
  /** Commits fail from this one on, as with a lost connection. */
  failFrom: Number.POSITIVE_INFINITY,
  /** What somebody else does as the first query is answered. */
  meanwhile: undefined,
};

/** Writes a document, or removes it. */
export function put(path: string, data: Doc | undefined): void {
  writes.set(path, (writes.get(path) ?? 0) + 1);
  if (data) stored.set(path, data);
  else stored.delete(path);
}

/** An empty database that nobody else writes to. */
export function emptyDatabase(): void {
  stored.clear();
  writes.clear();
  ids = 0;
  next.failFrom = Number.POSITIVE_INFINITY;
  next.meanwhile = undefined;
}

export class Ref {
  path: string;
  parent: { id: string };
  constructor(
    collection: string,
    public id: string,
  ) {
    this.path = `${collection}/${id}`;
    this.parent = { id: collection };
  }
  isEqual(other: unknown) {
    return other instanceof Ref && other.path === this.path;
  }
  async get() {
    const data = stored.get(this.path);
    return {
      id: this.id,
      ref: this,
      exists: !!data,
      updateTime: new Timestamp(writes.get(this.path) ?? 0, 0),
      data: () => data && { ...data },
    };
  }
}

function updated(data: Doc, changes: Doc): Doc {
  const now = new Map(Object.entries(data));
  for (const [path, value] of Object.entries(changes)) {
    const [field, ...inner] = path.split(".") as [string, ...string[]];
    if (inner.length > 0) {
      const nested = { [inner.join(".")]: value };
      now.set(field, updated((now.get(field) ?? {}) as Doc, nested));
    } else if (value === GONE) {
      now.delete(field);
    } else {
      now.set(field, value);
    }
  }
  return Object.fromEntries(now);
}

const FITS: Record<string, (held: unknown, value: unknown) => boolean> = {
  "==": (held, value) => held === value,
  in: (held, value) => (value as unknown[]).includes(held),
  "array-contains": (held, value) =>
    ((held ?? []) as unknown[]).includes(value),
};

const query = (name: string, filters: ((data: Doc) => boolean)[]) => ({
  where: (field: string, op: string, value: unknown) =>
    query(name, [...filters, (data) => FITS[op]!(data[field], value)]),
  get: async () => {
    const { meanwhile } = next;
    next.meanwhile = undefined;
    meanwhile?.();
    const found = [...stored]
      .filter(([path]) => path.startsWith(`${name}/`))
      .filter(([, data]) => filters.every((fits) => fits(data)))
      .map(([path]) => new Ref(name, path.split("/")[1]!).get());
    return { docs: await Promise.all(found) };
  },
});

export const db = {
  collection: (name: string) => ({
    ...query(name, []),
    doc: (id?: string) => new Ref(name, id ?? `new-${++ids}`),
  }),
  getAll: async (...refs: Ref[]) => Promise.all(refs.map((ref) => ref.get())),
  /** Applies whole or not at all. */
  batch: () => {
    const all: (() => void)[] = [];
    return {
      set: ({ path }: Ref, data: Doc) => all.push(() => put(path, { ...data })),
      update: ({ path }: Ref, data: Doc) =>
        all.push(() => put(path, updated(stored.get(path)!, data))),
      delete: ({ path }: Ref) => all.push(() => put(path, undefined)),
      commit: async () => {
        if (--next.failFrom < 1) throw new Error("connection lost");
        for (const write of all) write();
      },
    };
  },
};

export const FieldValue = Object.assign(vi.fn(), { delete: () => GONE });

export const getFirestore = () => db;
