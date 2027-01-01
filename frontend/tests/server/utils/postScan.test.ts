import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  MAX_POSTS_SCANNED,
  postScanIsCut,
} from "../../../server/utils/postScan";

const { logger } = vi.hoisted(() => ({ logger: { warn: vi.fn() } }));
vi.mock("firebase-functions/logger", () => ({ logger }));

beforeEach(() => logger.warn.mockClear());

describe("postScanIsCut", () => {
  it("lets a scan go on to the ceiling", () => {
    expect(postScanIsCut("postTimelines", MAX_POSTS_SCANNED - 1)).toBe(false);
    expect(logger.warn).not.toHaveBeenCalled();
  });

  it("stops it there, and says so", () => {
    expect(postScanIsCut("postTimelines", MAX_POSTS_SCANNED)).toBe(true);
    expect(logger.warn).toHaveBeenCalledWith(
      "[postScan] postTimelines stopped before the oldest posts",
      { scanned: MAX_POSTS_SCANNED },
    );
  });
});
