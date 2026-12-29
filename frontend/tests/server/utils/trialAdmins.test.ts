import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  mayApproveOwnChange,
  refuseOwnOnTrial,
} from "../../../server/utils/trialAdmins";

const { mockEstablished } = vi.hoisted(() => ({ mockEstablished: vi.fn() }));
vi.mock("../../../server/utils/contributors", () => ({
  isEstablishedAdmin: mockEstablished,
}));

const caller = (claims: Record<string, unknown>) =>
  ({ uid: "me", ...claims }) as unknown as Parameters<
    typeof mayApproveOwnChange
  >[0];

beforeEach(() => {
  vi.clearAllMocks();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  globalThis.createError = (err: any) => err;
});

describe("mayApproveOwnChange", () => {
  it("goes by the account, and asks it only about an administrator", async () => {
    expect(await mayApproveOwnChange(caller({}))).toBe(false);
    expect(mockEstablished).not.toHaveBeenCalled();

    // The token still says nothing of a trial begun a minute ago.
    mockEstablished.mockResolvedValueOnce(false);
    expect(await mayApproveOwnChange(caller({ admin: true }))).toBe(false);

    mockEstablished.mockResolvedValueOnce(true);
    expect(await mayApproveOwnChange(caller({ admin: true }))).toBe(true);
    expect(mockEstablished).toHaveBeenLastCalledWith("me");
  });
});

describe("refuseOwnOnTrial", () => {
  const admin = caller({ admin: true });

  it("lets anybody decide on somebody else's change", async () => {
    await refuseOwnOnTrial(admin, ["author", undefined]);
    expect(mockEstablished).not.toHaveBeenCalled();
  });

  it("holds one's own change back only on trial", async () => {
    mockEstablished.mockResolvedValueOnce(true);
    await refuseOwnOnTrial(admin, ["me"]);

    mockEstablished.mockResolvedValueOnce(false);
    await expect(
      refuseOwnOnTrial(admin, ["author", "me"]),
    ).rejects.toMatchObject({ statusCode: 403 });
  });
});
