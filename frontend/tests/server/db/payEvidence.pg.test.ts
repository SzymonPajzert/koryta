import { createHash } from "node:crypto";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import type postgres from "postgres";
import ingest from "~~/server/api/ingest/pay-evidence.post";
import serve from "~~/server/api/pay-evidence/[id].get";
import {
  closeTestDatabase,
  openTestDatabase,
  PG_TEST_DATABASE_URL,
} from "./pgHarness";

/**
 * The crops behind the home page's 2025 pay figures on Postgres (0955):
 * /api/ingest/pay-evidence stores them, /api/pay-evidence/<id> serves them.
 *
 *   PG_TEST_DATABASE_URL=postgres://postgres:dev@127.0.0.1:5432/koryta_test \
 *     npx vitest run tests/server/db/payEvidence.pg.test.ts
 */

const { mockGetUser, headers, param } = vi.hoisted(() => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  globalThis.createError = (err: any) =>
    Object.assign(new Error(err.message), err);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  globalThis.defineEventHandler = (fn: any) => fn;
  return {
    mockGetUser: vi.fn(),
    headers: new Map<string, string>(),
    param: { id: "" },
  };
});

// `requireDatascience` stays real; only the token lookup is faked.
vi.mock("~~/server/utils/auth", async (importOriginal) => ({
  ...(await importOriginal<typeof import("~~/server/utils/auth")>()),
  getUser: mockGetUser,
}));

// The reader, real, counted: an id it would never store is not looked up.
const readImage = vi.hoisted(() => ({ calls: 0 }));
vi.mock("~~/server/db/payEvidence", async (importOriginal) => {
  const real =
    await importOriginal<typeof import("~~/server/db/payEvidence")>();
  return {
    ...real,
    payEvidenceImagePg: (id: string) => {
      readImage.calls++;
      return real.payEvidenceImagePg(id);
    },
  };
});

let body: unknown = {};
// eslint-disable-next-line @typescript-eslint/no-explicit-any
(globalThis as any).readValidatedBody = vi.fn(async (_event: any, parse: any) =>
  parse(body),
);
// eslint-disable-next-line @typescript-eslint/no-explicit-any
(globalThis as any).getRouterParam = () => param.id;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
(globalThis as any).setResponseHeaders = (
  _event: unknown,
  set: Record<string, string>,
) => {
  for (const [name, value] of Object.entries(set)) headers.set(name, value);
};

const DATASCIENCE = { uid: "pipeline-pay-evidence", datascience: true };

/** A WebP header and `size` bytes in all, which is all the endpoint checks. */
function webp(size = 64, fill = 0): Buffer {
  const bytes = Buffer.alloc(size, fill);
  bytes.write("RIFF", 0, "ascii");
  bytes.write("WEBP", 8, "ascii");
  return bytes;
}

const post = () => ingest({} as never);
const get = (id: string) => {
  param.id = id;
  return serve({} as never) as Promise<Buffer>;
};

type Row = {
  id: string;
  image: Buffer;
  bytes: number;
  sha256: string;
  tag: string;
  updated_at: Date;
  updated_by: string;
};

let sql: postgres.Sql;
const rows = async () =>
  sql<Row[]>`SELECT * FROM pay_evidence_images ORDER BY id`;

