import { describe, it, expect, vi, beforeEach } from "vitest";
import handler from "../../../server/api/pay-evidence/[id].get";

let stored: Record<string, Record<string, unknown> | undefined> = {};

const mockDb = {
  collection: vi.fn((collection: string) => ({
    doc: vi.fn((id: string) => ({
      get: vi.fn(async () => {
        const data = stored[`${collection}/${id}`];
        return {
          exists: data !== undefined,
          get: (field: string) => data?.[field],
        };
      }),
    })),
  })),
};

vi.mock("firebase-admin/firestore", () => ({
  getFirestore: vi.fn(() => mockDb),
}));
vi.mock("firebase-admin/app", () => ({ getApp: vi.fn() }));

const { headers, param } = vi.hoisted(() => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  globalThis.createError = (err: any) =>
    Object.assign(new Error(err.message), err);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  globalThis.defineEventHandler = (fn: any) => fn;
  return { headers: new Map<string, string>(), param: { id: "" } };
});

// eslint-disable-next-line @typescript-eslint/no-explicit-any
(globalThis as any).getRouterParam = () => param.id;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
(globalThis as any).setResponseHeaders = (
  _event: unknown,
  set: Record<string, string>,
) => {
  for (const [name, value] of Object.entries(set)) headers.set(name, value);
};

const call = () => handler({} as never);

describe("GET /api/pay-evidence/<id>", () => {
  beforeEach(() => {
    stored = {};
    headers.clear();
  });

  it("serves the crop as a cacheable WebP to anybody", async () => {
    const image = Buffer.from("RIFF0000WEBPdata");
    stored["payEvidenceImages/uchwala-0000084678-rn"] = { image };
    param.id = "uchwala-0000084678-rn";
    const out = (await call()) as Buffer;
    expect(Buffer.compare(out, image)).toBe(0);
    expect(headers.get("Content-Type")).toBe("image/webp");
    expect(headers.get("Cache-Control")).toMatch(/^public/);
  });

  it("answers 404 for a crop that is not there", async () => {
    param.id = "nie-ma";
    await expect(call()).rejects.toMatchObject({ statusCode: 404 });
  });

  it("answers 404 for an id it would never store, without reading", async () => {
    param.id = "../nodes/x";
    await expect(call()).rejects.toMatchObject({ statusCode: 404 });
    expect(mockDb.collection).not.toHaveBeenCalledWith("../nodes");
  });
});
