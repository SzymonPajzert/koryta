import { createHash } from "node:crypto";
import { describe, it, expect, vi, beforeEach } from "vitest";
import handler from "../../../../server/api/ingest/pay-evidence.post";

/** Every document, keyed by `collection/id`, and what each commit wrote. */
let stored: Record<string, Record<string, unknown> | undefined> = {};
let commits: { path: string; data: Record<string, unknown> }[][] = [];

function snapshot(path: string) {
  return {
    exists: stored[path] !== undefined,
    get: (field: string) => stored[path]?.[field],
  };
}

const mockDb = {
  collection: vi.fn((collection: string) => ({
    doc: vi.fn((id: string) => ({ id, path: `${collection}/${id}` })),
  })),
  getAll: vi.fn(async (...refs: { path: string }[]) =>
    refs.map((ref) => snapshot(ref.path)),
  ),
  batch: vi.fn(() => {
    const pending: { path: string; data: Record<string, unknown> }[] = [];
    return {
      set: vi.fn((ref: { path: string }, data: Record<string, unknown>) =>
        pending.push({ path: ref.path, data }),
      ),
      commit: vi.fn(async () => {
        for (const { path, data } of pending) stored[path] = data;
        commits.push(pending);
      }),
    };
  }),
};

vi.mock("firebase-admin/firestore", () => ({
  getFirestore: vi.fn(() => mockDb),
  Timestamp: { now: () => "NOW" },
}));
vi.mock("firebase-admin/app", () => ({ getApp: vi.fn() }));

const { mockGetUser } = vi.hoisted(() => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  globalThis.createError = (err: any) =>
    Object.assign(new Error(err.message), err);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  globalThis.defineEventHandler = (fn: any) => fn;
  return {
    mockGetUser: vi.fn().mockResolvedValue({
      uid: "pipeline-pay-evidence",
      datascience: true,
    }),
  };
});

// `requireDatascience` stays real; only the token lookup is faked.
vi.mock("../../../../server/utils/auth", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../../server/utils/auth")>()),
  getUser: mockGetUser,
}));

let body: unknown = {};
// eslint-disable-next-line @typescript-eslint/no-explicit-any
(globalThis as any).readValidatedBody = vi.fn(async (_event: any, parse: any) =>
  parse(body),
);

/** A WebP header and `size` bytes in all, which is all the endpoint checks. */
function webp(size = 64, fill = 0): Buffer {
  const bytes = Buffer.alloc(size, fill);
  bytes.write("RIFF", 0, "ascii");
  bytes.write("WEBP", 8, "ascii");
  return bytes;
}

const call = () => handler({} as never);

describe("POST /api/ingest/pay-evidence", () => {
  beforeEach(() => {
    stored = {};
    commits = [];
    mockGetUser.mockResolvedValue({
      uid: "pipeline-pay-evidence",
      datascience: true,
    });
  });

  it("stores each crop under its id, with its hash", async () => {
    const bytes = webp();
    body = {
      tag: "home-pay-evidence 2026-11-29",
      crops: [{ id: "uchwala-0000084678-rn", webp: bytes.toString("base64") }],
    };
    expect(await call()).toEqual({
      stored: ["uchwala-0000084678-rn"],
      unchanged: [],
    });
    const doc = stored["payEvidenceImages/uchwala-0000084678-rn"]!;
    expect(Buffer.compare(doc.image as Buffer, bytes)).toBe(0);
    expect(doc).toMatchObject({
      contentType: "image/webp",
      bytes: 64,
      sha256: createHash("sha256").update(bytes).digest("hex"),
      tag: "home-pay-evidence 2026-11-29",
      updatedBy: "pipeline-pay-evidence",
    });
  });

  it("leaves a crop alone when the same bytes are stored", async () => {
    const bytes = webp();
    stored["payEvidenceImages/a-crop"] = {
      sha256: createHash("sha256").update(bytes).digest("hex"),
    };
    body = {
      tag: "rerun",
      crops: [{ id: "a-crop", webp: bytes.toString("base64") }],
    };
    expect(await call()).toEqual({ stored: [], unchanged: ["a-crop"] });
    expect(commits).toHaveLength(0);
  });

  it("refuses what is not a WebP, or too big", async () => {
    body = {
      tag: "t",
      crops: [
        { id: "a-png", webp: Buffer.from("\x89PNG....").toString("base64") },
        { id: "too-big", webp: webp(300_001).toString("base64") },
      ],
    };
    await expect(call()).rejects.toMatchObject({ statusCode: 400 });
    expect(commits).toHaveLength(0);
  });

  it("refuses an id that is not lower-case ascii and hyphens", async () => {
    body = {
      tag: "t",
      crops: [{ id: "../nodes/x", webp: webp().toString("base64") }],
    };
    await expect(call()).rejects.toThrow();
  });

  it("is for the datascience group only", async () => {
    mockGetUser.mockResolvedValue({ uid: "someone" });
    body = {
      tag: "t",
      crops: [{ id: "a-crop", webp: webp().toString("base64") }],
    };
    await expect(call()).rejects.toMatchObject({ statusCode: 403 });
    expect(commits).toHaveLength(0);
  });
});
