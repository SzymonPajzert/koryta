import { describe, it, expect, vi, beforeEach } from "vitest";
import { onNodeWritten } from "../../functions/src/nodes";
import { generateChunksLower, townChunk } from "~~/shared/search";

vi.mock("firebase-functions/v2/firestore", () => ({
  // The handler itself, so a test can hand it an event.
  onDocumentWritten: (_options: unknown, handler: unknown) => handler,
}));

vi.mock("firebase-functions/logger", () => ({
  info: vi.fn(),
  error: vi.fn(),
}));

vi.mock("firebase-admin/firestore", () => ({
  FieldValue: { delete: () => "<delete>" },
}));

type Data = Record<string, unknown>;

/** A write of `nodes/n1` from `before` to `after`, and what the trigger
 * wrote back onto it. */
async function write(before: Data | null, after: Data) {
  const update = vi.fn();
  const snapshot = (data: Data | null) => ({
    exists: data !== null,
    data: () => data,
    ref: { update },
  });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  await (onNodeWritten as any)({
    data: { before: snapshot(before), after: snapshot(after) },
    params: { nodeId: "n1" },
  });
  return update;
}

/** A person whose stats already agree with whether the page is public, so
 * only the search index is left for the trigger to have an opinion on. */
const person = (name: string, extra: Data = {}): Data => ({
  type: "person",
  name,
  published: true,
  stats: { isApproved: true },
  ...extra,
});

describe("onNodeWritten, the search index", () => {
  beforeEach(() => vi.clearAllMocks());

  it("rewrites an index cut the old way on a write that keeps the name", async () => {
    // Every hyphenated page stored before the parts were indexed: 658 of
    // 2026-10-11. The trigger used to look only at a rename, so a vote or an
    // ingest update left the page unfindable by "kamysz".
    const name = "Władysław Kosiniak-Kamysz";
    const old = generateChunksLower(name).filter(
      (chunk) => !chunk.startsWith("ka"),
    );
    const before = person(name, { nameChunksLower: old });

    const update = await write(before, { ...before, votes: 1 });

    expect(update).toHaveBeenCalledWith({
      nameChunksLower: generateChunksLower(name),
    });
  });

  it("adds the plain spelling of a name with Polish letters on a write that keeps the name", async () => {
    // Every such page stored before 2026-11-28 carries the chunks as written
    // alone, the first 13 of „Łucja Kot”.
    const name = "Łucja Kot";
    const before = person(name, {
      nameChunksLower: generateChunksLower(name).slice(0, 13),
    });

    const update = await write(before, { ...before, votes: 1 });

    expect(update).toHaveBeenCalledWith({
      nameChunksLower: generateChunksLower(name),
    });
    expect(update.mock.calls[0]![0].nameChunksLower).toContain("lucja kot");
  });

  it("writes nothing over an index that is up to date", async () => {
    // Its own write comes back through here, so this is what ends it.
    const name = "Władysław Kosiniak-Kamysz";
    const stored = person(name, { nameChunksLower: generateChunksLower(name) });

    expect(await write(stored, stored)).not.toHaveBeenCalled();
  });

  it("rewrites the index of a page renamed to the hyphen", async () => {
    // What the person ingest does to "Anna Nowak Rudnik" (`learnsName`).
    const update = await write(
      person("Anna Nowak Rudnik", {
        nameChunksLower: generateChunksLower("Anna Nowak Rudnik"),
      }),
      person("Anna Nowak-Rudnik", {
        nameChunksLower: generateChunksLower("Anna Nowak Rudnik"),
      }),
    );

    expect(update).toHaveBeenCalledWith({
      nameChunksLower: generateChunksLower("Anna Nowak-Rudnik"),
    });
  });

  it("indexes a page written without one", async () => {
    const update = await write(null, person("Anna Nowak"));

    expect(update).toHaveBeenCalledWith({
      nameChunksLower: generateChunksLower("Anna Nowak"),
    });
  });

  it("indexes a company's town apart from the words of its name", async () => {
    // The node's type is what tells the town in the bracket from a word of the
    // name: a person's bracket stays words of theirs.
    const name = 'PRZEDSIĘBIORSTWO GOSPODARKI KOMUNALNEJ "SANIKOM" (Lubawka)';
    const update = await write(null, {
      type: "place",
      name,
      published: true,
      stats: { isApproved: true },
    });

    expect(update).toHaveBeenCalledWith({
      nameChunksLower: generateChunksLower(name, "place"),
    });
    const chunks = update.mock.calls[0]![0].nameChunksLower as string[];
    expect(chunks).toContain(townChunk("lubawka"));
    expect(chunks).not.toContain("lubawka");
  });

  it("indexes a company's other names beside its name", async () => {
    // „pge giek” is no word of the register's name (decision on 2026-11-28).
    const name = "PGE GÓRNICTWO I ENERGETYKA KONWENCJONALNA (Bełchatów)";
    const company = {
      type: "place",
      name,
      published: true,
      stats: { isApproved: true },
      nameChunksLower: generateChunksLower(name, "place"),
    };

    const update = await write(company, {
      ...company,
      aliases: ["PGE GiEK", "GiEK"],
    });

    expect(update).toHaveBeenCalledWith({
      nameChunksLower: generateChunksLower(name, "place", ["PGE GiEK", "GiEK"]),
    });
    const chunks = update.mock.calls[0]![0].nameChunksLower as string[];
    expect(chunks).toContain("pge giek");
  });

  it("writes nothing over a company's index that holds its other names", async () => {
    const name = "PGE GÓRNICTWO I ENERGETYKA KONWENCJONALNA (Bełchatów)";
    const company = {
      type: "place",
      name,
      published: true,
      stats: { isApproved: true },
      aliases: ["PGE GiEK"],
      nameChunksLower: generateChunksLower(name, "place", ["PGE GiEK"]),
    };

    expect(await write(company, company)).not.toHaveBeenCalled();
  });

  it("indexes no other names of a person's", async () => {
    // A person's are a decision still open: the field indexes nothing yet.
    const stored = person("Anna Nowak", {
      aliases: ["Ania"],
      nameChunksLower: generateChunksLower("Anna Nowak"),
    });

    expect(await write(stored, stored)).not.toHaveBeenCalled();
  });

  it("leaves the kinds search does not read alone", async () => {
    const update = await write(null, {
      type: "article",
      name: "Kosiniak-Kamysz o budżecie",
      stats: { isApproved: false },
    });

    expect(update).not.toHaveBeenCalled();
  });
});

