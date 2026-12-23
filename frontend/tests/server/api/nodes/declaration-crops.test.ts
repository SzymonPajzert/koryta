import { describe, it, expect, vi, beforeEach } from "vitest";
import crops from "../../../../server/api/nodes/[id]/declaration-crops.get";

/** The endpoint of a draft's declarations block: the gate in front of it, the
 * draft it answers for, and that nothing caches the block. What it hands to
 * server/utils/declarationPersonCrops.ts is tested there. */
const mocks = vi.hoisted(() => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  globalThis.createError = (err: any) =>
    Object.assign(new Error(err.message), err);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  globalThis.defineEventHandler = (fn: any) => fn;
  const state = { id: "kowalska" as string | undefined };
  globalThis.getRouterParam = () => state.id;
  const setHeader = vi.fn();
  globalThis.setResponseHeader = setHeader;
  return {
    state,
    setHeader,
    getUser: vi.fn(),
    draftPerson: vi.fn(),
    personDeclarationCrops: vi.fn(),
  };
});

vi.mock("firebase-admin/firestore", () => ({ getFirestore: () => ({}) }));
vi.mock("firebase-admin/app", () => ({ getApp: () => ({}) }));
vi.mock("../../../../server/utils/auth", () => ({ getUser: mocks.getUser }));
vi.mock("../../../../server/utils/declarationPersonCrops", () => ({
  draftPerson: mocks.draftPerson,
  personDeclarationCrops: mocks.personDeclarationCrops,
}));

const call = (handler: unknown) =>
  (handler as (event: never) => Promise<unknown>)({} as never);

async function failure(promise: Promise<unknown>) {
  try {
    await promise;
  } catch (error) {
    return error as { statusCode?: number; message: string };
  }
  throw new Error("expected the call to throw");
}

const ANSWER = { publication: null, crops: [], searches: [] };

beforeEach(() => {
  vi.clearAllMocks();
  mocks.state.id = "kowalska";
  mocks.getUser.mockResolvedValue({ uid: "reader", admin: false });
  mocks.draftPerson.mockImplementation(async (_db, id: string) => id);
  mocks.personDeclarationCrops.mockResolvedValue(ANSWER);
});

describe("api/nodes/[id]/declaration-crops", () => {
  it("answers any signed-in reader of a draft, never to be cached", async () => {
    await expect(call(crops)).resolves.toBe(ANSWER);
    expect(mocks.draftPerson).toHaveBeenCalledWith(
      expect.anything(),
      "kowalska",
    );
    expect(mocks.personDeclarationCrops).toHaveBeenCalledWith(
      expect.anything(),
      "kowalska",
    );
    expect(mocks.setHeader).toHaveBeenCalledWith(
      expect.anything(),
      "Cache-Control",
      "private, no-store",
    );
  });

  it("reads nothing for somebody who is not signed in", async () => {
    mocks.getUser.mockRejectedValue(
      Object.assign(new Error("Proszę się zalogować."), { statusCode: 401 }),
    );
    expect((await failure(call(crops))).statusCode).toBe(401);
    expect(mocks.draftPerson).not.toHaveBeenCalled();
    expect(mocks.personDeclarationCrops).not.toHaveBeenCalled();
  });

  it("answers for the draft a merged page went into, and nothing for a page that is no draft", async () => {
    mocks.draftPerson.mockResolvedValueOnce("kowalska-2");
    await call(crops);
    expect(mocks.personDeclarationCrops).toHaveBeenCalledWith(
      expect.anything(),
      "kowalska-2",
    );

    mocks.personDeclarationCrops.mockClear();
    mocks.draftPerson.mockRejectedValueOnce(
      Object.assign(new Error("No draft"), { statusCode: 404 }),
    );
    expect((await failure(call(crops))).statusCode).toBe(404);
    expect(mocks.personDeclarationCrops).not.toHaveBeenCalled();
  });

  it("is a 400 without an id", async () => {
    mocks.state.id = undefined;
    expect((await failure(call(crops))).statusCode).toBe(400);
    expect(mocks.personDeclarationCrops).not.toHaveBeenCalled();
  });
});