describe.runIf(PG_TEST_DATABASE_URL)("pay evidence crops", () => {
  beforeAll(async () => {
    sql = await openTestDatabase("pay_evidence");
  });
  afterAll(async () => {
    await closeTestDatabase(sql);
  });
  beforeEach(async () => {
    await sql`DELETE FROM pay_evidence_images`;
    headers.clear();
    mockGetUser.mockResolvedValue(DATASCIENCE);
  });

  describe("POST /api/ingest/pay-evidence", () => {
    it("stores each crop under its id, with its hash", async () => {
      const bytes = webp();
      body = {
        tag: "home-pay-evidence 2026-11-29",
        crops: [
          { id: "uchwala-0000084678-rn", webp: bytes.toString("base64") },
        ],
      };
      expect(await post()).toEqual({
        stored: ["uchwala-0000084678-rn"],
        unchanged: [],
      });
      const [row] = await rows();
      expect(Buffer.compare(row!.image, bytes)).toBe(0);
      expect(row).toMatchObject({
        id: "uchwala-0000084678-rn",
        bytes: 64,
        sha256: createHash("sha256").update(bytes).digest("hex"),
        tag: "home-pay-evidence 2026-11-29",
        updated_by: "pipeline-pay-evidence",
      });
    });

    it("leaves a crop alone when the same bytes are stored", async () => {
      const bytes = webp();
      body = {
        tag: "first",
        crops: [{ id: "a-crop", webp: bytes.toString("base64") }],
      };
      await post();
      const [before] = await rows();
      body = {
        tag: "rerun",
        crops: [{ id: "a-crop", webp: bytes.toString("base64") }],
      };
      expect(await post()).toEqual({ stored: [], unchanged: ["a-crop"] });
      const [after] = await rows();
      expect(after).toMatchObject({ tag: "first" });
      expect(after!.updated_at).toEqual(before!.updated_at);
    });

    it("replaces a crop whose bytes changed, and stores a new one beside it", async () => {
      body = {
        tag: "first",
        crops: [{ id: "a-crop", webp: webp(64, 0).toString("base64") }],
      };
      await post();
      const recut = webp(80, 1);
      body = {
        tag: "recut",
        crops: [
          { id: "a-crop", webp: recut.toString("base64") },
          { id: "b-crop", webp: webp().toString("base64") },
        ],
      };
      expect(await post()).toEqual({
        stored: ["a-crop", "b-crop"],
        unchanged: [],
      });
      const [a, b] = await rows();
      expect(Buffer.compare(a!.image, recut)).toBe(0);
      expect(a).toMatchObject({ tag: "recut", bytes: 80 });
      expect(b).toMatchObject({ id: "b-crop", tag: "recut" });
    });

    it("keeps the last of the same id sent twice in a batch", async () => {
      const last = webp(70, 2);
      body = {
        tag: "t",
        crops: [
          { id: "a-crop", webp: webp().toString("base64") },
          { id: "a-crop", webp: last.toString("base64") },
        ],
      };
      expect(await post()).toEqual({ stored: ["a-crop"], unchanged: [] });
      const [row] = await rows();
      expect(Buffer.compare(row!.image, last)).toBe(0);
    });

    it("refuses what is not a WebP, or too big", async () => {
      body = {
        tag: "t",
        crops: [
          { id: "a-png", webp: Buffer.from("\x89PNG....").toString("base64") },
          { id: "too-big", webp: webp(300_001).toString("base64") },
        ],
      };
      await expect(post()).rejects.toMatchObject({ statusCode: 400 });
      expect(await rows()).toHaveLength(0);
    });

    it("refuses a request over its total size, before writing", async () => {
      const crop = webp(250_000).toString("base64");
      body = {
        tag: "t",
        crops: Array.from({ length: 25 }, (_, i) => ({
          id: `crop-${i}`,
          webp: crop,
        })),
      };
      await expect(post()).rejects.toMatchObject({ statusCode: 413 });
      expect(await rows()).toHaveLength(0);
    });

    it("refuses an id that is not lower-case ascii and hyphens", async () => {
      body = {
        tag: "t",
        crops: [{ id: "../nodes/x", webp: webp().toString("base64") }],
      };
      await expect(post()).rejects.toThrow();
      expect(await rows()).toHaveLength(0);
    });

    it("is for the datascience group only", async () => {
      body = {
        tag: "t",
        crops: [{ id: "a-crop", webp: webp().toString("base64") }],
      };
      mockGetUser.mockResolvedValue({ uid: "someone" });
      await expect(post()).rejects.toMatchObject({ statusCode: 403 });
      mockGetUser.mockResolvedValue({ uid: "an-admin", admin: true });
      await expect(post()).rejects.toMatchObject({ statusCode: 403 });
      mockGetUser.mockRejectedValue(
        Object.assign(new Error("Unauthorized"), { statusCode: 401 }),
      );
      await expect(post()).rejects.toMatchObject({ statusCode: 401 });
      expect(await rows()).toHaveLength(0);
    });

    it("has the table refuse bytes that are not a WebP", async () => {
      await expect(
        sql`INSERT INTO pay_evidence_images (id, image, tag, updated_at, updated_by)
          VALUES ('a-png', ${Buffer.from("\x89PNG............")}, 't', now(), 'x')`,
      ).rejects.toThrow(/check constraint/);
    });
  });

  describe("GET /api/pay-evidence/<id>", () => {
    it("serves the crop as a cacheable WebP to anybody", async () => {
      const image = webp(40, 3);
      body = {
        tag: "t",
        crops: [
          { id: "uchwala-0000084678-rn", webp: image.toString("base64") },
        ],
      };
      await post();
      mockGetUser.mockClear();
      const out = await get("uchwala-0000084678-rn");
      expect(Buffer.compare(out, image)).toBe(0);
      expect(headers.get("Content-Type")).toBe("image/webp");
      expect(headers.get("Cache-Control")).toMatch(/^public/);
      expect(mockGetUser).not.toHaveBeenCalled();
    });

    it("answers 404 for a crop that is not there", async () => {
      await expect(get("nie-ma")).rejects.toMatchObject({ statusCode: 404 });
    });

    it("answers 404 for an id it would never store, without reading", async () => {
      readImage.calls = 0;
      await expect(get("../nodes/x")).rejects.toMatchObject({
        statusCode: 404,
      });
      expect(readImage.calls).toBe(0);
    });
  });
});