describe("onNodeWritten, whether a page is listed", () => {
  beforeEach(() => vi.clearAllMocks());

  /** With its search index up to date, so that only `stats.isApproved` is
   * left for the trigger to have an opinion on. */
  const indexed = (extra: Data): Data =>
    person("Jan Kowalski", {
      nameChunksLower: generateChunksLower("Jan Kowalski"),
      ...extra,
    });

  it("writes false onto a page unpublished", async () => {
    const update = await write(indexed({}), indexed({ published: false }));

    expect(update).toHaveBeenCalledWith({ "stats.isApproved": false });
  });

  it("writes nothing back onto a published page merged away", async () => {
    // The merge takes `stats.isApproved` off in its own batch. A `false` put
    // back here returned the page to every queue of unpublished people, where
    // /api/nodes dropped it only after the query.
    const update = await write(
      indexed({}),
      indexed({
        deleted: true,
        merged_into: "survivor",
        published: false,
        stats: { votes: { humanVoted: false } },
      }),
    );

    expect(update).not.toHaveBeenCalled();
  });

  it("takes `stats.isApproved` off a page removed", async () => {
    // An approved removal keeps the stats the page had.
    const update = await write(indexed({}), indexed({ deleted: true }));

    expect(update).toHaveBeenCalledWith({ "stats.isApproved": "<delete>" });
  });

  it("takes it off an unpublished page removed too", async () => {
    // Nothing about who may see it changes, and it was in the queues.
    const draft = { published: false, stats: { isApproved: false } };
    const update = await write(
      indexed(draft),
      indexed({ ...draft, deleted: true }),
    );

    expect(update).toHaveBeenCalledWith({ "stats.isApproved": "<delete>" });
  });
});
